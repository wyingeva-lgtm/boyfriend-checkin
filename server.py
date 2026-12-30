#!/usr/bin/env python3
"""Lightweight Python 3 server for the Boyfriend Check-in PWA + JSON sync + Excel export."""

from __future__ import annotations

import json
import os
import socket
import sys
from datetime import datetime
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlparse

from xlsx_exporter import build_audit_xlsx

APP_DIR = Path(__file__).resolve().parent
DEFAULT_DATA_FILE = APP_DIR / "data" / "state.json"


class CheckinHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, data_file: Path = DEFAULT_DATA_FILE, **kwargs):
        self.data_file = data_file
        super().__init__(*args, directory=str(APP_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send_json(self, payload: dict, status: int = HTTPStatus.OK):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_state(self) -> dict | None:
        if not self.data_file.exists():
            return None
        with self.data_file.open("r", encoding="utf-8") as f:
            return json.load(f)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/health":
            self._send_json({"ok": True, "service": "boyfriend-checkin-app"})
            return

        if path == "/api/state":
            state = self._read_state()
            if state is None:
                self.send_response(HTTPStatus.NO_CONTENT)
                self.end_headers()
                return
            self._send_json(state)
            return

        if path == "/api/export/excel":
            state = self._read_state() or {
                "points": 0,
                "totalEarned": 0,
                "checkins": [],
                "ownedVouchers": [],
            }
            xlsx_bytes = build_audit_xlsx(state)
            stamp = datetime.now().strftime("%Y-%m-%d")
            filename_utf8 = quote(f"男朋友打卡查核報表_{stamp}.xlsx")
            self.send_response(HTTPStatus.OK)
            self.send_header(
                "Content-Type",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
            self.send_header(
                "Content-Disposition",
                f'attachment; filename="audit_report_{stamp}.xlsx"; filename*=UTF-8\'\'{filename_utf8}',
            )
            self.send_header("Content-Length", str(len(xlsx_bytes)))
            self.end_headers()
            self.wfile.write(xlsx_bytes)
            return

        super().do_GET()

    def do_PUT(self):
        path = urlparse(self.path).path
        if path != "/api/state":
            self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return

        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 25 * 1024 * 1024:
            self._send_json({"error": "Invalid payload size"}, HTTPStatus.BAD_REQUEST)
            return

        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
            if not isinstance(parsed, dict):
                raise ValueError("State must be a JSON object")
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError) as exc:
            self._send_json({"error": f"Invalid JSON: {exc}"}, HTTPStatus.BAD_REQUEST)
            return

        self.data_file.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = self.data_file.with_suffix(".json.tmp")
        with tmp_path.open("w", encoding="utf-8") as f:
            json.dump(parsed, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, self.data_file)

        self._send_json({"ok": True, "updatedAt": parsed.get("updatedAt")})

    def log_message(self, format, *args):
        # Keep console output concise unless verbose
        if os.environ.get("VERBOSE_LOGS") == "1":
            super().log_message(format, *args)


def create_server(host: str = "0.0.0.0", port: int = 8765, data_file: Path = DEFAULT_DATA_FILE):
    handler = partial(CheckinHandler, data_file=data_file)
    return ThreadingHTTPServer((host, port), handler)


def _detect_lan_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def main():
    port = int(os.environ.get("PORT", sys.argv[1] if len(sys.argv) > 1 else 8765))
    server = create_server(port=port)
    lan_ip = _detect_lan_ip()
    print(f"💖 男朋友打卡 App 已啟動！")
    print(f"   本機開啟：http://localhost:{port}")
    print(f"   手機同 Wi-Fi 開啟：http://{lan_ip}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止伺服器。")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
