# 專屬積分與獎勵券 · 男朋友打卡 App 💌

平日遠距維持 × 週末 Staycation 互動指南 — 手機優先 PWA 網頁版 App，支援 **GitHub Pages 免費一鍵託管**，開箱即用、零建置依賴。

## ✨ 主要功能
- **可愛互動與推動力系統**：動態小熊吉祥物與鼓勵氣泡、週一～週五愛心打卡印章、連續打卡 Streak 🔥、今日完成度與心願獎勵券流光進度條、5 階段男友等級稱號、愛心彩帶與數字跳升動畫。
- **男友／女友雙角色模式**：
  - **男友端**：完成 5 項平日遠距任務（支援上傳自動壓縮打卡照片、小筆記與週末景點連結）、追蹤積分並兌換 6 張 Staycation 獎勵券。
  - **女友端**：待審核收件匣（核准加分／退回並留甜言蜜語）、實體感「已核銷 USED」蓋章動畫、自訂任務與獎勵券清單、選用 4 位數 PIN 碼鎖。
- **Excel / 試算表查核功能**：
  - 內建「試算表查核視圖」與自動對帳檢查（`核准總加分 − 兌換總扣分 = 目前結餘`）。
  - **純前端一鍵下載多工作表 `.xlsx` Excel 報表**（含「對帳總覽」「打卡審核明細」「獎勵券明細」「積分流水帳」4 張工作表，繁體中文零亂碼），亦支援 UTF-8 BOM `.csv` 下載與一鍵複製直接貼入 Google Sheets / Excel。
- **PWA 與離線儲存**：資料存於瀏覽器 IndexedDB，支援手機「加入主畫面」與完整 JSON 備份匯出／還原。

## 🚀 部署到 GitHub Pages（3 步驟上線）

1. 在 GitHub 建立一個新的 Repository（例如 `boyfriend-checkin-app`）。
2. 在本機專案目錄連結遠端並推送：
   ```bash
   git remote add origin https://github.com/<你的帳號>/boyfriend-checkin-app.git
   git push -u origin main
   ```
3. 前往 GitHub Repo 的 **Settings → Pages → Build and deployment → Source**，選擇 **GitHub Actions**。
4. 等待約 30 秒，即可從 `https://<你的帳號>.github.io/boyfriend-checkin-app/` 用手機開啟並加入主畫面！

## 💻 本機預覽（選用）
```bash
python3 server.py 8789
```
開啟 `http://localhost:8789` 即可預覽。
