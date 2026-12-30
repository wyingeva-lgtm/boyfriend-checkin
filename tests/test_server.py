"""Automated unit & HTTP API tests for server.py and xlsx_exporter.py."""

from __future__ import annotations

import io
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parent.parent
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

from server import create_server


class CheckinServerTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.data_file = Path(self.tmpdir.name) / "state.json"
        self.server = create_server(host="127.0.0.1", port=0, data_file=self.data_file)
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self.tmpdir.cleanup()

    def test_health_and_static_index(self):
        with urllib.request.urlopen(f"{self.base_url}/api/health") as resp:
            self.assertEqual(resp.status, 200)
            body = json.loads(resp.read().decode("utf-8"))
            self.assertTrue(body["ok"])

        with urllib.request.urlopen(f"{self.base_url}/index.html") as resp:
            self.assertEqual(resp.status, 200)
            html = resp.read().decode("utf-8")
            self.assertIn("專屬積分與獎勵券", html)

    def test_state_put_get_and_invalid_json(self):
        # Initially 204 No Content
        with urllib.request.urlopen(f"{self.base_url}/api/state") as resp:
            self.assertEqual(resp.status, 204)

        sample_state = {
            "updatedAt": "2026-12-30T16:10:00Z",
            "points": 20,
            "totalEarned": 60,
            "checkins": [
                {
                    "id": "chk_1",
                    "taskName": "主動來電 / 視像陪伴",
                    "points": 25,
                    "status": "approved",
                    "note": "聊了 30 分鐘超開心",
                    "createdAt": "2026-12-30T12:00:00Z",
                    "reviewedAt": "2026-12-30T12:05:00Z",
                    "gfReply": "表現很好 💖",
                },
                {
                    "id": "chk_2",
                    "taskName": "運動打卡 / 自律",
                    "points": 20,
                    "status": "approved",
                    "note": "跑了 5 公里",
                    "createdAt": "2026-12-30T13:00:00Z",
                    "reviewedAt": "2026-12-30T13:10:00Z",
                },
                {
                    "id": "chk_3",
                    "taskName": "每日生活分享",
                    "points": 15,
                    "status": "approved",
                    "note": "午餐拉麵超好吃",
                    "createdAt": "2026-12-30T14:00:00Z",
                    "reviewedAt": "2026-12-30T14:05:00Z",
                },
            ],
            "ownedVouchers": [
                {
                    "id": "own_1",
                    "voucherName": "單次外賣代領券",
                    "cost": 40,
                    "description": "由女友負責到房門口取外賣一次",
                    "status": "used",
                    "redeemedAt": "2026-12-30T15:00:00Z",
                    "usedAt": "2026-12-30T15:30:00Z",
                }
            ],
        }

        req = urllib.request.Request(
            f"{self.base_url}/api/state",
            data=json.dumps(sample_state).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="PUT",
        )
        with urllib.request.urlopen(req) as resp:
            self.assertEqual(resp.status, 200)

        with urllib.request.urlopen(f"{self.base_url}/api/state") as resp:
            self.assertEqual(resp.status, 200)
            loaded = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(loaded["points"], 20)
            self.assertEqual(len(loaded["checkins"]), 3)

        # Invalid JSON returns 400
        bad_req = urllib.request.Request(
            f"{self.base_url}/api/state",
            data=b"{not-valid-json",
            headers={"Content-Type": "application/json"},
            method="PUT",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(bad_req)
        self.assertEqual(ctx.exception.code, 400)

        # Verify Excel .xlsx export endpoint
        with urllib.request.urlopen(f"{self.base_url}/api/export/excel") as resp:
            self.assertEqual(resp.status, 200)
            self.assertIn("spreadsheetml.sheet", resp.headers.get("Content-Type", ""))
            xlsx_bytes = resp.read()

        with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
            names = set(zf.namelist())
            self.assertIn("xl/workbook.xml", names)
            self.assertIn("xl/worksheets/sheet1.xml", names)
            self.assertIn("xl/worksheets/sheet2.xml", names)
            self.assertIn("xl/worksheets/sheet3.xml", names)
            self.assertIn("xl/worksheets/sheet4.xml", names)

            sheet1 = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
            self.assertIn("帳目相符", sheet1)
            sheet2 = zf.read("xl/worksheets/sheet2.xml").decode("utf-8")
            self.assertIn("主動來電 / 視像陪伴", sheet2)
            sheet3 = zf.read("xl/worksheets/sheet3.xml").decode("utf-8")
            self.assertIn("單次外賣代領券", sheet3)
            sheet4 = zf.read("xl/worksheets/sheet4.xml").decode("utf-8")
            self.assertIn("打卡加分", sheet4)
            self.assertIn("兌換扣分", sheet4)


if __name__ == "__main__":
    unittest.main()
