/**
 * Zero-dependency pure client-side OpenXML (.xlsx) multi-sheet workbook generator.
 * Works 100% offline and on static hosts like GitHub Pages.
 */

import { computeAuditSummary, formatDateTime, getWeekdayLabel, statusLabel } from './spreadsheet.js';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipStore(entries) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBytes = encoder.encode(name);
    const dataBytes = typeof content === 'string' ? encoder.encode(content) : content;
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // Local file header (30 bytes + name)
    const lh = new ArrayBuffer(30);
    const lv = new DataView(lh);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true);         // version needed
    lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lv.setUint16(8, 0, true);          // method 0 = store
    lv.setUint16(10, 0, true);         // mod time
    lv.setUint16(12, 0, true);         // mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);

    localParts.push(new Uint8Array(lh), nameBytes, dataBytes);

    // Central directory header (46 bytes + name)
    const ch = new ArrayBuffer(46);
    const cv = new DataView(ch);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);

    centralParts.push(new Uint8Array(ch), nameBytes);
    offset += 30 + nameBytes.length + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}

function xmlEsc(val) {
  return String(val ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(idx) {
  let n = idx;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildSheetXml(headers, rows, widths) {
  const colsXml = widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const headerCells = headers
    .map((h, i) => `<c r="${colLetter(i + 1)}1" t="inlineStr" s="1"><is><t>${xmlEsc(h)}</t></is></c>`)
    .join('');

  const rowXmls = [`<row r="1" ht="24" customHeight="1">${headerCells}</row>`];

  rows.forEach((row, rIdx) => {
    const rNum = rIdx + 2;
    const cells = row
      .map((val, cIdx) => {
        const ref = `${colLetter(cIdx + 1)}${rNum}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}" s="2"><v>${val}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr" s="2"><is><t>${xmlEsc(val)}</t></is></c>`;
      })
      .join('');
    rowXmls.push(`<row r="${rNum}">${cells}</row>`);
  });

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowXmls.join('')}</sheetData>` +
    '</worksheet>'
  );
}

export function buildClientAuditXlsxBlob(state) {
  const audit = computeAuditSummary(state);

  const summaryHeaders = ['查核項目', '數值 / 結果', '說明'];
  const summaryRows = [
    ['匯出時間', formatDateTime(new Date().toISOString()), '報表產生時間'],
    ['對帳狀態', audit.isBalanced ? '帳目相符 ✅' : `差異 ${audit.discrepancy} 分 ⚠️`, '驗證：核准總加分 - 兌換總扣分 = 目前可用積分'],
    ['目前可用積分', audit.actualBalance, 'App 顯示之可用餘額'],
    ['核准打卡總加分', audit.earnedFromCheckins, `共 ${audit.approvedCount} 筆已核准打卡`],
    ['獎勵券兌換總扣分', audit.spentOnVouchers, `共兌換 ${state.ownedVouchers.length} 張獎勵券`],
    ['應有理論結餘', audit.expectedBalance, '核准總加分 - 兌換總扣分'],
    ['待女友審核打卡數', audit.pendingCount, '尚未計入積分的待審項目'],
    ['已退回打卡數', audit.rejectedCount, '退回重補之項目'],
    ['未使用獎勵券張數', audit.unusedVouchers, '票夾中尚可使用'],
    ['已核銷獎勵券張數', audit.usedVouchers, '週末 Staycation 已核銷']
  ];

  const taskNames = Object.keys(audit.taskCounts);
  if (taskNames.length) {
    summaryRows.push(['', '', '']);
    summaryRows.push(['--- 各任務完成次數統計 ---', '完成次數', '備註']);
    for (const name of taskNames) {
      summaryRows.push([name, audit.taskCounts[name], '已核准打卡次數']);
    }
  }

  const checkinHeaders = ['打卡時間', '星期', '任務名稱', '積分', '審核狀態', '打卡筆記', '週末提案連結', '附照', '女友回覆', '審核時間'];
  const checkinRows = state.checkins.map((c) => [
    formatDateTime(c.createdAt),
    getWeekdayLabel(c.createdAt),
    c.taskName || '',
    Number(c.points || 0),
    statusLabel(c.status),
    c.note || '',
    c.link || '',
    c.photoDataUrl ? '有' : '無',
    c.gfReply || '',
    formatDateTime(c.reviewedAt)
  ]);

  const voucherHeaders = ['兌換時間', '獎勵券名稱', '扣除積分', '使用情境', '狀態', '核銷時間'];
  const voucherRows = state.ownedVouchers.map((v) => [
    formatDateTime(v.redeemedAt),
    v.voucherName || '',
    -Number(v.cost || 0),
    v.description || '',
    statusLabel(v.status),
    v.usedAt ? formatDateTime(v.usedAt) : '—'
  ]);

  const ledgerHeaders = ['時間', '異動類別', '項目名稱', '積分異動', '異動後結餘', '備註'];
  const ledgerRows = audit.ledger.map((ev) => [
    formatDateTime(ev.time),
    ev.type,
    ev.title,
    ev.delta,
    ev.balanceAfter,
    ev.note || ''
  ]);

  const sheets = [
    { name: '對帳總覽', headers: summaryHeaders, rows: summaryRows, widths: [26, 20, 42] },
    { name: '打卡審核明細', headers: checkinHeaders, rows: checkinRows, widths: [19, 8, 22, 10, 12, 32, 28, 8, 26, 19] },
    { name: '獎勵券明細', headers: voucherHeaders, rows: voucherRows, widths: [19, 26, 12, 36, 12, 19] },
    { name: '積分流水帳', headers: ledgerHeaders, rows: ledgerRows, widths: [19, 12, 24, 12, 14, 30] }
  ];

  const sheetOverrides = sheets
    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('');

  const sheetsXml = sheets
    .map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');

  const relsXml =
    sheets
      .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;

  const entries = [
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheetOverrides +
        '</Types>'
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>'
    },
    {
      name: 'xl/workbook.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets>${sheetsXml}</sheets>` +
        '</workbook>'
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        relsXml +
        '</Relationships>'
    },
    {
      name: 'xl/styles.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="2">' +
        '<font><sz val="11"/><name val="Arial"/></font>' +
        '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>' +
        '</fonts>' +
        '<fills count="3">' +
        '<fill><patternFill patternType="none"/></fill>' +
        '<fill><patternFill patternType="gray125"/></fill>' +
        '<fill><patternFill patternType="solid"><fgColor rgb="FF6D3B47"/><bgColor indexed="64"/></patternFill></fill>' +
        '</fills>' +
        '<borders count="2">' +
        '<border><left/><right/><top/><bottom/><diagonal/></border>' +
        '<border><left style="thin"><color rgb="FFEAE0D7"/></left><right style="thin"><color rgb="FFEAE0D7"/></right><top style="thin"><color rgb="FFEAE0D7"/></top><bottom style="thin"><color rgb="FFEAE0D7"/></bottom><diagonal/></border>' +
        '</borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="3">' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
        '</cellXfs>' +
        '</styleSheet>'
    }
  ];

  sheets.forEach((s, i) => {
    entries.push({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      content: buildSheetXml(s.headers, s.rows, s.widths)
    });
  });

  return buildZipStore(entries);
}
