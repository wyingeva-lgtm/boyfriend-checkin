const WEEKDAY_NAMES = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export function getWeekdayLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return WEEKDAY_NAMES[d.getDay()];
}

export function statusLabel(status) {
  switch (status) {
    case 'approved': return '已核准';
    case 'pending': return '待審核';
    case 'rejected': return '已退回';
    case 'unused': return '未使用';
    case 'used': return '已核銷';
    default: return status;
  }
}

export function computeAuditSummary(state) {
  const approvedCheckins = state.checkins.filter((c) => c.status === 'approved');
  const pendingCheckins = state.checkins.filter((c) => c.status === 'pending');
  const rejectedCheckins = state.checkins.filter((c) => c.status === 'rejected');

  const earnedFromCheckins = approvedCheckins.reduce((sum, c) => sum + Number(c.points || 0), 0);
  const spentOnVouchers = state.ownedVouchers.reduce((sum, v) => sum + Number(v.cost || 0), 0);
  const expectedBalance = earnedFromCheckins - spentOnVouchers;
  const actualBalance = Number(state.points || 0);
  const discrepancy = actualBalance - expectedBalance;

  // Build chronological points ledger
  const rawEvents = [];
  for (const c of approvedCheckins) {
    rawEvents.push({
      time: c.reviewedAt || c.createdAt,
      type: '打卡加分',
      title: c.taskName,
      delta: Number(c.points || 0),
      note: c.note || c.gfReply || ''
    });
  }
  for (const v of state.ownedVouchers) {
    rawEvents.push({
      time: v.redeemedAt,
      type: '兌換扣分',
      title: v.voucherName,
      delta: -Number(v.cost || 0),
      note: v.status === 'used' ? `已於 ${formatDateTime(v.usedAt)} 核銷` : '尚未核銷'
    });
  }
  rawEvents.sort((a, b) => new Date(a.time) - new Date(b.time));

  let running = 0;
  const ledger = rawEvents.map((ev) => {
    running += ev.delta;
    return { ...ev, balanceAfter: running };
  });

  // Task breakdown
  const taskCounts = {};
  for (const c of approvedCheckins) {
    taskCounts[c.taskName] = (taskCounts[c.taskName] || 0) + 1;
  }

  return {
    approvedCount: approvedCheckins.length,
    pendingCount: pendingCheckins.length,
    rejectedCount: rejectedCheckins.length,
    earnedFromCheckins,
    spentOnVouchers,
    expectedBalance,
    actualBalance,
    discrepancy,
    isBalanced: discrepancy === 0,
    unusedVouchers: state.ownedVouchers.filter((v) => v.status === 'unused').length,
    usedVouchers: state.ownedVouchers.filter((v) => v.status === 'used').length,
    ledger,
    taskCounts
  };
}

function withinRange(iso, range) {
  if (range === 'all') return true;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  if (range === 'week') {
    const day = now.getDay();
    const diffToMon = (day === 0 ? -6 : 1 - day);
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon);
    return d >= monday;
  }
  if (range === 'month') {
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }
  return true;
}

export function getFilteredAuditRows(state, { sheetType = 'checkins', range = 'all', status = 'all' }) {
  if (sheetType === 'checkins') {
    const headers = ['打卡時間', '星期', '任務名稱', '積分', '審核狀態', '打卡筆記', '附照', '女友回覆'];
    const rows = state.checkins
      .filter((c) => withinRange(c.createdAt, range))
      .filter((c) => status === 'all' || c.status === status)
      .map((c) => [
        formatDateTime(c.createdAt),
        getWeekdayLabel(c.createdAt),
        c.taskName,
        `+${c.points}`,
        statusLabel(c.status),
        c.note || '',
        c.photoDataUrl ? '有' : '無',
        c.gfReply || ''
      ]);
    return { headers, rows };
  }

  if (sheetType === 'vouchers') {
    const headers = ['兌換時間', '獎勵券名稱', '扣除積分', '使用情境', '狀態', '核銷時間'];
    const rows = state.ownedVouchers
      .filter((v) => withinRange(v.redeemedAt, range))
      .filter((v) => status === 'all' || v.status === status)
      .map((v) => [
        formatDateTime(v.redeemedAt),
        v.voucherName,
        `-${v.cost}`,
        v.description || '',
        statusLabel(v.status),
        v.usedAt ? formatDateTime(v.usedAt) : '—'
      ]);
    return { headers, rows };
  }

  const audit = computeAuditSummary(state);
  const headers = ['時間', '類別', '項目名稱', '積分異動', '結餘積分', '備註'];
  const rows = [...audit.ledger]
    .reverse()
    .filter((item) => withinRange(item.time, range))
    .map((item) => [
      formatDateTime(item.time),
      item.type,
      item.title,
      item.delta > 0 ? `+${item.delta}` : String(item.delta),
      String(item.balanceAfter),
      item.note || ''
    ]);
  return { headers, rows };
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function downloadCsvAudit(state, filterOpts) {
  const { headers, rows } = getFilteredAuditRows(state, filterOpts);
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(','))
  ];
  // UTF-8 BOM so Microsoft Excel renders Traditional Chinese cleanly
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `男朋友打卡查核表_${filterOpts.sheetType}_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function copyTsvAudit(state, filterOpts) {
  const { headers, rows } = getFilteredAuditRows(state, filterOpts);
  const clean = (v) => String(v ?? '').replace(/\t|\r|\n/g, ' ');
  const tsv = [
    headers.map(clean).join('\t'),
    ...rows.map((r) => r.map(clean).join('\t'))
  ].join('\n');

  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(tsv);
    return true;
  }
  const ta = document.createElement('textarea');
  ta.value = tsv;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  return true;
}

export async function downloadXlsxAudit(state, hasBackend = false) {
  let blob = null;
  if (hasBackend) {
    try {
      const resp = await fetch('./api/export/excel');
      if (resp.ok) {
        blob = await resp.blob();
      }
    } catch {
      // Fall back to pure client-side .xlsx generator
    }
  }
  if (!blob) {
    const { buildClientAuditXlsxBlob } = await import('./xlsx-client.js');
    blob = buildClientAuditXlsxBlob(state);
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `男朋友打卡查核報表_${stamp}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}
