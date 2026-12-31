import { createInitialState } from './defaults.js';

const DB_NAME = 'bf_checkin_db';
const STORE_NAME = 'app_state';
const STATE_KEY = 'singleton';
const LS_META_KEY = 'bf_checkin_meta_v1';
const LS_CLOUD_KEY = 'bf_checkin_cloud_v1';

function loadCloudConfig() {
  try {
    const raw = localStorage.getItem(LS_CLOUD_KEY);
    if (!raw) return { url: '', secret: '' };
    const parsed = JSON.parse(raw);
    return {
      url: String(parsed.url || '').trim(),
      secret: String(parsed.secret || '').trim()
    };
  } catch {
    return { url: '', secret: '' };
  }
}

function saveCloudConfig(cfg) {
  localStorage.setItem(LS_CLOUD_KEY, JSON.stringify({
    url: String(cfg.url || '').trim(),
    secret: String(cfg.secret || '').trim()
  }));
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet() {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    const raw = localStorage.getItem('bf_checkin_fallback_v1');
    return raw ? JSON.parse(raw) : null;
  }
}

async function idbSet(state) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(state, STATE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    localStorage.setItem(LS_META_KEY, JSON.stringify({ updatedAt: state.updatedAt }));
  } catch {
    try {
      localStorage.setItem('bf_checkin_fallback_v1', JSON.stringify(state));
    } catch {
      // Ignore quota errors on fallback
    }
  }
}

