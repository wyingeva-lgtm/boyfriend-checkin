"""Zero-dependency OpenXML (.xlsx) multi-sheet audit workbook exporter."""

from __future__ import annotations

import io
import re
import zipfile
from datetime import datetime
from typing import Any
from xml.sax.saxutils import escape

INVALID_XML_RE = re.compile(r"[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]")
WEEKDAY_ZH = ["週一", "週二", "週三", "週四", "週五", "週六", "週日"]

STATUS_ZH = {
    "approved": "已核准",
    "pending": "待審核",
    "rejected": "已退回",
    "unused": "未使用",
    "used": "已核銷",
}


def _clean_text(value: Any) -> str:
    return INVALID_XML_RE.sub("", str(value if value is not None else ""))


def _fmt_dt(iso: str | None) -> str:
    if not iso:
        return "—"
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        return dt.astimezone().strftime("%Y-%m-%d %H:%M")
    except ValueError:
        return str(iso)


def _fmt_weekday(iso: str | None) -> str:
    if not iso:
        return ""
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone()
        return WEEKDAY_ZH[dt.weekday()]
    except ValueError:
        return ""


def _col_letter(col_idx: int) -> str:
    """1-based column index -> Excel column letters (1 -> A, 27 -> AA)."""
    letters = []
    n = col_idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        letters.append(chr(65 + rem))
    return "".join(reversed(letters))


def _build_sheet_xml(headers: list[str], rows: list[list[Any]], col_widths: list[int]) -> str:
    cols_xml = "".join(
        f'<col min="{i}" max="{i}" width="{w}" customWidth="1"/>'
        for i, w in enumerate(col_widths, start=1)
    )

    row_xml_parts: list[str] = []

    # Header row (style 1: wine fill, white bold text)
    header_cells = []
    for c_idx, h in enumerate(headers, start=1):
        ref = f"{_col_letter(c_idx)}1"
        header_cells.append(
            f'<c r="{ref}" t="inlineStr" s="1"><is><t>{escape(_clean_text(h))}</t></is></c>'
        )
    row_xml_parts.append(f'<row r="1" ht="24" customHeight="1">{"".join(header_cells)}</row>')

    # Data rows
    for r_idx, row in enumerate(rows, start=2):
        cells = []
        for c_idx, val in enumerate(row, start=1):
            ref = f"{_col_letter(c_idx)}{r_idx}"
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                cells.append(f'<c r="{ref}" s="2"><v>{val}</v></c>')
            else:
                cells.append(
                    f'<c r="{ref}" t="inlineStr" s="2"><is><t>{escape(_clean_text(val))}</t></is></c>'
                )
        row_xml_parts.append(f'<row r="{r_idx}">{"".join(cells)}</row>')

    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f"<cols>{cols_xml}</cols>"
        f'<sheetData>{"".join(row_xml_parts)}</sheetData>'
        "</worksheet>"
    )


