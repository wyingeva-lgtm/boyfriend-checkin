import { CheckinStore } from './store.js';
import { compressImage } from './image.js';
import {
  launchCelebration,
  showFloatingScore,
  animateNumber,
  showToast,
  getLevelInfo,
  getMascotMood,
  renderMascotSvg
} from './effects.js';
import {
  computeAuditSummary,
  getFilteredAuditRows,
  formatDateTime,
  statusLabel,
  downloadCsvAudit,
  copyTsvAudit,
  downloadXlsxAudit
} from './spreadsheet.js';

const store = new CheckinStore();

const ui = {
  role: 'bf', // 'bf' | 'gf'
  tab: 'checkin', // 'checkin' | 'vouchers' | 'records' | 'manage'
  voucherSubtab: 'shop', // 'shop' | 'wallet'
  recordsSubtab: 'diary', // 'diary' | 'audit'
  auditSheet: 'checkins', // 'checkins' | 'vouchers' | 'ledger'
  auditRange: 'all', // 'all' | 'week' | 'month'
  auditStatus: 'all',
  lastDisplayedPoints: 0,
  justStampedVoucherId: null,
  mascotHappy: false
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(url) {
  const trimmed = String(url || '').trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

function localDateKey(dateObj) {
  const d = new Date(dateObj);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function computeProgressStats(state) {
  const now = new Date();
  const todayKey = localDateKey(now);
  const validCheckins = state.checkins.filter((c) => c.status !== 'rejected');

  // Days with at least one valid check-in
  const activeDaySet = new Set(validCheckins.map((c) => localDateKey(c.createdAt)));

  // Streak calculation (counting backwards from today or yesterday)
  let streak = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!activeDaySet.has(localDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDaySet.has(localDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Mon - Fri nodes for current week
  const dayOfWeek = now.getDay(); // 0=Sun..6=Sat
  const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon);
  const monToFriLabels = ['週一', '週二', '週三', '週四', '週五'];
  const weekNodes = monToFriLabels.map((label, idx) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    const key = localDateKey(d);
    return {
      label,
      key,
      done: activeDaySet.has(key),
      isToday: key === todayKey
    };
  });

  // Today's task statuses
  const todayCheckins = state.checkins.filter((c) => localDateKey(c.createdAt) === todayKey);
  const doneTaskIds = new Set(
    todayCheckins.filter((c) => c.status === 'approved').map((c) => c.taskId)
  );
  const pendingTaskIds = new Set(
    todayCheckins.filter((c) => c.status === 'pending').map((c) => c.taskId)
  );
  const todayUniqueCount = new Set([...doneTaskIds, ...pendingTaskIds]).size;

  // Days until Saturday Staycation
  const daysToWeekend = dayOfWeek === 6 || dayOfWeek === 0 ? 0 : 6 - dayOfWeek;

  return {
    streak,
    weekNodes,
    weekDoneDays: weekNodes.filter((n) => n.done).length,
    doneTaskIds,
    pendingTaskIds,
    todayCount: todayUniqueCount,
    totalTasks: state.tasks.length,
    pendingCount: state.checkins.filter((c) => c.status === 'pending').length,
    unusedVoucherCount: state.ownedVouchers.filter((v) => v.status === 'unused').length,
    daysToWeekend
  };
}

function pickGoalVoucher(state) {
  if (!state.vouchers.length) return null;
  if (state.wishlistVoucherId) {
    const wished = state.vouchers.find((v) => v.id === state.wishlistVoucherId);
    if (wished) return wished;
  }
  const sorted = [...state.vouchers].sort((a, b) => a.cost - b.cost);
  return sorted.find((v) => v.cost > state.points) || sorted[0];
}

/* ==================== Header & Badges ==================== */
function updateChrome() {
  const state = store.state;
  const stats = computeProgressStats(state);

  const syncBadge = document.getElementById('syncBadge');
  if (syncBadge) {
    syncBadge.textContent = store.syncModeLabel;
    syncBadge.classList.toggle('synced', store.cloudConnected || store.backendAvailable);
    syncBadge.style.cursor = store.cloudConfig.url ? 'pointer' : 'default';
    syncBadge.title = store.cloudConfig.url ? '點我從 Google 試算表同步最新資料' : '儲存狀態';
  }

  document.getElementById('roleBfBtn')?.classList.toggle('active', ui.role === 'bf');
  document.getElementById('roleGfBtn')?.classList.toggle('active', ui.role === 'gf');
  document.getElementById('gfBanner')?.classList.toggle('hidden', ui.role !== 'gf');
  document.getElementById('gfPendingDot')?.classList.toggle('hidden', stats.pendingCount === 0);

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === ui.tab);
  });

  const chkBadge = document.getElementById('navCheckinBadge');
  if (chkBadge) {
    if (ui.role === 'gf' && stats.pendingCount > 0) {
      chkBadge.textContent = String(stats.pendingCount);
      chkBadge.classList.remove('hidden');
    } else {
      chkBadge.classList.add('hidden');
    }
  }

  const vBadge = document.getElementById('navVoucherBadge');
  if (vBadge) {
    if (stats.unusedVoucherCount > 0) {
      vBadge.textContent = String(stats.unusedVoucherCount);
      vBadge.classList.remove('hidden');
    } else {
      vBadge.classList.add('hidden');
    }
  }
}

/* ==================== Render Tabs ==================== */
function render() {
  updateChrome();
  const main = document.getElementById('mainContent');
  if (!main) return;

  const state = store.state;
  if (ui.tab === 'checkin') {
    main.innerHTML = renderCheckinTab(state);
    const scoreEl = document.getElementById('heroScoreValue');
    if (scoreEl) {
      animateNumber(scoreEl, ui.lastDisplayedPoints, state.points, 560);
      ui.lastDisplayedPoints = state.points;
    }
  } else if (ui.tab === 'vouchers') {
    main.innerHTML = renderVouchersTab(state);
    ui.justStampedVoucherId = null;
  } else if (ui.tab === 'records') {
    main.innerHTML = renderRecordsTab(state);
  } else if (ui.tab === 'manage') {
    main.innerHTML = renderManageTab(state);
  }
}

