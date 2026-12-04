# 每日餐單記錄 3.0 — 全階段金魚審查彙整總報告（Consolidated Review Report）

* **審查目標文件**：[daily-meal-log-3.md](file:///C:/Users/shamc/Documents/Gemini/EGM_Projects/AI_RecompOS/docs/designs/daily-meal-log-3.md)（共 520 行；`FeatureRange: 1..344`，`DetailedRange: 345..520`）
* **執行流程**：不中斷完整審查（Stages 5 → 6 → 7 → 8 → 9）
* **審查日期**：2026-12-03

---

## 1. 各階段審查員執行狀態與分項報告連結

| 階段 | 審查關卡 | 參與無狀態金魚角色 | 狀態 | 分項報告檔案 |
| :---: | :--- | :--- | :---: | :--- |
| **Stage 5** | 初始全域架構審查（Initial Zoom Out） | `egm-zoom-out` | `completed` | [zoom_out_report.md](file:///C:/Users/shamc/.gemini/antigravity/brain/4aa4a94b-f5b6-4c9b-9b37-0839b2391499/zoom_out_report.md) |
| **Stage 6** | 獨立理解與自包含測試（Comprehension） | `egm-comprehension` | `completed` | [comprehension_report.md](file:///C:/Users/shamc/.gemini/antigravity/brain/4aa4a94b-f5b6-4c9b-9b37-0839b2391499/comprehension_report.md) |
| **Stage 7** | 規格批判審查（Critic Review） | `egm-design`, `egm-structural`, `egm-style` | `completed` | [critic_report.md](file:///C:/Users/shamc/.gemini/antigravity/brain/4aa4a94b-f5b6-4c9b-9b37-0839b2391499/critic_report.md) |
| **Stage 8** | 中繼全域防膨脹審查（Intermediate Zoom Out） | `egm-zoom-out` | `completed` | [intermediate_zoom_out_report.md](file:///C:/Users/shamc/.gemini/antigravity/brain/4aa4a94b-f5b6-4c9b-9b37-0839b2391499/intermediate_zoom_out_report.md) |
| **Stage 9** | 實作就緒度審查（Implementation Readiness） | `egm-implementation-readiness`, `egm-codebase-details`, `egm-style` | `completed` | [implementation_readiness_report.md](file:///C:/Users/shamc/.gemini/antigravity/brain/4aa4a94b-f5b6-4c9b-9b37-0839b2391499/implementation_readiness_report.md) |

**跨階段驗證通過亮點**：
- 架構方向、雙平台獨立 PWA 定位與非目標邊界一致通過 Stage 5 / Stage 8 前提檢核。
- 章節結構、標題階層、Mermaid 圖表語法與全部工作區相對連結通過 `egm-structural` 檢查。
- 78 筆預設食材重分類筆數（`11+11+23+6+6+11+10=78`）、名稱對應與 CUJ 1–3 核心營養/酒類/步數回補算式經 `egm-design` 與 `egm-codebase-details` 逐筆核對正確。

**去重後待處理項目統計**：共 **16 項**（**🔴 Blocker 5 項**、**🟡 Major 6 項**、**🟢 Nit 5 項**）。

---

## 2. 去重後優先級修正任務清單（Consolidated Action Items）

### 🔴 Blocker（阻斷實作項目 — 共 5 項）

#### CA-01：補齊 Phase 1 可編譯入口殼層與 `tsconfig.json` 虛擬模組型別宣告
* **影響行號**：L135、L347–354、L370–374、L385–389、L445–454、L475–479、L512
* **問題摘要**：(1) Phase 1 與 Phase 2 未納入 `index.html`、`src/main.tsx` 與基礎 `App.tsx`，導致階段結束執行 `npm run build` 時因找不到入口而失敗；(2) 白名單不含 `vite-env.d.ts` 且 `tsconfig.json` 未設定 `types` 與 `resolveJsonModule`，導致 `tsc --noEmit` 無法解析 `virtual:pwa-register`、JSON 匯入與 `jest-dom` 斷言；(3) L135 寫「CSS Modules」與單一 `global.css` 矛盾。
* **具體修正行動**：將 `index.html`、圖示檔、`src/main.tsx`、`src/ui/styles/global.css` 與最小殼層 `src/ui/App.tsx` 移入 Phase 1 建立（Phase 3 再擴充完整 4 分頁）；於 `tsconfig.json` 補上 `"resolveJsonModule": true`、`"types": ["vite/client", "vite-plugin-pwa/react", "@testing-library/jest-dom"]` 與 `"include": ["src", "tests", "vite.config.ts"]`；將 L135 修正為「本地打包單一全域樣式表（`src/ui/styles/global.css`）」。

#### CA-02：改於正式建置期注入 CSP，消除 `npm run dev` 白畫面崩潰
* **影響行號**：L321、L375–379、L385–389
* **問題摘要**：在靜態 `index.html` 直接寫入 `script-src 'self'` 會攔截 `npm run dev` 時 `@vitejs/plugin-react` 自動注入的 React Fast Refresh 行內腳本，造成本地開發環境啟動即白畫面報錯。
* **具體修正行動**：移除 `index.html` 內的靜態 CSP `<meta>`，改於 `vite.config.ts` 以 `apply: 'build'` 的 `transformIndexHtml` 行內鉤子於 `npm run build` 時注入嚴格 CSP `<meta>`，並設定 `VitePWA({ injectRegister: false })` 由程式碼匯入註冊。

#### CA-03：修正 AI 食材估算 `kcalOverride` 空值驗證矛盾與 `gemini-2.5-flash` 思考截斷
* **影響行號**：L191、L232、L264–266、L324、L408、L440–444
* **問題摘要**：(1) L266 要求 `{ p, f, c, na, kcalOverride }`「皆為合法非負數值」，與一般無酒精食材 `kcalOverride: null` 衝突（填 `null` 會驗證失敗，填 `0` 會算成 `0 kcal`）；(2) `gemini-2.5-flash` 的內部思考與輸出共用 `maxOutputTokens: 256`，會在思考階段耗盡上限導致 JSON 截斷損毀；(3) 未明確指定 `POST` 完整路徑、`?pageSize=100`、`rankModels` 主次排序鍵及換金鑰清快取行為。
* **具體修正行動**：
  1. 明訂 `p, f, c, na` 驗證為 `>= 0` 的有限數，`kcalOverride` 為 `null`（回傳 `0 / null / undefined` 一律轉為 `null`）或 `> 0` 有限數（僅限含酒精或非三大營養素熱量差額項目）。
  2. 將食材估算 `maxOutputTokens` 調升為 `1024`，解析回應時略過 `thought: true` 區塊，且不對 `1.5/2.0` 模型傳送 `thinkingConfig`。
  3. 明訂探索路徑 `GET /v1beta/models?pageSize=100`（正向匹配 `^models/gemini-\d+(\.\d+)?-(pro|flash)` 並排除 `tts|image|vision|audio|live|thinking`）與生成路徑 `POST /v1beta/${model.name}:generateContent`；`rankModels` 以使用者模式等級（`pro_first`：`pro > flash`；`flash_first`：`flash > pro`）為第一排序鍵、世代版本號為第二排序鍵；快取為空或逾 24 小時自動先探索，修改 API Key 時立即清空快取。

#### CA-04：於規格書補齊預設活動/週課表/手動基準初始值，並直接靜態 `import` 既有 `seed_foods_78.json`
* **影響行號**：L184–192、L240–253、L410–414
* **問題摘要**：規格書未內嵌 4 項預設活動數值、週一至週日 `1..7` 預設課表、`manualBaseP/F/C` 初始值與種子 `weightBasis: null`（違反零決策原則）；同時要求手動重抄 78 筆食材至 `seedData.ts`，造成雙重資料來源。
* **具體修正行動**：
  1. 於 `Technical Plan §3` 內嵌完整預設表：4 項預設活動（`weight: 🏋️ 重訓日 +30C / 2000Na / sortOrder 0`、`cardio: 🏃 有氧日 -40C / 1600Na / sortOrder 1`、`rest: 🛌 休息日 -50C / 1500Na / sortOrder 2`、`soccer: ⚽ 踢球日 +60C / 2300Na / sortOrder 3`）、週一至週日預設課表（週一/二/四/五 `weight`、週三 `cardio`、週六 `soccer`、週日 `rest`）、`manualBaseP: 154, manualBaseF: 46, manualBaseC: 168`、首次初始化 `lastBackupAt = now` 與種子 `weightBasis: null, isSeed: true`。
  2. `src/domain/seedData.ts` 改為靜態 `import` `../../egm_handoff/seed_foods_78.json`（Vite 打包期直接內嵌進 bundle，執行期零網路請求），僅以映射表套用 7 大分類與 4 項酒類 `kcalOverride`。

#### CA-05：目標檔案清單補列 `package-lock.json`、補齊 `@eslint/js` 與 Vite 6 相容版本及 GitHub Pages 部署契約
* **影響行號**：L358、L365–369、L380–384、L500–504
* **問題摘要**：檔案白名單漏列 `package-lock.json` 會導致 CI `npm ci` 失敗；`package.json` 漏列 ESLint v9 所需的 `@eslint/js@^9.0.0`，且 `@vitejs/plugin-react@^4.3.0` 與 `vite-plugin-pwa@^0.21.0` 舊子版號未支援 Vite 6 `peerDependencies`；CI 工作流未指定分支、Node 22 與 Pages 部署 Action。
* **具體修正行動**：將 `package-lock.json (Create)` 加入目標檔案清單（共 31 個檔案，並註明忽略 `node_modules/**`、`coverage/**`、`.vite/**`、`dist/**`）；於 `package.json` 新增 `@eslint/js@^9.0.0` 並更新下限為 `@vitejs/plugin-react@^4.3.4`、`vite-plugin-pwa@^0.21.1`；於 `.github/workflows/deploy-pwa.yml` 明訂 `main` 分支、Node.js `22`、`permissions: { contents: read, pages: write, id-token: write }` 與 `actions/configure-pages@v5` + `actions/upload-pages-artifact@v3` + `actions/deploy-pages@v4`。

---

### 🟡 Major（重要設計與實作缺口 — 共 6 項）

#### CA-06：統一報告結束日為 `selectedDate`、將 AI 分析移出 `daily_logs` 並加上 `M = 0` 除零保護
* **影響行號**：L164、L194–196、L235–238、L259–262、L425–429、L465–469
* **具體修正行動**（採 Stage 8 最小化防膨脹方案）：從 `daily_logs` 移除 `aiAnalysisText` 與 `aiAnalysisModel`（改存於 `App` 記憶體與 `localStorage` 單一最近結果快取，不新增第 8 張 IndexedDB 表，徹底消除未記帳日落盤衝突）；Tab 3 報告結束日共用頂層 `selectedDate`（附「昨日 / 今日」快速切換鈕）；明訂 `M = 0` 時輸出 `區間內尚無餐點紀錄` 不除以零，多日平均達成率採 `Math.round((sumIntake / sumTarget) * 100)`（目標為 `0` 時顯示 `—`）。

#### CA-07：釐清四層職責邊界、將診斷紀錄改存 `localStorage`、明確單層 Props 狀態流與 `db.ts` 匯出介面
* **影響行號**：L139–156、L169–200、L435–444、L450–478
* **具體修正行動**：將 `diag_logs` 改為記憶體環狀陣列搭配 `try/catch` `localStorage` 同步寫入（避免 IndexedDB 異常時無法記錄錯誤），第 7 張表簡化為 `ai_config`；將 `navigator.share` / `<a download>` 移回 `src/ui/`、`geminiClient` 透過參數接收 `AiConfig`、目標重算純函式留在 `src/domain/`；由 `App.tsx` 統一持有業務狀態並以 1 層 Props 傳遞給 4 個分頁，且在 File 16 明確列出 `db.ts` 匯出讀寫函式名稱。

#### CA-08：加入 `Number.EPSILON` 小數捨入修正以對齊 CUJ 2，並校準過度絕對化的零誤差措辭
* **影響行號**：L18、L43、L84、L225、L233、L418、L498
* **具體修正行動**：因 IEEE-754 中 `2.9 * 1.5 = 4.3499999999999996` 直接 `.toFixed(1)` 會得到 `"4.3"` 而非 CUJ 2 的 `"4.4"`，明訂小數第 1 位顯示使用 `(Math.round((val + Number.EPSILON) * 10) / 10).toFixed(1)`、整數使用 `Math.round(val + Number.EPSILON)`；並將「消除所有計算誤差 / 完全吻合」校準為「避免單列捨入累積誤差與酒類熱量漏計，總計對齊未捨入浮點加總」。

#### CA-09：將 PWA 安裝圖示改為標準 `192/512` PNG 點陣圖並補齊子路徑 Manifest 設定
* **影響行號**：L375–379、L390–404
* **具體修正行動**：將 `public/icons/icon-192.svg` 與 `public/icons/icon-512.svg` 改為 `public/icons/icon-192.png` 與 `public/icons/icon-512.png` 以確保 Android Chrome WebAPK 正常安裝，並在 `vite.config.ts` Manifest 明確設定 `start_url: './'`、`scope: './'` 與相對圖示路徑 `icons/icon-192.png`。

#### CA-10：對齊三層目標優先序文字、定義 `sourceLabel` 格式、單日鎖定預填與批次/未來日邊界
* **影響行號**：L50、L92–95、L162–165、L208–224、L238、L418、L458、L473
* **具體修正行動**：統一「全域手動基準克數」用語並條列三層優先序；明訂 `sourceLabel` 組裝格式（`手動基準` 或方向名稱 + 活動名稱與含正負號之 `ΔC` + 當 `stepEatBackC > 0` 時附加 `+ 超額步數(+XC)`）；開啟單日鎖定時預設帶入當日已解析目標；移除 L238 未實作的「套用目前最新個人設定重算此日」附註；修改個人設定時同步更新未鎖定的 `date >= localToday`（凍結 `date < localToday`）；批次操作作用於 `selectedDate` 且複製/載入範本重新產生 `entryId`。

#### CA-11：補齊 `uiJourneys.test.tsx` 的 CUJ 6 測試、量化覆蓋率維度與定義分享取消/備份驗證邊界
* **影響行號**：L127、L163、L272–273、L328、L354、L430–438、L498、L515–516
* **具體修正行動**：於 File 28 補上 `(6)` 驗證 CUJ 6 互動；將 L515 覆蓋率明確訂為 `src/domain/**` 分支覆蓋率 `>= 90%`、`src/{domain,storage,ai}/**` 合併行覆蓋率 `>= 85%`；明訂 `navigator.share` 遇 `AbortError` 時靜默中止（不退回下載、不更新 `lastBackupAt`）；`backupValidator` 僅接受 `schemaVersion === 1`（移除空泛遷移器）並驗證 `'rest'` 活動與 `1..7` 課表參照；「還原預設 78 項食材」採帶二次確認之單一 `upsert`（保留 `isSeed: false`）；將「卡死」改為「避免 iOS 獨立視窗跳轉至純文字預覽畫面而無法返回」。

---

### 🟢 Nit（文字精確度、防誤判與排版微調 — 共 5 項）

* **CA-12（`Alternatives Considered` 歸因格式，L283/289/295/301/313）**：為 `Rejected by author (Loafer):` 加上 `[concepts_brief.md](../../concepts_brief.md)` 連結或直接以技術與成本取捨陳述，符合 `feature-spec-standard.md`。
* **CA-13（剪貼簿時間剔除與離線禁清快取，L258/327/423/473）**：`parseStepCountFromClipboard` 先剔除日期與 `HH:MM(:SS)` 時間字串再消去千分位逗號（防 `"8,432 步 21:35"` 誤抓 `35`）；「清除快取並重新載入」於 `!navigator.onLine` 時停用並提示需連網執行。
* **CA-14（文字風格與術語校準，全文）**：將「永久 HTTPS」改為「固定網址靜態 HTTPS」、「圖文操作流程」改為「分步操作說明」，移除內部流程詞（Stage 1、金魚審查、逃生門、踩坑）與誇大修飾詞（暴增、竄改、徹底、杜絕），統一使用「中文降級提示」。
* **CA-15（Markdown 排版一致性，L40/129/164/203/225/235/275）**：補齊標題與清單前後空行，移除 L129 與 L275 多餘水平分隔線，移除 L164 表格內全形空白 `U+3000`。
* **CA-16（CUJ 6 `weightBasis` 單選寫法，L123）**：將「選擇狀態『熟重 / 包裝標示』」修正為單選「選擇狀態『包裝標示』」。

---

## 3. 跨階段原始發現追溯矩陣（Traceability Matrix）

| 彙整項目 ID | 嚴重度 | Stage 5 (`zoom_out`) | Stage 6 (`comprehension`) | Stage 7 (`design` / `structural` / `style`) | Stage 8 (`interm_zoom_out`) | Stage 9 (`readiness` / `codebase` / `style`) |
| :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| **CA-01** | 🔴 Blocker | `Z-4` | — | — | `IZ-4` | `IR-1`, `CD-3`, `CD-9` |
| **CA-02** | 🔴 Blocker | `Z-4` | — | `D-2` | `IZ-4` | `IR-5`, `CD-2` |
| **CA-03** | 🔴 Blocker | `Z-6` | `C-3` | `D-1` | `IZ-7` | `IR-4`, `CD-1` |
| **CA-04** | 🔴 Blocker | `Z-1` | `C-1` | `D-6` | `IZ-2` | `IR-3`, `CD-4` |
| **CA-05** | 🔴 Blocker | — | — | — | — | `IR-2`, `CD-7`, `IS-2` |
| **CA-06** | 🟡 Major | — | `C-4` | `D-3` | `IZ-1` | `IR-6`, `CD-8` |
| **CA-07** | 🟡 Major | `Z-2`, `Z-3` | — | — | `IZ-3` | `IR-4`, `IS-6` |
| **CA-08** | 🟡 Major | — | — | `D-6`, `S-1` | — | `CD-5` |
| **CA-09** | 🟡 Major | `Z-6` | — | — | `IZ-8` | `CD-6` |
| **CA-10** | 🟡 Major | — | `C-2`, `C-6` | `D-5.4`, `D-6` | `IZ-8` | `IR-6`, `CD-8` |
| **CA-11** | 🟡 Major | `Z-5` | `C-5` | `D-5.1`–`D-5.3`, `S-2` | `IZ-5`, `IZ-6` | `IS-1`, `IS-3`, `IR-6` |
| **CA-12** | 🟢 Nit | — | — | `D-4` | — | — |
| **CA-13** | 🟢 Nit | — | — | — | — | `IR-7`, `CD-10` |
| **CA-14** | 🟢 Nit | `Z-6` | — | `S-3`–`S-6` | `IZ-8` | `IS-4`, `IS-5`, `IS-7` |
| **CA-15** | 🟢 Nit | — | — | `ST-1`–`ST-3` | — | — |
| **CA-16** | 🟢 Nit | — | `C-6` | — | — | — |
