# 每日餐單記錄 3.0（Android & iOS 雙平台個人版）— EGM 專案交接簡報

> **給 Antigravity AI Agent 的說明**：本文件彙整了本專案的完整業務邏輯、資料結構、原試算表規則，以及前期原型開發時實際踩過的 iOS / Android 與 AI API 坑點。請依據 `elephant-goldfish` Skill 流程，從 **Stage 1 (Brainstorm)** 開始與使用者收斂跨平台技術架構與規格，**在規格書通過 Stage 3 (Goldfish Review) 前請勿直接撰寫實作程式碼**。

---

## 1. 專案定位與邊界（Goals & Non-Goals）

### 核心目標（Goals）
打造一款 **Android 與 iOS 兩大平台外觀一致、操作流暢、資料本機保存** 的個人專屬每日餐單、營養素、步數與 InBody 追蹤 App：
1. **個人基本資料與目標公式**：輸入性別、年齡、身高與 InBody 數據（體重、骨骼肌重 SMM、體脂率 PBF、目標體脂率），自動計算除脂體重（LBM）與基礎代謝率（BMR，Katch-McArdle 公式：`370 + 21.6 * LBM`）。
2. **四大方向與基準倍率**：支援「**增肌（Lean Bulk）**、**增肌減脂（Body Recomp）**、**維持體態（Maintain）**、**減脂（Cutting）**」四個方向預設倍率（g/kg 體重），並允許切換為「手動固定克數」或針對單日微調。
3. **可自由增減的「當日活動」系統**：預設提供重訓日、有氧日、休息日、踢球日，**必須允許使用者自由新增或刪除自訂活動**（如羽球、游泳、HIIT、爬山），每種活動皆可設定「碳水增減克數 `ΔC (g)`」與「當日鈉上限 `Na (mg)`」，切換當日活動時自動重算當日目標熱量與營養素。
4. **週一至週日固定課表**：設定每週 7 天對應的活動與訓練備註（例如：週一胸+二頭+有氧20、週六踢球、週日休息）。每天切換到新日期時，自動建立當日空白記錄表並套用該星期幾的活動與營養目標。
5. **每日餐單記錄表 3.0 互動體驗**：
   - 5 個固定餐次：`早餐 09:00`、`午餐 12:00`、`下午茶 17:15`、`晚餐 20:15`、`補充`。
   - 每筆食材採「**分類 → 食材**」二階下拉選單（搭配份量加減按鈕 `±0.25` 與數值輸入），選完立即計算該列與當日總計的 `P`、`F`、`C`、`Na(mg)` 及總熱量（固定公式：`P × 4 + F × 9 + C × 4`）。
   - 支援「複製昨日餐單」、「載入預設範本」、「清空今日」與歷史日期切換。
6. **7 大分類食材資料庫 + AI 估算**：
   - 內建 78 項預設食材（詳見同資料夾 `seed_foods_78.json`），分為 7 類：`主食`、`肉`、`蔬果`、`飲品`、`調味`、`乾香料`、`食品`。
   - 單位主要為 `100g`（熟重），部分為 `顆/份`（如蛋、乳清、飯糰）或 `100ml`。
   - 支援搜尋、分類篩選、直接編輯數值、刪除，以及新增食材時點擊「AI 自動估算」帶入 P/F/C/Na。
7. **每日步數追蹤與健康平台串接**：
   - 記錄當日步數、自訂每日步數目標（預設 8,000 步）、自動估算日常步行消耗熱量（`steps * weight_kg * 0.0005` kcal）。
   - **Android & iOS 原生步數整合需求**：希望能串接手機內建步數來源（iOS Apple Health / HealthKit、Android Health Connect / Google Fit，或手機動作感測器 / 快捷輸入），讓使用者不必每次手動抄寫。
8. **精簡化報告與 AI 模型連線**：
   - **單一清爽報告流（不可分左右欄混淆）**：上方顯示精簡版文字報告（支援切換 1 天 / 3 天 / 7 天趨勢，包含目標方向、當日活動、InBody、步數、熱量與 P/F/C/Na 達成率、餐單明細），下方僅提供兩個明確按鈕：
     - **方式 1：一鍵複製精簡報告**（不強制開新對話，讓使用者貼到手機 Gemini App **既有舊對話**延續記憶，也能照顧購買月費制 Gemini Advanced/Pro 訂閱的用戶）。
     - **方式 2：App 內直接產生分析**（串接 Gemini API 或 LM Studio）。
   - **內建 AI 連線教學說明**：清楚教導新手如何免金鑰用 Gemini App、如何透過 Google AI Studio 免費取得 API Key，以及 LM Studio 區網設定方式。
   - **同時照顧免費與 Pro API 用戶**：必須動態查詢 `/v1beta/models` 偵測該 API Key 可用模型，提供「👑 Pro 優先模式」與「⚡ Flash 高速模式」及「一鍵偵測此金鑰可用模型」，遇 `404` 或 `429` 自動降級備援，避免寫死單一模型名稱報錯。

