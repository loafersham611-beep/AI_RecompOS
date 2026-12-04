# 每日餐單記錄 3.0（Daily Meal Log 3.0）

「每日餐單記錄 3.0」是一款專為手機單手操作設計的個人飲食營養、運動課表、Garmin 步數與 InBody 身體組成追蹤離線優先網頁應用程式（Offline-First PWA）。

所有個人數據、歷史餐單快照與選填的雲端 Gemini API Key 皆僅儲存在手機本機（IndexedDB / LocalStorage），不依賴後端伺服器或雲端帳號，支援 iPhone（iOS Safari）與 Android（Chrome）雙平台安裝至主畫面並於飛航模式下離線使用。

---

## 1. Windows 本機開發與建置環境

### 環境需求
* **作業系統**：Windows 10 / 11（亦相容 macOS / Linux）
* **Node.js**：`22.12.0` 以上（LTS）

若尚未安裝 Node.js LTS，可於 PowerShell 執行：

```powershell
winget install --id OpenJS.NodeJS.LTS --source winget
```

> 若專案放置於 Windows 11 的 `Documents`（文件）資料夾且系統啟用「受控資料夾存取權（勒索軟體防護）」，請於 **Windows 安全性 → 病毒與威脅防護 → 勒索軟體防護 → 透過受控資料夾存取權允許應用程式** 將 `C:\Program Files\nodejs\node.exe` 加入允許清單。

### 常用指令

```powershell
# 1. 安裝相依套件
npm install

# 2. 啟動本機開發伺服器（http://localhost:5173）
npm run dev

# 3. 執行 TypeScript 嚴格型別檢查
npm run typecheck

# 4. 執行 ESLint 靜態分析與模組單向依賴邊界檢查
npm run lint

# 5. 執行全套自動化測試（領域計算、IndexedDB 與 Gemini 介面、CUJ 1–6 元件旅程）
npm test

# 6. 執行測試並產出覆蓋率報告
npm run test:coverage

# 7. 建置正式版離線 PWA 靜態產物（輸出至 dist/，自動注入嚴格 CSP）
npm run build

# 8. 於本機預覽正式版建置產物
npm run preview
```

---

## 2. 零費用靜態 HTTPS 部署方式（擇一即可）

iOS 與 Android 的 Service Worker 離線快取與主畫面安裝皆要求透過固定網址的 **HTTPS** 提供服務（本機直接開啟 `.html` 檔在 iPhone 上會被 QuickLook 封鎖 JavaScript）。

### 方案 A：GitHub Pages（內建自動部署管線，每月 \$0 美元）

專案已內建 `.github/workflows/deploy-pwa.yml`，每次推送至 `main` 分支時會自動執行型別檢查、語法檢查、全套測試與建置並發布：

1. 在 GitHub 建立儲存庫（公開儲存庫即可免費啟用 GitHub Pages；應用程式本身不含任何個人資料或金鑰）。
2. 將本專案程式碼推送至遠端 `main` 分支。
3. 進入 GitHub 儲存庫頁面 → **Settings** → 左側 **Pages**。
4. 在 **Build and deployment → Source** 下拉選單選擇 **GitHub Actions**。
5. 前往 **Actions** 分頁確認 `Build, Test, and Deploy PWA` 工作流程顯示綠色完成勾選，即可取得固定網址（格式為 `https://<帳號>.github.io/<儲存庫名稱>/`）。

### 方案 B：Cloudflare Pages（替代靜態託管，每月 \$0 美元）

1. 登入 Cloudflare Dashboard → **Workers & Pages** → **Create application** → **Pages** → 連結 GitHub 儲存庫。
2. 設定建置參數：
   * **Framework preset**：`Vite`
   * **Build command**：`npm run build`
   * **Build output directory**：`dist`
   * **Environment variables**：新增 `NODE_VERSION = 22`
3. 點選 **Save and Deploy**，完成後即取得 `https://<專案名稱>.pages.dev/` 固定網址。

---

## 3. 手機安裝至主畫面操作步驟

### iPhone（iOS Safari）— 重要必讀
1. 使用 **Safari** 開啟部署好的固定 HTTPS 網址。
2. 點擊底部工具列的 **「分享」圖示**（方框向上箭頭）。
3. 向下滑動選單，點選 **「加入主畫面（Add to Home Screen）」** → 右上角點選 **「新增」**。
4. **回到手機桌面，從剛產生的「餐單記錄」圖示開啟 App 後再開始輸入資料。**
   * 注意：iOS 系統將「Safari 一般分頁」與「主畫面獨立 App」的本機資料庫完全隔離；若先在 Safari 分頁輸入資料，加入主畫面後不會互通。請固定從桌面圖示開啟使用。

### Android（Chrome）
1. 使用 **Chrome** 開啟部署好的固定 HTTPS 網址。
2. 點選右上角 **「⋮」選單** → 點選 **「安裝應用程式（Install app）」** 或 **「加到主畫面」**。
3. 安裝完成後即可從桌面圖示以全螢幕模式啟動，飛航模式下亦可照常記帳與查閱歷史紀錄。

---

## 4. 手機端備份、還原與雙軌 AI 使用說明

### 本機資料備份與還原
由於所有飲食紀錄只保存在手機本機，建議每 1～2 週手動匯出一次備份（超過 14 天未備份且有新紀錄時，頂部會自動顯示提醒）：

1. **匯出備份**：前往 **「計畫與設定」→「手機本機備份與還原」→「匯出完整備份檔」**。手機會彈出系統分享選單，可選擇 **「儲存到檔案（iCloud Drive）」、Google 雲端硬碟，或傳送至個人 LINE 聊天室** 保存 `meal-log-backup-YYYY-MM-DD.json`（備份檔自動排除 API Key，不會外洩金鑰）。
2. **匯入還原**：換機或重置瀏覽器後，前往同一區塊點選 **「匯入備份檔 (.json)」** 選取先前保存的檔案；系統會先在記憶體檢查結構完整性並顯示天數與食材數摘要，確認後以單一交易完整還原。

### AI 飲食教練分析（免金鑰 / 雲端 API 雙軌）
* **方式 1（免申請金鑰）**：於 **「報告與 AI」** 分頁選擇 `1 天 / 3 天 / 7 天趨勢`，點選 **「方式 1：一鍵複製精簡報告」**，直接開啟手機上的 **Gemini App** 貼入既有訓練飲食對話串。
* **方式 2（App 內一鍵分析與 AI 食材營養估算）**：前往 Google AI Studio（`https://aistudio.google.com/`）免費建立 API Key，貼入 **「計畫與設定」→「雲端 Gemini AI 設定」** 並儲存，即可在 App 內直接產生分析（支援 `Pro 優先 / Flash 優先` 與 `429` 額度滿自動降級）及在新增食材時使用 `Flash` 模型自動估算營養素。