function renderCheckinTab(state) {
  const stats = computeProgressStats(state);
  const levelInfo = getLevelInfo(state.totalEarned);
  const mascot = getMascotMood({ ...stats, role: ui.role });
  const goalVoucher = pickGoalVoucher(state);
  const todayPct = stats.totalTasks ? Math.min(100, Math.round((stats.todayCount / stats.totalTasks) * 100)) : 0;

  let goalHtml = '';
  if (goalVoucher) {
    const pct = Math.min(100, Math.round((state.points / goalVoucher.cost) * 100));
    const remain = Math.max(0, goalVoucher.cost - state.points);
    const msg =
      remain === 0
        ? `積分已經達標啦！立刻去兌換這張獎勵券 🎉`
        : `距離兌換只差 <strong>${remain} 分</strong>，今天打個卡就更接近囉 💪`;
    goalHtml = `
      <section class="card goal-card">
        <div class="card-header">
          <h2 class="card-title">🎯 心願獎勵券進度</h2>
          <span class="card-badge caramel">${pct}%</span>
        </div>
        <div class="goal-row">
          <div class="goal-icon">${esc(goalVoucher.emoji || '🎟️')}</div>
          <div class="goal-info">
            <p class="goal-name">${esc(goalVoucher.name)}（${goalVoucher.cost} 分）</p>
            <p class="goal-sub">${msg}</p>
          </div>
          ${
            remain === 0
              ? `<button type="button" class="btn btn-caramel btn-sm" data-action="go-vouchers">去兌換</button>`
              : ''
          }
        </div>
        <div class="progress-track light">
          <div class="progress-fill caramel" style="width:${pct}%"></div>
        </div>
      </section>
    `;
  }

  let gfInboxHtml = '';
  if (ui.role === 'gf') {
    const pending = state.checkins.filter((c) => c.status === 'pending');
    gfInboxHtml = `
      <section class="card inbox-card">
        <div class="card-header">
          <h2 class="card-title">💌 待審核打卡收件匣</h2>
          <span class="card-badge">${pending.length} 筆待審</span>
        </div>
        ${
          pending.length === 0
            ? `<p class="setting-desc" style="margin:0;">目前沒有待審核的打卡紀錄，辛苦小幫手啦 🎀</p>`
            : pending
                .map((c) => {
                  const href = safeHref(c.link);
                  return `
                    <div class="pending-item">
                      <div class="pending-top">
                        <div>
                          <div class="diary-title">${esc(c.taskEmoji)} ${esc(c.taskName)} <span class="points-pill">+${c.points} 分</span></div>
                          <div class="diary-time">${formatDateTime(c.createdAt)}</div>
                        </div>
                      </div>
                      ${c.note ? `<p class="diary-note">${esc(c.note)}</p>` : ''}
                      ${href ? `<a class="diary-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">🔗 查看週末提案連結</a>` : ''}
                      ${c.photoDataUrl ? `<img class="pending-thumb" src="${c.photoDataUrl}" alt="打卡照片" data-action="view-photo" data-src="${c.photoDataUrl}" />` : ''}
                      <div class="pending-actions">
                        <button type="button" class="btn btn-mint btn-sm" data-action="open-review" data-id="${esc(c.id)}" data-mode="approve">✅ 核准加分</button>
                        <button type="button" class="btn btn-danger-soft btn-sm" data-action="open-review" data-mode="reject" data-id="${esc(c.id)}">↩️ 退回重補</button>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </section>
    `;
  }

  return `
    <div class="tab-view">
      <!-- Hero Score + Mascot -->
      <section class="hero-card">
        <div class="hero-top">
          <div class="hero-score-block">
            <div class="level-pill">
              <span>${levelInfo.current.icon}</span>
              <span>Lv.${levelInfo.current.level} ${esc(levelInfo.current.title)}</span>
            </div>
            <div class="score-row">
              <span class="score-value" id="heroScoreValue">${state.points}</span>
              <span class="score-unit">可用積分</span>
            </div>
            <div class="hero-meta-row">
              <span class="meta-chip streak">🔥 連續 ${stats.streak} 天</span>
              <span class="meta-chip">⭐ 累積 ${state.totalEarned} 分</span>
              ${stats.pendingCount > 0 ? `<span class="meta-chip">⏳ 待審 ${stats.pendingCount}</span>` : ''}
            </div>
          </div>
          <div class="mascot-wrap ${ui.mascotHappy ? 'happy' : ''}" data-action="pet-mascot" title="點我互動！">
            ${renderMascotSvg(mascot.mood)}
          </div>
        </div>

        <div class="mascot-speech">
          <span class="spark">💬</span>
          <span>${esc(mascot.speech)}</span>
        </div>

        <div class="level-progress">
          <div class="level-progress-head">
            <span>${levelInfo.next ? `距離 Lv.${levelInfo.next.level} ${esc(levelInfo.next.title)}` : '已達成最高男友稱號！'}</span>
            <span>${levelInfo.next ? `還差 ${levelInfo.remaining} 分` : 'MAX 👑'}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${levelInfo.percent}%"></div>
          </div>
        </div>
      </section>

      ${gfInboxHtml}

      <!-- Weekly Mon-Fri Stamp Card -->
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">📅 本週遠距打卡印章</h2>
          <span class="card-badge mint">${stats.daysToWeekend === 0 ? 'Staycation 週末到啦 ✨' : `離週末還有 ${stats.daysToWeekend} 天`}</span>
        </div>
        <div class="week-track">
          ${stats.weekNodes
            .map(
              (n) => `
                <div class="day-node ${n.done ? 'done' : ''} ${n.isToday ? 'today' : ''}">
                  <div class="day-stamp">${n.done ? '💖' : n.isToday ? '✨' : '·'}</div>
                  <span class="day-label">${n.label}</span>
                </div>
              `
            )
            .join('')}
          <div class="day-node weekend">
            <div class="day-stamp">🏨</div>
            <span class="day-label">週末</span>
          </div>
        </div>
        <div class="today-bar-wrap">
          <div class="today-bar-head">
            <span>今日任務完成度</span>
            <span>${stats.todayCount} / ${stats.totalTasks} 項（${todayPct}%）</span>
          </div>
          <div class="progress-track light">
            <div class="progress-fill wine" style="width:${todayPct}%"></div>
          </div>
        </div>
      </section>

      ${goalHtml}

      <!-- Weekday Remote Tasks -->
      <div class="section-head">
        <h2 class="section-title"><span class="section-bar"></span>一、平日遠距任務（週一至週五）</h2>
        <span class="card-badge">${state.tasks.length} 項</span>
      </div>

      <div class="task-list">
        ${state.tasks
          .map((t) => {
            const isDone = stats.doneTaskIds.has(t.id);
            const isPending = stats.pendingTaskIds.has(t.id);
            return `
              <article class="task-card ${isDone ? 'done-today' : ''}">
                <div class="task-icon">${esc(t.emoji || '✨')}</div>
                <div class="task-body">
                  <div class="task-title-row">
                    <h3 class="task-name">${esc(t.name)}</h3>
                    <span class="points-pill">+${t.points} 分</span>
                  </div>
                  <p class="task-desc">${esc(t.condition)}</p>
                  ${isDone ? `<div class="task-status-note">✅ 今日已核准完成！還可再次打卡</div>` : ''}
                  ${!isDone && isPending ? `<div class="task-status-note pending">⏳ 今日已提交，等待女友審核中...</div>` : ''}
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-action="open-checkin" data-task-id="${esc(t.id)}">
                  打卡
                </button>
              </article>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

function renderVouchersTab(state) {
  const unusedCount = state.ownedVouchers.filter((v) => v.status === 'unused').length;
  return `
    <div class="tab-view">
      <div class="card" style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;">
        <div>
          <div style="font-size:12px;color:var(--muted);font-weight:700;">目前可用積分</div>
          <div style="font-size:24px;font-weight:900;color:var(--wine-dark);font-family:Georgia,serif;">${state.points} <span style="font-size:13px;font-family:inherit;">分</span></div>
        </div>
        <span class="card-badge caramel">🎟️ 票夾內有 ${unusedCount} 張可用</span>
      </div>

      <div class="segmented">
        <button type="button" class="seg-btn ${ui.voucherSubtab === 'shop' ? 'active' : ''}" data-action="voucher-subtab" data-subtab="shop">
          🛍️ 獎勵券兌換商店
        </button>
        <button type="button" class="seg-btn ${ui.voucherSubtab === 'wallet' ? 'active' : ''}" data-action="voucher-subtab" data-subtab="wallet">
          🎟️ 我的票夾 (${state.ownedVouchers.length})
        </button>
      </div>

      ${ui.voucherSubtab === 'shop' ? renderVoucherShop(state) : renderVoucherWallet(state)}
    </div>
  `;
}

function renderVoucherShop(state) {
  return `
    <div class="section-head">
      <h2 class="section-title"><span class="section-bar caramel"></span>二、獎勵券兌換清單</h2>
      <span class="card-badge caramel">Staycation 專屬</span>
    </div>
    <div class="voucher-list">
      ${state.vouchers
        .map((v) => {
          const canAfford = state.points >= v.cost;
          const isWished = state.wishlistVoucherId === v.id;
          return `
            <article class="ticket-card">
              <div class="ticket-main">
                <div class="ticket-head">
                  <span class="ticket-emoji">${esc(v.emoji || '🎟️')}</span>
                  <h3 class="ticket-name">${esc(v.name)}</h3>
                </div>
                <p class="ticket-desc">${esc(v.description)}</p>
                <div class="ticket-meta">
                  <button type="button" class="wish-btn ${isWished ? 'wished' : ''}" data-action="set-wish" data-id="${esc(v.id)}">
                    ${isWished ? '❤️ 心願目標中' : '🤍 設為心願'}
                  </button>
                  ${!canAfford ? `<span>還差 ${v.cost - state.points} 分</span>` : `<span style="color:#2B7A53;font-weight:700;">✨ 積分足夠</span>`}
                </div>
              </div>
              <div class="ticket-stub">
                <div class="ticket-cost">${v.cost}<small> 分</small></div>
                <button type="button" class="btn btn-caramel btn-sm" data-action="redeem-voucher" data-id="${esc(v.id)}" ${canAfford ? '' : 'disabled'}>
                  兌換
                </button>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderVoucherWallet(state) {
  if (!state.ownedVouchers.length) {
    return `
      <div class="card empty-state">
        <span class="emoji">🎟️</span>
        票夾還是空的喔！快去完成平日打卡累積積分，換取週末 Staycation 獎勵券吧 💖
      </div>
    `;
  }
  return `
    <div class="voucher-list">
      ${state.ownedVouchers
        .map((ov) => {
          const isUsed = ov.status === 'used';
          const slam = ui.justStampedVoucherId === ov.id ? 'slam' : '';
          return `
            <article class="ticket-card ${isUsed ? 'used' : ''}">
              ${isUsed ? `<div class="used-stamp ${slam}">已核銷 USED</div>` : ''}
              <div class="ticket-main">
                <div class="ticket-head">
                  <span class="ticket-emoji">${esc(ov.emoji || '🎟️')}</span>
                  <h3 class="ticket-name">${esc(ov.voucherName)}</h3>
                </div>
                <p class="ticket-desc">${esc(ov.description)}</p>
                <div class="ticket-meta">
                  <span>兌換於 ${formatDateTime(ov.redeemedAt)}</span>
                  ${isUsed ? `<span>核銷於 ${formatDateTime(ov.usedAt)}</span>` : ''}
                </div>
              </div>
              <div class="ticket-stub">
                <span class="status-pill ${ov.status}">${statusLabel(ov.status)}</span>
                ${
                  !isUsed
                    ? ui.role === 'gf'
                      ? `<button type="button" class="btn btn-primary btn-sm" data-action="use-voucher" data-id="${esc(ov.id)}">蓋章核銷</button>`
                      : `<span style="font-size:10.5px;color:var(--muted);line-height:1.3;">切女友模式<br/>蓋章使用</span>`
                    : `<span style="font-size:11px;color:var(--muted);">甜蜜完成 💖</span>`
                }
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderRecordsTab(state) {
  return `
    <div class="tab-view">
      <div class="segmented">
        <button type="button" class="seg-btn ${ui.recordsSubtab === 'diary' ? 'active' : ''}" data-action="records-subtab" data-subtab="diary">
          📸 可愛日記牆
        </button>
        <button type="button" class="seg-btn ${ui.recordsSubtab === 'audit' ? 'active' : ''}" data-action="records-subtab" data-subtab="audit">
          📊 Excel 試算表查核
        </button>
      </div>

      ${ui.recordsSubtab === 'diary' ? renderDiaryWall(state) : renderSpreadsheetAudit(state)}
    </div>
  `;
}

function renderDiaryWall(state) {
  if (!state.checkins.length) {
    return `
      <div class="card empty-state">
        <span class="emoji">📖</span>
        還沒有任何打卡日記喔～快去「打卡」留下你們的第一筆甜蜜紀錄吧 ✨
      </div>
    `;
  }
  return `
    <div class="diary-list">
      ${state.checkins
        .map((c) => {
          const href = safeHref(c.link);
          return `
            <article class="diary-card">
              <div class="diary-top">
                <div>
                  <div class="diary-title">${esc(c.taskEmoji)} ${esc(c.taskName)} <span class="points-pill">+${c.points} 分</span></div>
                  <div class="diary-time">${formatDateTime(c.createdAt)}</div>
                </div>
                <span class="status-pill ${c.status}">${statusLabel(c.status)}</span>
              </div>
              ${c.note ? `<p class="diary-note">${esc(c.note)}</p>` : ''}
              ${href ? `<a class="diary-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">🔗 ${esc(href)}</a>` : ''}
              ${c.photoDataUrl ? `<img class="diary-photo" src="${c.photoDataUrl}" alt="打卡照片" data-action="view-photo" data-src="${c.photoDataUrl}" />` : ''}
              ${c.gfReply ? `<div class="gf-reply-box">🎀 女友回覆：${esc(c.gfReply)}</div>` : ''}
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderSpreadsheetAudit(state) {
  const audit = computeAuditSummary(state);
  const { headers, rows } = getFilteredAuditRows(state, {
    sheetType: ui.auditSheet,
    range: ui.auditRange,
    status: ui.auditStatus
  });

  const statusOptions =
    ui.auditSheet === 'checkins'
      ? `
          <option value="all" ${ui.auditStatus === 'all' ? 'selected' : ''}>全部狀態</option>
          <option value="approved" ${ui.auditStatus === 'approved' ? 'selected' : ''}>已核准</option>
          <option value="pending" ${ui.auditStatus === 'pending' ? 'selected' : ''}>待審核</option>
          <option value="rejected" ${ui.auditStatus === 'rejected' ? 'selected' : ''}>已退回</option>
        `
      : ui.auditSheet === 'vouchers'
      ? `
          <option value="all" ${ui.auditStatus === 'all' ? 'selected' : ''}>全部狀態</option>
          <option value="unused" ${ui.auditStatus === 'unused' ? 'selected' : ''}>未使用</option>
          <option value="used" ${ui.auditStatus === 'used' ? 'selected' : ''}>已核銷</option>
        `
      : `<option value="all" selected>全部異動</option>`;

  return `
    <!-- Auto Balance Audit Card -->
    <section class="card audit-summary-card ${audit.isBalanced ? '' : 'mismatch'}">
      <div class="card-header">
        <h2 class="card-title">${audit.isBalanced ? '✅ 自動對帳：積分帳目相符' : '⚠️ 對帳發現差異'}</h2>
        <span class="card-badge ${audit.isBalanced ? 'mint' : ''}">核准 ${audit.earnedFromCheckins} − 兌換 ${audit.spentOnVouchers} = ${audit.expectedBalance}</span>
      </div>
      <div class="audit-grid">
        <div class="audit-stat">
          <div class="num" style="color:#2B7A53;">+${audit.earnedFromCheckins}</div>
          <div class="lbl">核准加分 (${audit.approvedCount}筆)</div>
        </div>
        <div class="audit-stat">
          <div class="num" style="color:var(--caramel-dark);">-${audit.spentOnVouchers}</div>
          <div class="lbl">兌換扣分 (${state.ownedVouchers.length}張)</div>
        </div>
        <div class="audit-stat">
          <div class="num">${audit.actualBalance}</div>
          <div class="lbl">目前可用結餘</div>
        </div>
      </div>
    </section>

    <!-- Spreadsheet Toolbar & Export -->
    <section class="card">
      <div class="card-header">
        <h2 class="card-title">📊 Excel / 試算表查核匯出</h2>
        <span class="card-badge">${rows.length} 筆資料</span>
      </div>

      <div class="export-bar">
        <button type="button" class="btn btn-mint btn-sm" data-action="export-xlsx">📥 Excel .xlsx</button>
        <button type="button" class="btn btn-soft btn-sm" data-action="export-csv">📄 下載 CSV</button>
        <button type="button" class="btn btn-outline btn-sm" data-action="copy-tsv">📋 複製貼表</button>
      </div>

      <div class="audit-toolbar">
        <select class="audit-select" id="auditSheetSelect" aria-label="工作表類型">
          <option value="checkins" ${ui.auditSheet === 'checkins' ? 'selected' : ''}>打卡審核明細</option>
          <option value="vouchers" ${ui.auditSheet === 'vouchers' ? 'selected' : ''}>獎勵券明細</option>
          <option value="ledger" ${ui.auditSheet === 'ledger' ? 'selected' : ''}>積分流水帳</option>
        </select>
        <select class="audit-select" id="auditRangeSelect" aria-label="時間區間">
          <option value="all" ${ui.auditRange === 'all' ? 'selected' : ''}>全部時間</option>
          <option value="week" ${ui.auditRange === 'week' ? 'selected' : ''}>本週</option>
          <option value="month" ${ui.auditRange === 'month' ? 'selected' : ''}>本月</option>
        </select>
        <select class="audit-select" id="auditStatusSelect" aria-label="狀態篩選">
          ${statusOptions}
        </select>
      </div>

      <div class="sheet-wrap">
        <table class="sheet-table">
          <thead>
            <tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${
              rows.length === 0
                ? `<tr><td colspan="${headers.length}" style="text-align:center;padding:24px;color:var(--muted);">此篩選條件下尚無資料</td></tr>`
                : rows
                    .map(
                      (r) => `
                        <tr>
                          ${r
                            .map((cell) => {
                              const s = String(cell);
                              const cls = s.startsWith('+')
                                ? 'num-col pos'
                                : s.startsWith('-') && /^-\d+$/.test(s)
                                ? 'num-col neg'
                                : '';
                              return `<td class="${cls}">${esc(s)}</td>`;
                            })
                            .join('')}
                        </tr>
                      `
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderManageTab(state) {
  const isGf = ui.role === 'gf';
  return `
    <div class="tab-view">
      <!-- Google Sheets Cloud Sync -->
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">☁️ Google 試算表即時連動</h2>
          <span class="card-badge ${store.cloudConnected ? 'mint' : ''}">
            ${store.cloudConnected ? '已連線雲端 ✅' : store.cloudConfig.url ? '待連線' : '未設定'}
          </span>
        </div>
        <p class="setting-desc" style="margin:0 0 10px;">
          貼上你的 Google Apps Script 網頁應用程式網址，男友與女友的手機就會即時同步打卡、照片與試算表對帳！
        </p>
        <div class="form-group">
          <label class="form-label" for="cloudUrlInput">Apps Script 網頁應用程式網址</label>
          <input id="cloudUrlInput" class="form-input" type="url" value="${esc(store.cloudConfig.url)}" placeholder="https://script.google.com/macros/s/.../exec" />
        </div>
        <div class="form-group">
          <label class="form-label" for="cloudSecretInput">情侶專屬密鑰（選填，需與 Code.gs 一致）</label>
          <input id="cloudSecretInput" class="form-input" type="password" value="${esc(store.cloudConfig.secret)}" placeholder="若 Code.gs 留空則不用填" />
        </div>
        ${store.lastSyncError ? `<p class="setting-desc" style="color:var(--danger);margin:0 0 8px;">⚠️ ${esc(store.lastSyncError)}</p>` : ''}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button type="button" class="btn btn-primary btn-sm" data-action="save-cloud">☁️ 儲存並同步</button>
          <button type="button" class="btn btn-soft btn-sm" data-action="pull-cloud" ${store.cloudConfig.url ? '' : 'disabled'}>🔄 拉取最新資料</button>
        </div>
      </section>

      <!-- Rules & Security -->
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">⚙️ 規則與安全設定</h2>
          <span class="card-badge">${isGf ? '女友可編輯' : '唯讀（切女友模式編輯）'}</span>
        </div>

        <div class="setting-row">
          <div>
            <div class="setting-title">打卡需女友審核</div>
            <div class="setting-desc">開啟後男友打卡需由女友按下核准才加分；關閉則打卡立即加分</div>
          </div>
          <label class="toggle">
            <input type="checkbox" id="toggleRequireApproval" ${state.settings.requireApproval ? 'checked' : ''} ${isGf ? '' : 'disabled'} />
            <span class="toggle-slider"></span>
          </label>
        </div>

        <div class="setting-row">
          <div>
            <div class="setting-title">女友模式 PIN 碼鎖</div>
            <div class="setting-desc">${state.settings.gfPin ? '已設定 4 位數 PIN 碼，防止男友偷偷按核准 😆' : '目前未上鎖，切換女友模式免密碼'}</div>
          </div>
          <button type="button" class="btn btn-soft btn-sm" data-action="config-pin" ${isGf ? '' : 'disabled'}>
            ${state.settings.gfPin ? '修改 / 解除' : '設定 PIN'}
          </button>
        </div>
      </section>

      <!-- Data Backup & Excel -->
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">💾 Excel 報表與 JSON 備份</h2>
          <span class="card-badge mint">${store.backendAvailable ? '後端自動存檔中' : '本機瀏覽器儲存'}</span>
        </div>
        <p class="setting-desc" style="margin:0 0 12px;">
          可隨時匯出含 4 張工作表的 Excel（.xlsx）查核報表，或下載完整 JSON 備份（含打卡照片）於另一支手機還原。
        </p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button type="button" class="btn btn-mint btn-sm" data-action="export-xlsx">📥 匯出 Excel (.xlsx)</button>
          <button type="button" class="btn btn-soft btn-sm" data-action="export-json">📦 匯出 JSON 備份</button>
          <button type="button" class="btn btn-outline btn-sm" data-action="import-json">📂 匯入 JSON 還原</button>
          <button type="button" class="btn btn-danger-soft btn-sm" data-action="reset-all" ${isGf ? '' : 'disabled'}>🗑️ 重設全部資料</button>
        </div>
        <input type="file" id="importJsonInput" accept="application/json" class="hidden" />
      </section>

      <!-- Custom Tasks & Vouchers (GF Mode) -->
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">📝 任務清單管理</h2>
          ${isGf ? `<button type="button" class="btn btn-primary btn-sm" data-action="edit-task">+ 新增任務</button>` : ''}
        </div>
        ${state.tasks
          .map(
            (t) => `
              <div class="manage-item">
                <div style="min-width:0;">
                  <div class="setting-title">${esc(t.emoji)} ${esc(t.name)} <span class="points-pill">+${t.points}</span></div>
                  <div class="setting-desc">${esc(t.condition)}</div>
                </div>
                ${
                  isGf
                    ? `<div style="display:flex;gap:6px;flex-shrink:0;">
                        <button type="button" class="btn btn-outline btn-sm" data-action="edit-task" data-id="${esc(t.id)}">編輯</button>
                        <button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-task" data-id="${esc(t.id)}">刪</button>
                      </div>`
                    : ''
                }
              </div>
            `
          )
          .join('')}
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">🎟️ 獎勵券清單管理</h2>
          ${isGf ? `<button type="button" class="btn btn-caramel btn-sm" data-action="edit-voucher">+ 新增獎勵券</button>` : ''}
        </div>
        ${state.vouchers
          .map(
            (v) => `
              <div class="manage-item">
                <div style="min-width:0;">
                  <div class="setting-title">${esc(v.emoji)} ${esc(v.name)} <span class="points-pill caramel">${v.cost} 分</span></div>
                  <div class="setting-desc">${esc(v.description)}</div>
                </div>
                ${
                  isGf
                    ? `<div style="display:flex;gap:6px;flex-shrink:0;">
                        <button type="button" class="btn btn-outline btn-sm" data-action="edit-voucher" data-id="${esc(v.id)}">編輯</button>
                        <button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-voucher" data-id="${esc(v.id)}">刪</button>
                      </div>`
                    : ''
                }
              </div>
            `
          )
          .join('')}
      </section>
    </div>
  `;
}

/* ==================== Modals ==================== */
function openModal(html) {
  const backdrop = document.getElementById('modalBackdrop');
  const sheet = document.getElementById('modalSheet');
  sheet.innerHTML = `<div class="modal-handle"></div>${html}`;
  backdrop.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
}

function openCheckinModal(taskId) {
  const task = store.state.tasks.find((t) => t.id === taskId);
  if (!task) return;
  let photoDataUrl = '';
  const isWeekendProposal = task.id === 'task_weekend' || task.name.includes('週末');

  openModal(`
    <h3 class="modal-title">${esc(task.emoji)} ${esc(task.name)}</h3>
    <p class="modal-sub">${esc(task.condition)}（完成可獲 <strong>+${task.points} 分</strong>）</p>

    <div class="form-group">
      <label class="form-label" for="chkNote">打卡小筆記 / 甜言蜜語</label>
      <textarea id="chkNote" class="form-textarea" placeholder="${esc(task.hint || '寫下今天的打卡心得吧～')}"></textarea>
    </div>

    ${
      isWeekendProposal
        ? `<div class="form-group">
            <label class="form-label" for="chkLink">週末景點 / 好去處連結（選填）</label>
            <input id="chkLink" class="form-input" type="url" placeholder="https://maps.google.com/..." />
          </div>`
        : ''
    }

    <div class="form-group">
      <label class="form-label">附上打卡照片（選填，自動壓縮省空間）</label>
      <div class="photo-upload-box" id="photoUploadBox">
        <div style="font-size:24px;margin-bottom:4px;">📷</div>
        <div style="font-size:13px;font-weight:700;color:var(--wine);">點擊選擇照片或拍照上傳</div>
        <div style="font-size:11px;color:var(--muted);margin-top:2px;">支援美食照、運動自拍、景點截圖</div>
      </div>
      <input type="file" id="chkPhotoInput" accept="image/*" class="hidden" />
      <div class="photo-preview-wrap hidden" id="photoPreviewWrap">
        <img id="chkPhotoPreview" alt="預覽照片" />
        <button type="button" class="photo-remove-btn" id="removePhotoBtn">✕ 移除</button>
      </div>
    </div>

    <div class="modal-actions">
      <button type="button" class="btn btn-outline" id="cancelModalBtn">取消</button>
      <button type="button" class="btn btn-primary" id="submitCheckinBtn">✨ 送出打卡</button>
    </div>
  `);

  const fileInput = document.getElementById('chkPhotoInput');
  const uploadBox = document.getElementById('photoUploadBox');
  const previewWrap = document.getElementById('photoPreviewWrap');
  const previewImg = document.getElementById('chkPhotoPreview');

  uploadBox.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      photoDataUrl = await compressImage(file);
      previewImg.src = photoDataUrl;
      previewWrap.classList.remove('hidden');
      uploadBox.classList.add('hidden');
    } catch (err) {
      showToast(err.message || '圖片處理失敗');
    }
  });

  document.getElementById('removePhotoBtn').addEventListener('click', () => {
    photoDataUrl = '';
    fileInput.value = '';
    previewWrap.classList.add('hidden');
    uploadBox.classList.remove('hidden');
  });

  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  document.getElementById('submitCheckinBtn').addEventListener('click', async (e) => {
    const note = document.getElementById('chkNote').value;
    const linkEl = document.getElementById('chkLink');
    const link = linkEl ? linkEl.value : '';
    const entry = await store.submitCheckin({ taskId: task.id, note, link, photoDataUrl });
    closeModal();
    ui.mascotHappy = true;
    setTimeout(() => { ui.mascotHappy = false; }, 1400);
    launchCelebration('hearts', e.currentTarget);
    if (entry.status === 'approved') {
      showFloatingScore(`+${entry.points} 分 ✨`);
      showToast(`打卡完成！立刻獲得 +${entry.points} 分 💖`);
    } else {
      showFloatingScore('已送出待審 💌');
      showToast('打卡已送出！等女朋友批改加分喔 ✨');
    }
    render();
  });
}

function openReviewModal(checkinId, mode) {
  const entry = store.state.checkins.find((c) => c.id === checkinId);
  if (!entry) return;
  const isApprove = mode === 'approve';
  openModal(`
    <h3 class="modal-title">${isApprove ? '✅ 核准加分' : '↩️ 退回打卡'}</h3>
    <p class="modal-sub">${esc(entry.taskEmoji)} ${esc(entry.taskName)}（${isApprove ? `+${entry.points} 分` : '不計分'}）</p>
    <div class="form-group">
      <label class="form-label" for="gfReplyInput">給男朋友的一句回覆（選填）</label>
      <input id="gfReplyInput" class="form-input" type="text" placeholder="${isApprove ? '做得好！週末給你抱抱 💖' : '再補張照片給我看看嘛～'}" />
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" id="cancelModalBtn">取消</button>
      <button type="button" class="btn ${isApprove ? 'btn-mint' : 'btn-danger-soft'}" id="confirmReviewBtn">
        ${isApprove ? `確認加 +${entry.points} 分` : '確認退回'}
      </button>
    </div>
  `);

  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  document.getElementById('confirmReviewBtn').addEventListener('click', async () => {
    const reply = document.getElementById('gfReplyInput').value;
    closeModal();
    if (isApprove) {
      await store.approveCheckin(checkinId, reply);
      ui.mascotHappy = true;
      setTimeout(() => { ui.mascotHappy = false; }, 1400);
      launchCelebration('confetti');
      showFloatingScore(`+${entry.points} 分 💖`);
      showToast(`已核准！男朋友獲得 +${entry.points} 分 🎉`);
    } else {
      await store.rejectCheckin(checkinId, reply);
      showToast('已退回該筆打卡');
    }
    render();
  });
}

function openPinModal({ mode, onSuccess }) {
  const title = mode === 'verify' ? '🔒 輸入女友模式 PIN 碼' : '🔒 設定女友模式 PIN 碼';
  const sub =
    mode === 'verify'
      ? '請輸入 4 位數 PIN 碼進入女友審核管理模式'
      : '輸入 4 位數數字即可上鎖；留空並儲存則解除密碼鎖';
  openModal(`
    <h3 class="modal-title">${title}</h3>
    <p class="modal-sub">${sub}</p>
    <div class="form-group">
      <input id="pinInput" class="form-input" type="password" inputmode="numeric" maxlength="4" placeholder="4 位數 PIN（例如 1314）" style="text-align:center;font-size:20px;letter-spacing:0.4em;" />
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" id="cancelModalBtn">取消</button>
      <button type="button" class="btn btn-primary" id="confirmPinBtn">確認</button>
    </div>
  `);

  const input = document.getElementById('pinInput');
  input.focus();
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  document.getElementById('confirmPinBtn').addEventListener('click', () => {
    const val = input.value.trim();
    if (mode === 'verify') {
      if (val === store.state.settings.gfPin) {
        closeModal();
        onSuccess();
      } else {
        showToast('PIN 碼不正確喔 🙈');
      }
    } else {
      if (val !== '' && !/^\d{4}$/.test(val)) {
        showToast('請輸入 4 位數數字，或留空以解除上鎖');
        return;
      }
      closeModal();
      onSuccess(val);
    }
  });
}

function openTaskEditorModal(taskId = null) {
  const existing = taskId ? store.state.tasks.find((t) => t.id === taskId) : null;
  openModal(`
    <h3 class="modal-title">${existing ? '編輯任務' : '新增任務'}</h3>
    <div class="form-group">
      <label class="form-label">圖示 Emoji</label>
      <input id="tEmoji" class="form-input" value="${esc(existing?.emoji || '✨')}" maxlength="4" />
    </div>
    <div class="form-group">
      <label class="form-label">任務名稱</label>
      <input id="tName" class="form-input" value="${esc(existing?.name || '')}" placeholder="例如：睡前晚安語音" />
    </div>
    <div class="form-group">
      <label class="form-label">獎勵積分</label>
      <input id="tPoints" class="form-input" type="number" min="1" value="${existing?.points ?? 15}" />
    </div>
    <div class="form-group">
      <label class="form-label">觸發 / 完成條件</label>
      <textarea id="tCond" class="form-textarea" placeholder="描述怎麼樣算完成任務">${esc(existing?.condition || '')}</textarea>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" id="cancelModalBtn">取消</button>
      <button type="button" class="btn btn-primary" id="saveTaskBtn">儲存任務</button>
    </div>
  `);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  document.getElementById('saveTaskBtn').addEventListener('click', async () => {
    const name = document.getElementById('tName').value.trim();
    if (!name) return showToast('請輸入任務名稱');
    await store.saveTask({
      id: existing?.id,
      emoji: document.getElementById('tEmoji').value,
      name,
      points: document.getElementById('tPoints').value,
      condition: document.getElementById('tCond').value,
      hint: existing?.hint || ''
    });
    closeModal();
    showToast('已儲存任務清單 ✨');
    render();
  });
}

function openVoucherEditorModal(voucherId = null) {
  const existing = voucherId ? store.state.vouchers.find((v) => v.id === voucherId) : null;
  openModal(`
    <h3 class="modal-title">${existing ? '編輯獎勵券' : '新增獎勵券'}</h3>
    <div class="form-group">
      <label class="form-label">圖示 Emoji</label>
      <input id="vEmoji" class="form-input" value="${esc(existing?.emoji || '🎟️')}" maxlength="4" />
    </div>
    <div class="form-group">
      <label class="form-label">獎勵券名稱</label>
      <input id="vName" class="form-input" value="${esc(existing?.name || '')}" placeholder="例如：週末早餐送上床券" />
    </div>
    <div class="form-group">
      <label class="form-label">所需積分</label>
      <input id="vCost" class="form-input" type="number" min="1" value="${existing?.cost ?? 50}" />
    </div>
    <div class="form-group">
      <label class="form-label">使用情境 / 備註</label>
      <textarea id="vDesc" class="form-textarea" placeholder="描述兌換後怎麼使用">${esc(existing?.description || '')}</textarea>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-outline" id="cancelModalBtn">取消</button>
      <button type="button" class="btn btn-caramel" id="saveVoucherBtn">儲存獎勵券</button>
    </div>
  `);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  document.getElementById('saveVoucherBtn').addEventListener('click', async () => {
    const name = document.getElementById('vName').value.trim();
    if (!name) return showToast('請輸入獎勵券名稱');
    await store.saveVoucher({
      id: existing?.id,
      emoji: document.getElementById('vEmoji').value,
      name,
      cost: document.getElementById('vCost').value,
      description: document.getElementById('vDesc').value
    });
    closeModal();
    showToast('已儲存獎勵券清單 🎟️');
    render();
  });
}

function openPhotoModal(src) {
  openModal(`
    <img src="${src}" alt="打卡大圖" style="width:100%;max-height:70vh;object-fit:contain;border-radius:16px;" />
    <div class="modal-actions">
      <button type="button" class="btn btn-primary" id="cancelModalBtn">關閉預覽</button>
    </div>
  `);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
}

/* ==================== Global Event Delegation ==================== */
function bindEvents() {
  // Role Switch
  document.querySelectorAll('.role-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetRole = btn.dataset.role;
      if (targetRole === ui.role) return;
      if (targetRole === 'gf' && store.state.settings.gfPin) {
        openPinModal({
          mode: 'verify',
          onSuccess: () => {
            ui.role = 'gf';
            showToast('歡迎回到女友審核模式 🎀');
            render();
          }
        });
      } else {
        ui.role = targetRole;
        showToast(targetRole === 'gf' ? '已切換為女友審核模式 🎀' : '已切換為男友打卡模式 🐻');
        render();
      }
    });
  });

  // Bottom Navigation
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.tab = btn.dataset.tab;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  // Tap top sync badge to pull latest from Google Sheets
  document.getElementById('syncBadge')?.addEventListener('click', async () => {
    if (!store.cloudConfig.url) return;
    try {
      await store.pullFromCloud();
      showToast('已同步最新雲端資料 ☁️✨');
      render();
    } catch (err) {
      showToast(err.message || '雲端同步失敗');
    }
  });

  // Close modal on backdrop click
  document.getElementById('modalBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modalBackdrop') closeModal();
  });

  // Delegated clicks inside main content
  document.getElementById('mainContent').addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;

    if (action === 'pet-mascot') {
      ui.mascotHappy = true;
      launchCelebration('hearts', el);
      showToast('小熊幫你加油打氣！今天也要乖乖打卡喔 🐻💖');
      render();
      setTimeout(() => { ui.mascotHappy = false; }, 1300);
      return;
    }

    if (action === 'go-vouchers') {
      ui.tab = 'vouchers';
      ui.voucherSubtab = 'shop';
      render();
      return;
    }

    if (action === 'open-checkin') {
      openCheckinModal(el.dataset.taskId);
      return;
    }

    if (action === 'open-review') {
      openReviewModal(el.dataset.id, el.dataset.mode);
      return;
    }

    if (action === 'view-photo') {
      openPhotoModal(el.dataset.src);
      return;
    }

    if (action === 'voucher-subtab') {
      ui.voucherSubtab = el.dataset.subtab;
      render();
      return;
    }

    if (action === 'set-wish') {
      await store.setWishlistVoucher(el.dataset.id);
      launchCelebration('sparkle', el);
      showToast('已設為心願目標獎勵券！首頁會幫你追蹤進度 🎯');
      render();
      return;
    }

    if (action === 'redeem-voucher') {
      try {
        const owned = await store.redeemVoucher(el.dataset.id);
        launchCelebration('confetti', el);
        showFloatingScore(`-${owned.cost} 分 🎟️`, el);
        showToast(`兌換成功！《${owned.voucherName}》已收進「我的票夾」🎉`);
        ui.voucherSubtab = 'wallet';
        render();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    if (action === 'use-voucher') {
      const owned = await store.useOwnedVoucher(el.dataset.id);
      if (owned) {
        ui.justStampedVoucherId = owned.id;
        launchCelebration('hearts', el);
        showToast(`已蓋章核銷《${owned.voucherName}》！甜蜜享受週末吧 💖`);
        render();
      }
      return;
    }

    if (action === 'records-subtab') {
      ui.recordsSubtab = el.dataset.subtab;
      render();
      return;
    }

    if (action === 'export-xlsx') {
      try {
        await downloadXlsxAudit(store.state, store.backendAvailable);
        launchCelebration('sparkle', el);
        showToast('已下載多工作表 Excel (.xlsx) 查核報表 📊');
      } catch (err) {
        showToast(err.message || '匯出失敗');
      }
      return;
    }

    if (action === 'export-csv') {
      downloadCsvAudit(store.state, {
        sheetType: ui.auditSheet,
        range: ui.auditRange,
        status: ui.auditStatus
      });
      showToast('已下載 CSV 查核表（UTF-8 繁體中文零亂碼）📄');
      return;
    }

    if (action === 'copy-tsv') {
      await copyTsvAudit(store.state, {
        sheetType: ui.auditSheet,
        range: ui.auditRange,
        status: ui.auditStatus
      });
      showToast('已複製試算表格式！可直接貼上到 Excel / Google Sheets 📋');
      return;
    }

    if (action === 'save-cloud') {
      const url = document.getElementById('cloudUrlInput')?.value || '';
      const secret = document.getElementById('cloudSecretInput')?.value || '';
      try {
        await store.setCloudConfig({ url, secret });
        if (url.trim()) {
          launchCelebration('sparkle', el);
          showToast('已成功連線至 Google 試算表並完成同步 ☁️✅');
        } else {
          showToast('已清除雲端設定，切回本機儲存模式');
        }
        render();
      } catch (err) {
        showToast(err.message || '雲端連線失敗，請檢查網址與權限');
        render();
      }
      return;
    }

    if (action === 'pull-cloud') {
      try {
        await store.pullFromCloud();
        showToast('已從 Google 試算表拉取最新資料 🔄✨');
        render();
      } catch (err) {
        showToast(err.message || '同步失敗');
        render();
      }
      return;
    }

    if (action === 'config-pin') {
      openPinModal({
        mode: 'set',
        onSuccess: async (pin) => {
          await store.updateSettings({ gfPin: pin });
          showToast(pin ? '已設定女友模式 PIN 碼鎖 🔒' : '已解除 PIN 碼鎖');
          render();
        }
      });
      return;
    }

    if (action === 'export-json') {
      const json = store.exportStateJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `boyfriend_checkin_backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('已匯出完整 JSON 備份 📦');
      return;
    }

    if (action === 'import-json') {
      document.getElementById('importJsonInput')?.click();
      return;
    }

    if (action === 'reset-all') {
      if (confirm('確定要重設全部打卡紀錄、積分與票夾嗎？建議先匯出備份喔！')) {
        await store.resetAll();
        ui.lastDisplayedPoints = 0;
        showToast('已重設為初始狀態');
        render();
      }
      return;
    }

    if (action === 'edit-task') {
      openTaskEditorModal(el.dataset.id || null);
      return;
    }

    if (action === 'delete-task') {
      if (confirm('確定要刪除這項任務嗎？')) {
        await store.deleteTask(el.dataset.id);
        showToast('已刪除任務');
        render();
      }
      return;
    }

    if (action === 'edit-voucher') {
      openVoucherEditorModal(el.dataset.id || null);
      return;
    }

    if (action === 'delete-voucher') {
      if (confirm('確定要刪除這張獎勵券嗎？')) {
        await store.deleteVoucher(el.dataset.id);
        showToast('已刪除獎勵券');
        render();
      }
    }
  });

  // Delegated changes (select filters, toggles, file import)
  document.getElementById('mainContent').addEventListener('change', async (e) => {
    const target = e.target;
    if (target.id === 'auditSheetSelect') {
      ui.auditSheet = target.value;
      ui.auditStatus = 'all';
      render();
    } else if (target.id === 'auditRangeSelect') {
      ui.auditRange = target.value;
      render();
    } else if (target.id === 'auditStatusSelect') {
      ui.auditStatus = target.value;
      render();
    } else if (target.id === 'toggleRequireApproval') {
      await store.updateSettings({ requireApproval: target.checked });
      showToast(target.checked ? '已開啟女友審核模式 🎀' : '已改為打卡立即加分 ⚡');
      render();
    } else if (target.id === 'importJsonInput') {
      const file = target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        await store.importStateJson(text);
        showToast('備份還原成功！✨');
        render();
      } catch (err) {
        showToast(err.message || '匯入失敗');
      }
    }
  });
}

/* ==================== Bootstrap ==================== */
async function bootstrap() {
  bindEvents();
  await store.init();
  ui.lastDisplayedPoints = store.state.points;
  render();

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bootstrap();