function uid(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export class CheckinStore {
  constructor() {
    this.state = createInitialState();
    this.backendAvailable = false;
    this.cloudConfig = loadCloudConfig();
    this.cloudConnected = false;
    this.syncing = false;
    this.lastSyncError = '';
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  get syncModeLabel() {
    if (this.syncing) return '同步中...';
    if (this.cloudConfig.url && this.cloudConnected) return '☁️ 雲端同步';
    if (this.cloudConfig.url && !this.cloudConnected) return '☁️ 待連線';
    if (this.backendAvailable) return '已同步';
    return '本機';
  }

  async init() {
    const localState = await idbGet();
    if (localState) {
      this.state = this.normalizeState(localState);
    }

    // 1. If Google Sheets Apps Script URL is configured, pull from cloud first
    if (this.cloudConfig.url) {
      try {
        await this.pullFromCloud();
      } catch (err) {
        this.lastSyncError = err.message || '雲端連線失敗';
      }
      await idbSet(this.state);
      this.notify();
      return;
    }

    // 2. Otherwise probe optional local Python backend on localhost / LAN
    const host = window.location.hostname;
    const isLocalHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      /^192\.168\./.test(host) ||
      /^10\./.test(host);

    if (isLocalHost) {
      try {
        const health = await fetch('./api/health', { cache: 'no-store' });
        if (health.ok) {
          this.backendAvailable = true;
          const resp = await fetch('./api/state', { cache: 'no-store' });
          if (resp.status === 200) {
            const remote = this.normalizeState(await resp.json());
            const localTs = localState ? new Date(localState.updatedAt || 0).getTime() : 0;
            const remoteTs = new Date(remote.updatedAt || 0).getTime();
            if (remoteTs >= localTs) {
              this.state = remote;
              await idbSet(this.state);
            } else {
              await this.pushToBackend();
            }
          } else if (resp.status === 204) {
            await this.pushToBackend();
          }
        }
      } catch {
        this.backendAvailable = false;
      }
    }

    await idbSet(this.state);
    this.notify();
  }

  async setCloudConfig({ url, secret }) {
    this.cloudConfig = {
      url: String(url || '').trim(),
      secret: String(secret || '').trim()
    };
    saveCloudConfig(this.cloudConfig);
    this.cloudConnected = false;
    this.lastSyncError = '';

    if (!this.cloudConfig.url) {
      this.notify();
      return { ok: true, mode: 'local' };
    }

    const res = await this.pullFromCloud({ pushIfRemoteEmpty: true });
    return res;
  }

  async pullFromCloud({ pushIfRemoteEmpty = false } = {}) {
    if (!this.cloudConfig.url) {
      throw new Error('尚未設定 Google Apps Script 網址');
    }
    this.syncing = true;
    this.notify();
    try {
      const sep = this.cloudConfig.url.includes('?') ? '&' : '?';
      const secretParam = this.cloudConfig.secret
        ? `&secret=${encodeURIComponent(this.cloudConfig.secret)}`
        : '';
      const resp = await fetch(`${this.cloudConfig.url}${sep}action=getState${secretParam}`, {
        method: 'GET',
        cache: 'no-store'
      });
      if (!resp.ok) throw new Error(`連線失敗（HTTP ${resp.status}）`);
      const data = await resp.json();
      if (!data.ok) throw new Error(data.error || '雲端讀取失敗');

      this.cloudConnected = true;
      this.lastSyncError = '';

      const remote = this.normalizeState(data.state || {});
      const remoteHasData = remote.checkins.length > 0 || remote.ownedVouchers.length > 0;
      const localHasData = this.state.checkins.length > 0 || this.state.ownedVouchers.length > 0;

      if (pushIfRemoteEmpty && !remoteHasData && localHasData) {
        await this.pushToCloud('init-upload');
      } else {
        this.state = remote;
        await idbSet(this.state);
      }
      return { ok: true, state: this.state };
    } catch (err) {
      this.cloudConnected = false;
      this.lastSyncError = err.message || '無法連線至 Google 試算表';
      throw err;
    } finally {
      this.syncing = false;
      this.notify();
    }
  }

  async pushToCloud(actor = 'app') {
    if (!this.cloudConfig.url) return;
    this.syncing = true;
    this.notify();
    try {
      // Use text/plain to avoid CORS preflight with Google Apps Script Web Apps
      const resp = await fetch(this.cloudConfig.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'syncState',
          secret: this.cloudConfig.secret || '',
          actor,
          state: this.state
        })
      });
      if (!resp.ok) throw new Error(`同步寫入失敗（HTTP ${resp.status}）`);
      const data = await resp.json();
      if (!data.ok) throw new Error(data.error || '寫入雲端失敗');
      this.cloudConnected = true;
      this.lastSyncError = '';
      if (data.dataVersion) this.state.dataVersion = data.dataVersion;
      if (data.updatedAt) this.state.updatedAt = data.updatedAt;
      await idbSet(this.state);
    } catch (err) {
      this.lastSyncError = err.message || '同步失敗';
      throw err;
    } finally {
      this.syncing = false;
      this.notify();
    }
  }

  normalizeState(raw) {
    const base = createInitialState();
    return {
      ...base,
      ...raw,
      settings: { ...base.settings, ...(raw.settings || {}) },
      tasks: Array.isArray(raw.tasks) && raw.tasks.length ? raw.tasks : base.tasks,
      vouchers: Array.isArray(raw.vouchers) && raw.vouchers.length ? raw.vouchers : base.vouchers,
      checkins: Array.isArray(raw.checkins) ? raw.checkins : [],
      ownedVouchers: Array.isArray(raw.ownedVouchers) ? raw.ownedVouchers : []
    };
  }

  async persist(actor = 'app') {
    this.state.updatedAt = new Date().toISOString();
    await idbSet(this.state);
    this.notify();
    if (this.cloudConfig.url) {
      this.pushToCloud(actor).catch(() => {});
    } else if (this.backendAvailable) {
      this.pushToBackend().catch(() => {});
    }
  }

  async pushToBackend() {
    if (!this.backendAvailable) return;
    await fetch('./api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(this.state)
    });
  }

  async submitCheckin({ taskId, note = '', link = '', photoDataUrl = '' }) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error('找不到該任務');

    const now = new Date().toISOString();
    const autoApprove = !this.state.settings.requireApproval;
    const entry = {
      id: uid('chk'),
      taskId: task.id,
      taskName: task.name,
      taskEmoji: task.emoji || '✨',
      points: Number(task.points),
      note: note.trim(),
      link: link.trim(),
      photoDataUrl: photoDataUrl || '',
      status: autoApprove ? 'approved' : 'pending',
      gfReply: autoApprove ? '已自動核准加分 ✨' : '',
      createdAt: now,
      reviewedAt: autoApprove ? now : ''
    };

    this.state.checkins.unshift(entry);
    if (autoApprove) {
      this.state.points += entry.points;
      this.state.totalEarned += entry.points;
    }

    await this.persist();
    return entry;
  }

  async approveCheckin(checkinId, gfReply = '') {
    const entry = this.state.checkins.find((c) => c.id === checkinId);
    if (!entry || entry.status !== 'pending') return null;

    entry.status = 'approved';
    entry.gfReply = gfReply.trim() || '做得好！給你加分 💖';
    entry.reviewedAt = new Date().toISOString();
    this.state.points += Number(entry.points);
    this.state.totalEarned += Number(entry.points);

    await this.persist();
    return entry;
  }

  async rejectCheckin(checkinId, gfReply = '') {
    const entry = this.state.checkins.find((c) => c.id === checkinId);
    if (!entry || entry.status !== 'pending') return null;

    entry.status = 'rejected';
    entry.gfReply = gfReply.trim() || '再補一下照片或細節再交一次喔～';
    entry.reviewedAt = new Date().toISOString();

    await this.persist();
    return entry;
  }

  async redeemVoucher(voucherId) {
    const voucher = this.state.vouchers.find((v) => v.id === voucherId);
    if (!voucher) throw new Error('找不到該獎勵券');
    const cost = Number(voucher.cost);
    if (this.state.points < cost) {
      throw new Error(`積分不足，還差 ${cost - this.state.points} 分喔！`);
    }

    this.state.points -= cost;
    const owned = {
      id: uid('own'),
      voucherId: voucher.id,
      voucherName: voucher.name,
      emoji: voucher.emoji || '🎟️',
      description: voucher.description,
      cost,
      status: 'unused',
      redeemedAt: new Date().toISOString(),
      usedAt: ''
    };
    this.state.ownedVouchers.unshift(owned);
    await this.persist();
    return owned;
  }

  async useOwnedVoucher(ownedId) {
    const owned = this.state.ownedVouchers.find((v) => v.id === ownedId);
    if (!owned || owned.status === 'used') return null;

    owned.status = 'used';
    owned.usedAt = new Date().toISOString();
    await this.persist();
    return owned;
  }

  async setWishlistVoucher(voucherId) {
    this.state.wishlistVoucherId = voucherId;
    await this.persist();
  }

  async saveTask({ id, name, points, emoji, condition, hint }) {
    const clean = {
      id: id || uid('task'),
      name: name.trim(),
      points: Math.max(1, Number(points) || 10),
      emoji: (emoji || '✨').trim(),
      condition: condition.trim(),
      category: '平日遠距任務',
      hint: (hint || '').trim()
    };
    const idx = this.state.tasks.findIndex((t) => t.id === clean.id);
    if (idx >= 0) {
      this.state.tasks[idx] = clean;
    } else {
      this.state.tasks.push(clean);
    }
    await this.persist();
  }

  async deleteTask(taskId) {
    this.state.tasks = this.state.tasks.filter((t) => t.id !== taskId);
    await this.persist();
  }

  async saveVoucher({ id, name, cost, emoji, description }) {
    const clean = {
      id: id || uid('voucher'),
      name: name.trim(),
      cost: Math.max(1, Number(cost) || 40),
      emoji: (emoji || '🎟️').trim(),
      description: description.trim()
    };
    const idx = this.state.vouchers.findIndex((v) => v.id === clean.id);
    if (idx >= 0) {
      this.state.vouchers[idx] = clean;
    } else {
      this.state.vouchers.push(clean);
    }
    await this.persist();
  }

  async deleteVoucher(voucherId) {
    this.state.vouchers = this.state.vouchers.filter((v) => v.id !== voucherId);
    await this.persist();
  }

  async updateSettings(partial) {
    this.state.settings = { ...this.state.settings, ...partial };
    await this.persist();
  }

  exportStateJson() {
    return JSON.stringify(this.state, null, 2);
  }

  async importStateJson(jsonString) {
    const parsed = JSON.parse(jsonString);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('無效的備份 JSON 格式');
    }
    this.state = this.normalizeState(parsed);
    await this.persist();
  }

  async resetAll() {
    this.state = createInitialState();
    await this.persist();
  }
}