def build_audit_xlsx(state: dict[str, Any]) -> bytes:
    """Generate a 4-sheet Excel (.xlsx) audit report from app state."""
    checkins = state.get("checkins") or []
    owned_vouchers = state.get("ownedVouchers") or []

    approved = [c for c in checkins if c.get("status") == "approved"]
    pending = [c for c in checkins if c.get("status") == "pending"]
    rejected = [c for c in checkins if c.get("status") == "rejected"]

    earned_sum = sum(int(c.get("points", 0) or 0) for c in approved)
    spent_sum = sum(int(v.get("cost", 0) or 0) for v in owned_vouchers)
    expected_balance = earned_sum - spent_sum
    actual_balance = int(state.get("points", 0) or 0)
    is_balanced = actual_balance == expected_balance

    # Sheet 1: Audit Summary
    summary_headers = ["查核項目", "數值 / 結果", "說明"]
    summary_rows: list[list[Any]] = [
        ["匯出時間", datetime.now().strftime("%Y-%m-%d %H:%M:%S"), "報表產生時間"],
        ["對帳狀態", "帳目相符 ✅" if is_balanced else f"差異 {actual_balance - expected_balance} 分 ⚠️", "驗證：核准總加分 - 兌換總扣分 = 目前可用積分"],
        ["目前可用積分", actual_balance, "App 顯示之可用餘額"],
        ["核准打卡總加分", earned_sum, f"共 {len(approved)} 筆已核准打卡"],
        ["獎勵券兌換總扣分", spent_sum, f"共兌換 {len(owned_vouchers)} 張獎勵券"],
        ["應有理論結餘", expected_balance, "核准總加分 - 兌換總扣分"],
        ["待女友審核打卡數", len(pending), "尚未計入積分的待審項目"],
        ["已退回打卡數", len(rejected), "退回重補之項目"],
        ["未使用獎勵券張數", sum(1 for v in owned_vouchers if v.get("status") == "unused"), "票夾中尚可使用"],
        ["已核銷獎勵券張數", sum(1 for v in owned_vouchers if v.get("status") == "used"), "週末 Staycation 已核銷"],
    ]

    # Task breakdown appended to summary
    task_counts: dict[str, int] = {}
    for c in approved:
        name = c.get("taskName", "未命名任務")
        task_counts[name] = task_counts.get(name, 0) + 1
    if task_counts:
        summary_rows.append(["", "", ""])
        summary_rows.append(["--- 各任務完成次數統計 ---", "完成次數", "備註"])
        for t_name, cnt in task_counts.items():
            summary_rows.append([t_name, cnt, "已核准打卡次數"])

    # Sheet 2: Check-in Audit Log
    checkin_headers = [
        "打卡時間", "星期", "任務名稱", "積分", "審核狀態",
        "打卡筆記", "週末提案連結", "附照", "女友回覆", "審核時間"
    ]
    checkin_rows = [
        [
            _fmt_dt(c.get("createdAt")),
            _fmt_weekday(c.get("createdAt")),
            c.get("taskName", ""),
            int(c.get("points", 0) or 0),
            STATUS_ZH.get(c.get("status", ""), c.get("status", "")),
            c.get("note", ""),
            c.get("link", ""),
            "有" if c.get("photoDataUrl") else "無",
            c.get("gfReply", ""),
            _fmt_dt(c.get("reviewedAt")),
        ]
        for c in checkins
    ]

    # Sheet 3: Voucher Audit Log
    voucher_headers = ["兌換時間", "獎勵券名稱", "扣除積分", "使用情境", "狀態", "核銷時間"]
    voucher_rows = [
        [
            _fmt_dt(v.get("redeemedAt")),
            v.get("voucherName", ""),
            -int(v.get("cost", 0) or 0),
            v.get("description", ""),
            STATUS_ZH.get(v.get("status", ""), v.get("status", "")),
            _fmt_dt(v.get("usedAt")) if v.get("usedAt") else "—",
        ]
        for v in owned_vouchers
    ]

    # Sheet 4: Points Ledger
    events: list[dict[str, Any]] = []
    for c in approved:
        events.append({
            "time": c.get("reviewedAt") or c.get("createdAt") or "",
            "type": "打卡加分",
            "title": c.get("taskName", ""),
            "delta": int(c.get("points", 0) or 0),
            "note": c.get("note") or c.get("gfReply") or "",
        })
    for v in owned_vouchers:
        events.append({
            "time": v.get("redeemedAt") or "",
            "type": "兌換扣分",
            "title": v.get("voucherName", ""),
            "delta": -int(v.get("cost", 0) or 0),
            "note": f"已核銷 ({_fmt_dt(v.get('usedAt'))})" if v.get("status") == "used" else "未使用",
        })
    events.sort(key=lambda e: e["time"])

    running = 0
    ledger_headers = ["時間", "異動類別", "項目名稱", "積分異動", "異動後結餘", "備註"]
    ledger_rows = []
    for ev in events:
        running += ev["delta"]
        ledger_rows.append([
            _fmt_dt(ev["time"]),
            ev["type"],
            ev["title"],
            ev["delta"],
            running,
            ev["note"],
        ])

    sheets = [
        ("對帳總覽", summary_headers, summary_rows, [26, 20, 42]),
        ("打卡審核明細", checkin_headers, checkin_rows, [19, 8, 22, 10, 12, 32, 28, 8, 26, 19]),
        ("獎勵券明細", voucher_headers, voucher_rows, [19, 26, 12, 36, 12, 19]),
        ("積分流水帳", ledger_headers, ledger_rows, [19, 12, 24, 12, 14, 30]),
    ]

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        sheet_overrides = "".join(
            f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(1, len(sheets) + 1)
        )
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            f"{sheet_overrides}"
            "</Types>",
        )

        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>",
        )

        sheets_xml = "".join(
            f'<sheet name="{escape(name)}" sheetId="{i}" r:id="rId{i}"/>'
            for i, (name, _, _, _) in enumerate(sheets, start=1)
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f"<sheets>{sheets_xml}</sheets>"
            "</workbook>",
        )

        rels_xml = "".join(
            f'<Relationship Id="rId{i}" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
            f'Target="worksheets/sheet{i}.xml"/>'
            for i in range(1, len(sheets) + 1)
        )
        rels_xml += (
            f'<Relationship Id="rId{len(sheets) + 1}" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
            'Target="styles.xml"/>'
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            f"{rels_xml}"
            "</Relationships>",
        )

        # Minimal styles: 0=default, 1=wine header (white bold), 2=clean body cell
        zf.writestr(
            "xl/styles.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            "<fonts count=\"2\">"
            '<font><sz val="11"/><name val="Arial"/></font>'
            '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>'
            "</fonts>"
            "<fills count=\"3\">"
            '<fill><patternFill patternType="none"/></fill>'
            '<fill><patternFill patternType="gray125"/></fill>'
            '<fill><patternFill patternType="solid"><fgColor rgb="FF6D3B47"/><bgColor indexed="64"/></patternFill></fill>'
            "</fills>"
            "<borders count=\"2\">"
            "<border><left/><right/><top/><bottom/><diagonal/></border>"
            '<border><left style="thin"><color rgb="FFEAE0D7"/></left>'
            '<right style="thin"><color rgb="FFEAE0D7"/></right>'
            '<top style="thin"><color rgb="FFEAE0D7"/></top>'
            '<bottom style="thin"><color rgb="FFEAE0D7"/></bottom><diagonal/></border>'
            "</borders>"
            "<cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>"
            "<cellXfs count=\"3\">"
            '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">'
            '<alignment vertical="center"/></xf>'
            '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1">'
            '<alignment vertical="center" wrapText="1"/></xf>'
            "</cellXfs>"
            "</styleSheet>",
        )

        for i, (_, headers, rows, widths) in enumerate(sheets, start=1):
            zf.writestr(f"xl/worksheets/sheet{i}.xml", _build_sheet_xml(headers, rows, widths))

    return buf.getvalue()