### 明確非目標（Non-Goals）
- **不做多人切換或雙人並排**：已徹底移除原試算表的 Loafer / Emma 雙人模式，專注於單一使用者極簡 UI。
- **不做電腦版雙向 JSON 檔案同步**：已放棄與電腦連動，完全以手機獨立使用、本機自動持久化為核心。

---

## 2. 前期原型實測踩過的坑（給大象與金魚的必考題）

在 Stage 1 (Brainstorm) 選擇技術棧（例如：Flutter、React Native / Expo、或 Capacitor + 託管 PWA）時，必須正面解決以下已驗證的實戰問題：

1. **iOS 無法直接開本機 `.html` 檔**：
   - 在 iPhone 上點開下載的 `.html`，系統會強制進入 QuickLook 唯讀預覽器（底部顯示 Acrobat / 分享），**徹底封鎖 JavaScript 與外部 CDN CSS**，導致按鈕失效或畫面空白。
   - 若採 Web/PWA 路線，必須部署至永久免費 HTTPS 空間（如 Cloudflare Pages / GitHub Pages / Netlify，不可用 1 小時過期的訪客預覽）且 CSS 必須本地打包，不可依賴執行期 CDN。
2. **iOS `.ipa` 與 Android `.apk` 分發限制**：
   - Android 可直接產出 `.apk` 側載安裝。
   - iOS 若未購買 Apple Developer 帳號（$99/年），未簽章 `.ipa` 必須用 AltStore/Sideloadly 每 7 天重簽一次。
   - **因此在 Stage 1 必須與使用者權衡**：究竟要走「原生跨平台打包（Flutter / React Native / Capacitor + GitHub Actions CI 編譯 APK/IPA，才能直連 HealthKit / Health Connect 讀步數）」，還是「永久 HTTPS PWA（iOS 免 7 天過期、跨平台外觀 100% 一致，但步數需透過 iOS 捷徑 `?steps=` 或感測器帶入）」，或「兩者兼顧（一套程式碼同時部署 PWA 給 iOS + 打包 APK 給 Android）」。
3. **Android 與 iOS 視覺一致性**：
   - iOS WebKit 預設會套用圓角陰影與原生表單樣式，必須統一 Reset 樣式與 Safe Area (`env(safe-area-inset-top/bottom)`)，確保雙平台 UI 簡潔一致。
4. **Gemini API 模型代號 404 問題**：
   - 免費版或部分區域 API Key 呼叫 `gemini-2.5-pro` 會回傳 `404`。解法為呼叫 `GET https://generativelanguage.googleapis.com/v1beta/models?key=...` 動態取得支援 `generateContent` 的模型清單，依使用者選擇的「Pro 優先」或「Flash 優先」排序並自動 fallback。

---

## 3. 核心資料結構參考（供 Stage 2 規格書使用）

### 3.1 預設營養計算公式
- 除脂體重 `LBM = weight * (1 - pbf / 100)`
- 基礎代謝 `BMR = Math.round(370 + 21.6 * LBM)`
- 基準營養素：
  - 若 `useManualMacroOverride === false`：`baseP = round(weight * pMult)`、`baseF = round(weight * fMult)`、`baseC = round(weight * cMult)`
  - 若 `useManualMacroOverride === true`：直接使用 `manualBaseP`、`manualBaseF`、`manualBaseC`
- 當日目標（依當日活動 `act`）：
  - `targetP = baseP`
  - `targetF = baseF`
  - `targetC = max(0, round(baseC + act.cDelta))`
  - `targetNa = max(500, round(act.naLimit))`
  - `targetKcal = round(targetP * 4 + targetF * 9 + targetC * 4)`
- 食材熱量與步數消耗：
  - 單列熱量：`round(P * 4 + F * 9 + C * 4)`
  - 步數熱量估算：`round(steps * weight * 0.0005)`

### 3.2 四大目標預設倍率
| 目標代碼 | 名稱 | P (g/kg) | F (g/kg) | C (g/kg) |
| :--- | :--- | :---: | :---: | :---: |
| `bulk` | 增肌 (Lean Bulk) | 2.0 | 0.9 | 3.2 |
| `recomp` | 增肌減脂 (Body Recomp) | 2.2 | 0.65 | 2.4 |
| `maintain` | 維持體態 (Maintain) | 1.8 | 0.8 | 2.6 |
| `cut` | 減脂 (Cutting) | 2.2 | 0.6 | 1.9 |

### 3.3 預設活動範例（使用者可自由新增/刪除）
| 活動 ID | 圖示 | 名稱 | 碳水增減 ΔC (g) | 鈉上限 Na (mg) |
| :--- | :---: | :--- | :---: | :---: |
| `weight` | 🏋️ | 重訓日 | +30 | 2000 |
| `cardio` | 🏃 | 有氧日 | -40 | 1600 |
| `rest` | 🛌 | 休息日 | -50 | 1500 |
| `soccer` | ⚽ | 踢球日 | +60 | 2300 |

### 3.4 食材種子資料庫
請直接讀取同目錄下的 **`seed_foods_78.json`**（共 78 筆食材，完整保留使用者原 Google 試算表的 7 大分類與精算數值）。
