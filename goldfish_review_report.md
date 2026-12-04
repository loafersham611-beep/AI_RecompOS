Status: resolved（2026-12-03，作者回覆 auto accept；16 項 PROPOSE FIX 已全部套用）

# Goldfish Annotated Review Report

**Target:** `docs/designs/daily-meal-log-3.md` (`1..520`)

## Prioritized Findings & AI Suggestions

### CA-01: Phase 1 & Phase 2 可建置性缺口與 `tsconfig.json` 虛擬模組型別遺漏 [`egm-implementation-readiness` / `egm-codebase-details`] - Severity: Blocker
*   **Affected Scope:** [Lines 135, 347-354, 370-374](docs/designs/daily-meal-log-3.md#L347-L374) (`Technical Plan §1`, `Phasing & Checkpoints`, `3. tsconfig.json`)
*   **Discrepancy Description:** Phase 1 與 Phase 2 未納入 `index.html`、`src/main.tsx` 與基礎 `App.tsx`，導致階段結束執行 `npm run build` 失敗；且嚴格檔案白名單不含 `vite-env.d.ts` 而 `tsconfig.json` 未設定 `types` 與 `resolveJsonModule`，導致 `tsc --noEmit` 無法解析 `virtual:pwa-register`、JSON 匯入與 `jest-dom`；另 L135 寫「CSS Modules」與單一 `global.css` 不一致。
*   **Rationale:** 違反實作就緒度標準（每階段結束皆須可通過型別檢查與建置）與零決策原則。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 審查發現屬實。將入口 HTML、圖示、`main.tsx`、`global.css` 與基礎殼層 `App.tsx` 納入 Phase 1 可確保每階段皆能執行 `npm run build`，並在 `tsconfig.json` 補齊環境型別與 `resolveJsonModule`。
*   ***Proposed Edit:***
    *   Location: Lines 135, 351–353, 373
    *   Change: L135 改為 `本地打包單一全域樣式表（src/ui/styles/global.css）`；Phase 1 納入入口殼層檔案（`index.html`、圖示、`src/main.tsx`、`src/ui/styles/global.css` 與基礎 `src/ui/App.tsx`，於 Phase 3 擴充完整 4 分頁）；`tsconfig.json` 補上 `"resolveJsonModule": true`、`"types": ["vite/client", "vite-plugin-pwa/react", "@testing-library/jest-dom"]` 與 `"include": ["src", "tests", "vite.config.ts"]`。

### CA-02: 靜態 `index.html` 寫死 `script-src 'self'` 阻斷 `npm run dev` 熱更新 [`egm-design` / `egm-codebase-details` / `egm-implementation-readiness`] - Severity: Blocker
*   **Affected Scope:** [Lines 321, 375-389](docs/designs/daily-meal-log-3.md#L375-L389) (`Non-Functional Requirements`, `4. vite.config.ts`, `6. index.html`)
*   **Discrepancy Description:** 在靜態 `index.html` 寫入 `script-src 'self'` 會攔截 `npm run dev` 時 `@vitejs/plugin-react` 注入的行內 Fast Refresh 腳本，導致本地開發模式白畫面崩潰。
*   **Rationale:** 正式環境安全標頭不應破壞本地開發伺服器。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 審查發現屬實。依 Stage 8 最小化建議，改在 `vite.config.ts` 以 `apply: 'build'` 的 `transformIndexHtml` 行內鉤子於正式建置時注入 CSP `<meta>`，並設定 `VitePWA({ injectRegister: false })`。
*   ***Proposed Edit:***
    *   Location: Lines 321, 378, 388
    *   Change: 從靜態 `index.html` 移除硬編碼 CSP，改明訂由 `vite.config.ts` 內建 `transformIndexHtml`（`apply: 'build'`）於 `npm run build` 注入正式版 CSP `<meta>`，且 `VitePWA` 設定 `injectRegister: false` 搭配 `virtual:pwa-register/react`。

### CA-03: Gemini 食材估算 `kcalOverride` 空值驗證矛盾、`gemini-2.5-flash` 思考截斷與 API 路徑細節 [`egm-codebase-details` / `egm-design` / `egm-comprehension`] - Severity: Blocker
*   **Affected Scope:** [Lines 264-266, 324, 440-444](docs/designs/daily-meal-log-3.md#L264-L266) (`Technical Plan §6.3`, `Non-Functional Requirements`, `17. src/ai/geminiClient.ts`)
*   **Discrepancy Description:** L266 要求 `{ p, f, c, na, kcalOverride }` 皆為非負數，與一般食材 `kcalOverride: null` 衝突；`maxOutputTokens: 256` 會被 `gemini-2.5-flash` 內部思考耗盡導致 JSON 截斷；未明訂 `?pageSize=100`、`POST` 完整端點、`rankModels` 主次排序鍵、快取未命中自動探索與換金鑰清快取。
*   **Rationale:** 會直接導致一般食材 AI 估算驗證失敗或 `JSON.parse` 崩潰。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 審查發現屬實。放寬 `kcalOverride` 允許 `null`（`0 / null / undefined` 正規化為 `null`）、將 `maxOutputTokens` 調升至 `1024`（略過 `thought: true` 區塊）並鎖定完整端點與排序規則，可消除所有執行期錯誤。
*   ***Proposed Edit:***
    *   Location: Lines 264–266, 324, 443
    *   Change: 明訂 `GET .../v1beta/models?pageSize=100` 正向匹配 `^models/gemini-\d+(\.\d+)?-(pro|flash)`（排除 `tts|image|vision|audio|live|thinking`）、生成路徑 `POST .../v1beta/${model.name}:generateContent`；`rankModels` 先依模式等級（`pro_first`: `pro > flash`；`flash_first`: `flash > pro`）再依世代版本與穩定版排序；快取未命中或逾 24h 自動探索、改金鑰即清快取；食材估算 `maxOutputTokens: 1024`、`p/f/c/na >= 0`、`kcalOverride` 為 `null` 或 `> 0`（`0` 轉 `null`）。

### CA-04: 補齊 `seedData.ts` 預設活動、週一至週日預設課表與手動基準初始值，並直接靜態 `import` 既有 JSON [`egm-comprehension` / `egm-zoom-out` / `egm-implementation-readiness` / `egm-codebase-details`] - Severity: Blocker
*   **Affected Scope:** [Lines 184-192, 242, 410-414](docs/designs/daily-meal-log-3.md#L184-L192) (`Technical Plan §3, §5`, `11. src/domain/seedData.ts`)
*   **Discrepancy Description:** 規格書未內嵌 4 項預設活動完整欄位、週一至週日 `1..7` 預設課表、`manualBaseP/F/C` 初始值與種子 `weightBasis: null`；且手動重抄 78 筆食材造成雙重資料來源。
*   **Rationale:** 違反零決策原則與既有資產重用原則。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 作者已確認預設課表排法。於 `§3` 內嵌完整預設常數表，並讓 `seedData.ts` 建置期直接 `import` `../../egm_handoff/seed_foods_78.json` 套用分類與 `kcalOverride` 映射（執行期同樣零網路請求）。
*   ***Proposed Edit:***
    *   Location: Lines 185–191, 242, 413
    *   Change: 內嵌 4 項預設活動（`weight: 🏋️ 重訓日 +30 / 2000 / sortOrder 0`、`cardio: 🏃 有氧日 -40 / 1600 / sortOrder 1`、`rest: 🛌 休息日 -50 / 1500 / sortOrder 2`、`soccer: ⚽ 踢球日 +60 / 2300 / sortOrder 3`）、週一至週日預設課表（週一/二/四/五 `weight`、週三 `cardio`、週六 `soccer`、週日 `rest`）、`manualBaseP/F/C` 預設 `154 / 46 / 168`、首次啟動 `lastBackupAt` 設為初始化當下時間戳、種子 `weightBasis: null, isSeed: true`，並改為靜態 `import` `seed_foods_78.json` 映射轉換。

### CA-05: 目標檔案清單補列 `package-lock.json`、補齊 `@eslint/js` 與 Vite 6 相容版本及 CI 部署契約 [`egm-implementation-readiness` / `egm-codebase-details` / `egm-style`] - Severity: Blocker
*   **Affected Scope:** [Lines 358, 365-369, 380-384, 500-504](docs/designs/daily-meal-log-3.md#L358-L384) (`Target Files`, `2. package.json`, `5. eslint.config.js`, `29. .github/workflows/deploy-pwa.yml`)
*   **Discrepancy Description:** 白名單漏列 `package-lock.json` 導致 CI `npm ci` 失敗；`package.json` 漏列 `@eslint/js@^9.0.0` 且 `@vitejs/plugin-react` / `vite-plugin-pwa` 下限需調升以支援 Vite 6；CI 漏定 `main` 分支、Node `22` 與 Pages Action 權限。
*   **Rationale:** 確保本機安裝、ESLint v9 與 GitHub Actions 部署一次通過。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 審查發現屬實。補列 `package-lock.json`（共 31 個目標檔案）、補齊相依版本與 GitHub Pages 官方 Action 設定。
*   ***Proposed Edit:***
    *   Location: Lines 358, 368, 500–504
    *   Change: 新增目標檔案 `package-lock.json (Create)`（總計 31 個檔案，並註明 `node_modules/**`、`coverage/**`、`.vite/**`、`dist/**` 為工具產生之忽略目錄）；`package.json` 補上 `@eslint/js@^9.0.0` 並調升為 `@vitejs/plugin-react@^4.3.4`、`vite-plugin-pwa@^0.21.1`；工作流明訂觸發 `main` 分支、Node.js `22`、`permissions: { contents: read, pages: write, id-token: write }` 與 `actions/configure-pages@v5`、`actions/upload-pages-artifact@v3`、`actions/deploy-pages@v4`。

### CA-06: 報告結束日共用 `selectedDate`、移出 `daily_logs` 內 AI 欄位並補上 `M = 0` 除零保護 [`egm-comprehension` / `egm-design` / `egm-zoom-out`] - Severity: Major
*   **Affected Scope:** [Lines 164, 195, 236-238, 259-262, 428, 468](docs/designs/daily-meal-log-3.md#L164-L262) (`Tab 3`, `daily_logs`, `reportBuilder.ts`, `ReportAndAiTab.tsx`)
*   **Discrepancy Description:** Tab 3 未定義報告結束日；將 `aiAnalysisText` 存入 `daily_logs` 與未記帳日延遲落盤衝突且無法區分 `1/3/7` 天；`M = 0` 時未定義除零保護與多日達成率算式。
*   **Rationale:** 依 Stage 8 防膨脹原則，以最小狀態消除延遲落盤衝突與除以零錯誤。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 採納 Stage 8 `IZ-1` 最小化解法：從 `daily_logs` 移除 `aiAnalysisText/Model`（改存於記憶體與 `localStorage` 最近一筆快取），Tab 3 結束日共用 `selectedDate`（附昨日/今日切換鈕），並明訂 `M = 0` 輸出與達成率公式。
*   ***Proposed Edit:***
    *   Location: Lines 164, 195, 260–262, 428, 468
    *   Change: 移除 `daily_logs` 內 `aiAnalysisText` 與 `aiAnalysisModel`；Tab 3 結束日綁定頂層 `selectedDate`（提供「昨日 / 今日」快速切換）；`M = 0` 時顯示 `區間內尚無餐點紀錄`，多日平均達成率為 `Math.round((sumIntake / sumTarget) * 100)`（分母為 `0` 時顯示 `—`）。

### CA-07: 釐清四層職責邊界、將診斷紀錄改存 `localStorage`、明確單層 Props 狀態流與 `db.ts` 函式介面 [`egm-zoom-out` / `egm-implementation-readiness` / `egm-style`] - Severity: Major
*   **Affected Scope:** [Lines 139-156, 169-200, 435-478](docs/designs/daily-meal-log-3.md#L139-L200) (`Technical Plan §1, §3`, `db.ts`, `geminiClient.ts`, `App.tsx`, `main.tsx`)
*   **Discrepancy Description:** `db.ts` 混入 `navigator.share` DOM 操作與目標重算邏輯，且將 `diag_logs` 寫入 IndexedDB 會在 DB 故障時一併失效；跨 4 分頁狀態同步契約與 `db.ts` 具體匯出函式名稱未明列。
*   **Rationale:** 維持乾淨單向模組依賴與故障時診斷可用性。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 採納 Stage 8 `IZ-3`：將 `diag_logs` 獨立為記憶體環狀陣列 + `try/catch` `localStorage`，第 7 張表專存 `ai_config`；DOM 分享移回 `src/ui/`、上層傳入 `AiConfig` 給 `geminiClient`、`App.tsx` 以單層 Props 管理跨分頁狀態，並逐一命名 `db.ts` 匯出方法。
*   ***Proposed Edit:***
    *   Location: Lines 141–156, 170–200, 438, 443, 453, 478
    *   Change: 第 7 張表更名為 `ai_config`（`diag_logs` 改由獨立模組或記憶體 + `localStorage` 保存）；明訂 `App.tsx` 統一持有狀態並以 1 層 Props 傳遞給 4 分頁；將檔案分享/下載移至 `PlanAndSettingsTab.tsx`，並於 `db.ts` 明確列出各資料表讀寫函式名稱。

### CA-08: 小數第 1 位 `Number.EPSILON` 浮點捨入修正與校準絕對零誤差措辭 [`egm-codebase-details` / `egm-design` / `egm-style`] - Severity: Major
*   **Affected Scope:** [Lines 18, 43, 84, 225, 233, 418](docs/designs/daily-meal-log-3.md#L225-L234) (`Overview`, `CUJ 2`, `Technical Plan §4.2`, `calculations.ts`)
*   **Discrepancy Description:** JS 中 `(2.9 * 1.5).toFixed(1)` 因二進位浮點表示法會算出 `"4.3"` 而非 CUJ 2 的 `"4.4"`；另「消除所有計算誤差 / 完全吻合」與單列先捨入顯示規則矛盾。
*   **Rationale:** 確保實作測試與 CUJ 2 斷言一致，並使規格文字精準反映數學行為。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 審查發現屬實，補上 `Number.EPSILON` 捨入公式並校準文字表述。
*   ***Proposed Edit:***
    *   Location: Lines 18, 43, 225, 233, 418
    *   Change: 明訂小數第 1 位格式化為 `(Math.round((val + Number.EPSILON) * 10) / 10).toFixed(1)`、整數捨入為 `Math.round(val + Number.EPSILON)`；將「消除所有計算誤差 / 完全吻合」校準為「避免單列捨入累積誤差與酒類熱量漏計，總計數值對齊未捨入浮點加總」。

### CA-09: PWA 安裝圖示改用標準 `192/512` PNG 點陣圖並補齊子路徑 Manifest 欄位 [`egm-codebase-details` / `egm-zoom-out`] - Severity: Major
*   **Affected Scope:** [Lines 378, 390-404](docs/designs/daily-meal-log-3.md#L390-L404) (`4. vite.config.ts`, `7–8. public/icons/*`)
*   **Discrepancy Description:** 純 SVG 圖示在 Android Chrome WebAPK 安裝管線可能退回一般書籤捷徑，且 Manifest 未明訂 `start_url: './'` 與 `scope: './'` 以相容 GitHub Pages 子路徑。
*   **Rationale:** 確保雙平台主畫面安裝驗收標準可靠通過。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 將兩個 SVG 圖示改為標準 `public/icons/icon-192.png` 與 `public/icons/icon-512.png`，並補齊相對路徑 Manifest 屬性。
*   ***Proposed Edit:***
    *   Location: Lines 378, 390–399
    *   Change: 將 `public/icons/icon-192.svg` 與 `icon-512.svg` 改為 `public/icons/icon-192.png` 與 `public/icons/icon-512.png`，並於 `vite.config.ts` Manifest 明訂 `start_url: './'`、`scope: './'` 與無前導斜線之相對圖示路徑。

### CA-10: 對齊三層目標優先序文字、`sourceLabel` 格式、單日鎖定預填與批次/未來日邊界 [`egm-comprehension` / `egm-implementation-readiness` / `egm-design`] - Severity: Major
*   **Affected Scope:** [Lines 50, 92-95, 162-165, 208-224, 238, 418, 458](docs/designs/daily-meal-log-3.md#L208-L239) (`Goals G2`, `CUJ 3`, `Technical Plan §2, §4`, `TodayLogTab.tsx`)
*   **Discrepancy Description:** 三層優先序內文僅列兩支且混用「手動固定/基準克數」；標準模式 `sourceLabel` 字串格式未完整定義；未明訂開啟單日鎖定時預填當日目標；L238 出現未實作的重算按鈕附註；未明訂 `date > localToday` 與批次複製 `entryId` 行為。
*   **Rationale:** 消除跨模組與測試斷言的狀態機歧義。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 逐一定義上述字串模板與狀態轉換邊界，移除孤立括號附註。
*   ***Proposed Edit:***
    *   Location: Lines 50, 162, 165, 216–224, 238, 418, 458
    *   Change: 統一稱「全域手動基準克數」並條列 Tier 1–3；明訂 `sourceLabel` 格式為 `${baseLabel} + ${act.name}(${signedDelta}C)`（當 `stepEatBackC > 0` 時附加 ` + 超額步數(+${stepEatBackC}C)`）；開啟單日鎖定時預填當日目標；移除 L238 孤立重算按鈕附註；修改設定時同步更新未鎖定之 `date >= localToday`；批次按鈕作用於 `selectedDate` 並重新產生 `entryId`（前一日無餐點時提示中止）。

### CA-11: 補齊 `uiJourneys.test.tsx` 的 CUJ 6 測試、量化覆蓋率維度與分享取消/備份驗證邊界 [`egm-style` / `egm-design` / `egm-zoom-out`] - Severity: Major
*   **Affected Scope:** [Lines 127, 163, 272-273, 328, 430-438, 498, 515-516](docs/designs/daily-meal-log-3.md#L495-L516) (`CUJ 6`, `Technical Plan §7`, `backupValidator.ts`, `uiJourneys.test.tsx`, `Verification Plan`)
*   **Discrepancy Description:** File 28 漏列 CUJ 6 測試項目；L515 覆蓋率未指明維度；`navigator.share` 取消（`AbortError`）未處理；`backupValidator` 含首版不需要的遷移器且未驗證 `'rest'` 與 `1..7` 課表參照；「還原 78 項食材」語意與「卡死」措辭不精確。
*   **Rationale:** 對齊測試覆蓋承諾、防止 iOS 取消分享誤觸發跳轉並避免過度設計。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 補齊第 `(6)` 項測試、明訂合併行覆蓋率 `>= 85%`、捕捉 `AbortError` 靜默返回、收斂 `schemaVersion === 1` 參照檢查並精確化措辭。
*   ***Proposed Edit:***
    *   Location: Lines 127, 163, 272–273, 328, 432–438, 498, 515
    *   Change: File 28 新增 `(6)` 驗證 CUJ 6；L515 明訂 `src/domain/**` 分支覆蓋率 `>= 90%`、`src/{domain,storage,ai}/**` 合併行覆蓋率 `>= 85%`；`navigator.share` 遇 `AbortError` 靜默中止不退回下載亦不更新 `lastBackupAt`；`backupValidator` 僅接受 `schemaVersion === 1` 並檢查 `'rest'` 與 `1..7` 課表有效參照；還原預設 78 筆食材採二次確認 `upsert`（保留 `isSeed: false`）；「卡死」改為「避免 iOS 獨立視窗跳轉至純文字預覽畫面而無法返回」。

### CA-12: `Alternatives Considered` 補上前期概念簡報連結 [`egm-design`] - Severity: Nit
*   **Affected Scope:** [Lines 283, 289, 295, 301, 313](docs/designs/daily-meal-log-3.md#L283-L313) (`Alternatives Considered`)
*   **Discrepancy Description:** `Rejected by author (Loafer):` 未附文件連結。
*   **Rationale:** 附連結可讓新鮮讀者直接追溯前期決策記錄。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 於歸因處補上 `[concepts_brief.md](../../concepts_brief.md)` 連結，同時相容草稿規範與功能規格標準。
*   ***Proposed Edit:***
    *   Location: Lines 283, 289, 295, 301, 313
    *   Change: 改為 `Rejected by author (Loafer, see [concepts_brief.md](../../concepts_brief.md)): ...`。

### CA-13: 剪貼簿步數解析先剔除 `HH:MM` 時間並於離線時停用清除快取重載 [`egm-implementation-readiness` / `egm-codebase-details`] - Severity: Nit
*   **Affected Scope:** [Lines 258, 327, 423, 473](docs/designs/daily-meal-log-3.md#L258) (`Technical Plan §6.1`, `NFR`, `dateAndParsers.ts`, `PlanAndSettingsTab.tsx`)
*   **Discrepancy Description:** `"8,432 步 21:35"` 若未先剔除時間會誤抓最後一個整數 `35`；離線時執行「清除快取並重新載入」會使獨立 PWA 卡在瀏覽器離線錯誤頁。
*   **Rationale:** 消除真實操作邊界錯誤。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 明訂先剔除日期與 `HH:MM(:SS)` 時間字串再消去千分位逗號，且 `!navigator.onLine` 時停用清除快取重載按鈕。
*   ***Proposed Edit:***
    *   Location: Lines 258, 327, 423, 473
    *   Change: 補入先剔除時間格式與離線停用清除快取重載之規則。

### CA-14: 校準文字風格、移除內部工作流術語與誇大修飾詞 [`egm-style` / `egm-zoom-out`] - Severity: Nit
*   **Affected Scope:** [Lines 11-53, 65, 84, 137, 238, 327, 334-336, 373, 448, 501-508](docs/designs/daily-meal-log-3.md#L11-L53) (`Full File Prose`)
*   **Discrepancy Description:** 內文含「永久 HTTPS」、「圖文操作流程」（無截圖檔）、「Stage 1 / 金魚審查 / 逃生門 / 踩坑」與誇大修飾詞（暴增、竄改、徹底、杜絕）。
*   **Rationale:** 保持工程規格客觀精確，不超出交付檔案範圍。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 統一校準為客觀工程敘述（「固定網址靜態 HTTPS」、「分步操作說明」、「中文降級提示」等）。
*   ***Proposed Edit:***
    *   Location: 全文對應行號
    *   Change: 替換上述口語、內部流程詞與誇大副詞，並收斂 `Technical Plan` 內的語法字面值至實作章節。

### CA-15: 修正 Markdown 標題/清單空行、多餘分隔線與表格全形空白 [`egm-structural`] - Severity: Nit
*   **Affected Scope:** [Lines 40-41, 129, 164, 203, 225, 235, 275](docs/designs/daily-meal-log-3.md#L40-L42) (`Document Layout`)
*   **Discrepancy Description:** 部分標題/段落與清單間缺空行、L129 與 L275 多出水平分隔線、L164 表格含全形空白 `U+3000`。
*   **Rationale:** 完全對齊 `design_doc.md` 範本與 `markdownlint` 規則。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 機械性排版清理，無副作用。
*   ***Proposed Edit:***
    *   Location: Lines 40, 129, 164, 203, 225, 235, 275
    *   Change: 補齊空行、刪除 L129 與 L275 分隔線、將 L164 全形空白改為一般編號。

### CA-16: 對齊 CUJ 6 `weightBasis` 單選狀態寫法 [`egm-comprehension`] - Severity: Nit
*   **Affected Scope:** [Line 123](docs/designs/daily-meal-log-3.md#L123) (`CUJ 6`)
*   **Discrepancy Description:** 將 4 個獨立單選狀態中的兩項合併寫為「選擇狀態『熟重 / 包裝標示』」。
*   **Rationale:** 與 `WeightBasis` 四選一定義保持一致。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 將 CUJ 6 範例明確改為單選「選擇狀態『包裝標示』」。
*   ***Proposed Edit:***
    *   Location: Line 123
    *   Change: 將 `選擇狀態「熟重 / 包裝標示」` 改為 `選擇狀態「包裝標示」`。
