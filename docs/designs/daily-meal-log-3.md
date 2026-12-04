# 每日餐單記錄 3.0（Daily Meal Log 3.0）

*   **Author:** Loafer
*   **Status:** Approved
*   **Date:** 2026-12-03

--------------------------------------------------------------------------------

## Overview

「每日餐單記錄 3.0」是一款手機單手操作的個人飲食營養、運動課表、Garmin 步數與 InBody 身體組成追蹤應用程式。本系統將原本維護於 Google 試算表的飲食計算表，重寫為單一程式碼庫的離線優先網頁應用程式（Offline-First PWA），部署於固定網址的靜態 HTTPS 空間。

*   **服務對象與使用情境**：由兩位獨立使用者分別於各自的手機上使用（1 台 iPhone、1 台 Android，兩人皆配戴 Garmin 手錶）。每支手機皆為單一使用者的獨立本機環境，資料只保存在各自手機內，不架設雲端帳號資料庫，也不做單機多人切換或電腦端雙向同步。
*   **核心價值與影響**：解決手機操作試算表欄位擁擠、離線無法開啟、iPhone 本機網頁失效與免費側載每 7 天過期的問題。使用者以份量倍率記錄每餐，即時看到蛋白質（`P`）、脂肪（`F`）、碳水化合物（`C`）、鈉（`Na`）、含酒精熱量與超額步數碳水回補後的目標，並以單鍵複製文字或呼叫雲端 Gemini API 取得飲食調整建議。
*   **資源成本與交付階段**：開發與建置皆在 Windows 環境完成；靜態網頁託管費用為每月 \$0 美元（GitHub Pages 或 Cloudflare Pages），不需支付每年 \$99 美元 Apple 開發者年費；雲端 AI 可選擇免金鑰複製至 Gemini App，或使用 Google AI Studio 免費/付費金鑰。實作切分為 4 個可獨立驗證的階段（建置殼層與領域計算核心 → 本機儲存與雲端 AI 介面 → 行動端 4 分頁介面 → 旅程測試與部署管線）。
*   **成功檢核標準（Metrics & Exams）**：
    1. **期中檢核**：領域計算單元測試全部通過（涵蓋 BMR、四大方向倍率、超額步數碳水回補、酒類 `kcalOverride` 熱量對帳與 78 筆重分類種子資料載入），且無網路狀態下可新增餐點與匯出備份檔。
    2. **最終驗收**：於 iPhone（Safari 加入主畫面）與 Android（Chrome 安裝應用程式）實機驗證雙平台畫面一致、輸入框點擊不發生自動放大、重開機與飛航模式下歷史資料保留，且 1 / 3 / 7 天報告的總計數值等於未捨入浮點加總後再捨入的結果。

## The Problem

### 現有做法與限制（State of the Art）

目前個人飲食與訓練營養追蹤依賴「Google 試算表」搭配前期測試過的單頁網頁原型（詳見 [EGM_CONTEXT_BRIEF.md](../../egm_handoff/EGM_CONTEXT_BRIEF.md)），在實機日常使用中遇到四類結構性障礙：

1.  **iPhone 與 Android 安裝及跨平台限制**：
    *   在 iPhone 直接點開下載的本機 `.html` 檔時，iOS 強制以 QuickLook 唯讀預覽器開啟，封鎖 JavaScript 執行與外部樣式表，按鈕全部失效。
    *   若改採跨平台原生框架打包 iOS `.ipa`，Windows 電腦無法本機編譯與除錯 iOS；未購買每年 \$99 美元 Apple Developer 帳號時，免費個人憑證透過 AltStore / Sideloadly 側載每 7 天過期，且 Apple 禁止免費個人描述檔啟用 `HealthKit` 權限，依然無法自動讀取健康步數。
2.  **試算表移植手機的操作與分類摩擦**：
    *   在 375px–390px 寬的手機螢幕上塞入雙層下拉選單、5 餐明細、課表與報告，觸控目標過小且頁面過長。
    *   原 [seed_foods_78.json](../../egm_handoff/seed_foods_78.json) 中，「食品」類僅有 `海南雞飯糰` 1 筆，辛香料 `蔥 / 薑 / 蒜 / 辣椒` 混在預設 `100g` 的「蔬果」類；「調味 / 乾香料」（如每 `100g` 含鈉 `38,758 mg` 的鹽）若套用固定 `±0.25` 按鈕，誤按一下即增加 `25g`（`+9,690 mg` 鈉）。
3.  **營養與能量計算邏輯缺口**：
    *   酒類（紅酒、啤酒、清酒、0醣啤酒）原本僅以 `P×4 + F×9 + C×4` 計算，漏計酒精熱量（如 `100g` 紅酒算成 `12 kcal` 而非約 `85 kcal`）；部分種子靜態 `kcal` 欄位與公式有小數捨入落差。
    *   使用者希望將 Garmin 手錶多走的步數消耗回補至當日可攝取熱量，但若未扣除日常基礎步數門檻或未同步轉為目標碳水克數，會造成熱量重複計算，且三大營養素與總熱量算式脫鉤。
4.  **歷史紀錄被連帶改寫與 AI 呼叫報錯**：
    *   修改體重、課表或編輯/刪除食材若直接連動舊紀錄，會連帶改寫過去數週的歷史報告；iOS 主畫面 PWA 與 Safari 分頁資料庫隔離，刪除桌面圖示或清除網站資料也可能清空本機紀錄。
    *   雲端 Gemini API 若寫死單一模型名稱（如 `gemini-2.5-pro`），免費金鑰或特定區域會回傳 `404` 或 `429` 配額錯誤。

### 新方案解決思路（New Approach）

採用單一 TypeScript 程式碼庫與本地打包樣式表的**離線優先 PWA**，部署於固定網址靜態 HTTPS 空間，由 Service Worker 快取所有資源與重整後 7 大分類 78 筆預設食材：

*   iPhone 與 Android 皆透過瀏覽器「加入主畫面 / 安裝應用程式」取得全螢幕圖示，零年費、不需每 7 天重簽，離線可用。
*   引入「分類差異化步進（調味料 `±0.01`）+ 即時克數顯示」、「酒類 `kcalOverride` 熱量修正」與「超額步數按比例轉碳水回補公式」，避免單列捨入累積誤差與酒類熱量漏計。
*   透過 IndexedDB「寫入時快照（Snapshot-on-Write）」、「本地時區延遲落盤」與「手機系統分享選單（Web Share API）JSON 備份 + 單一交易匯入」，讓歷史帳本不被事後改寫，並可手動備份還原。
*   提供單欄精簡報告，支援免金鑰一鍵複製貼回手機 Gemini App 既有對話，以及動態查詢 `/v1beta/models` 過濾並自動降級備援的雲端 Gemini API 分析。

## Goals

*   **G1 — 雙平台一致且零託管費用的離線 PWA**：單一前端建置產物（執行期零外部 CDN），於 iOS Safari 主畫面與 Android Chrome 安裝模式下排版一致（含 `safe-area-inset` 安全區域與 `>= 16px` 表單字級防自動縮放），首次載入後於飛航模式可執行記帳、查詢、課表切換與備份匯出，並內建版本更新套用、清除快取重載與最近 50 筆錯誤診斷複製功能。
*   **G2 — 個人指標、週課表與超額步數碳水回補**：支援輸入性別、年齡、身高與 InBody（體重、骨骼肌重 SMM、體脂率 PBF、目標體脂率），自動計算除脂體重 `LBM` 與 Katch-McArdle `BMR`；支援四大方向體重倍率、全域手動基準克數、自訂活動 CRUD（`ΔC` 與鈉上限 `>= 500mg`）、週一至週日固定課表、「超過每日步數目標才按可調比例（`0%–100%`）轉碳水與熱量回補」，以及單日手動目標鎖定。
*   **G3 — 7 大分類 78 筆食材庫、酒類熱量修正與 AI 估算**：內建重新分類的 78 筆種子食材（`主食 11`、`蛋豆魚肉 11`、`蔬果堅果 23`、`超商與補給 6`、`飲品與酒類 6`、`調味醬料 11`、`辛香乾料 10`），支援 `kcalOverride` 修正酒類與特殊標示食品熱量；支援搜尋、篩選、新增/編輯/刪除（`100g`、`100ml`、`顆/份`），以及必須指定「生重 / 熟重 / 乾重 / 包裝標示」其中一種狀態的 `Flash` 模型 AI 營養估算。
*   **G4 — 防誤觸的每日 5 餐倍率記錄與範本管理**：固定 5 個餐次（`早餐 09:00`、`午餐 12:00`、`下午茶 17:15`、`晚餐 20:15`、`補充`），透過底部抽屜選單選取食材、輸入小數倍率（即時顯示換算克數，一般分類預設 `1.0` / `±0.25`，調味與辛香分類預設 `0.05` / `±0.01`）；支援複製前一日餐單、儲存/載入命名餐單範本、清空當日餐單（當日已有餐點時須二次確認）與本地時區日曆切換。
*   **G5 — 歷史紀錄寫入時快照與手動原子備份**：已記帳日期採寫入時快照，凍結當日體重、目標與餐點單位營養素；日後修改體重、步數門檻或編輯/刪除食材與活動，不改寫過去日期紀錄；未編輯日期採延遲落盤，不產生 `0 kcal` 空白紀錄；提供 iOS 安裝環境提示、預設不含金鑰的 Web Share API 單鍵 JSON 備份匯出、記憶體預先驗證後單一交易匯入，以及 14 天未備份提醒。
*   **G6 — 單欄 1 / 3 / 7 天精簡報告與雲端 Gemini 串接**：以頂層選取日期為結束日，單欄顯示 1 / 3 / 7 天飲食與步數報告（未記帳空白日不計入平均分母，含酒類時標註酒精差額熱量），下方僅提供「一鍵複製精簡報告」與「App 內直接產生分析（雲端 Gemini API，動態過濾快取可用模型、支援 Pro 優先 / Flash 優先與 `404`/`429` 自動降級）」兩個動作，並內建免金鑰與金鑰申請教學。

## Non-Goals

*   **NG1 — 不做多人切換或雙人並排介面**：每支手機僅服務單一持有者，不包含使用者設定檔切換或雙人對照畫面。
*   **NG2 — 不做電腦端雙向同步或雲端帳號後端**：不建立伺服器、使用者登入或跨裝置自動同步機制。
*   **NG3 — 不串接區網 LM Studio 或本地端推論伺服器**：不實作 LM Studio / Tailscale 連線設定、CORS 代理或區網模型教學，AI 分析由 Gemini App 複製貼上與雲端 Gemini API 負責。
*   **NG4 — 不打包原生 `.ipa` / `.apk` 或串接原生健康 API**：不產出原生安裝包，不串接 Apple HealthKit、Android Health Connect、手機背景計步感測器或 Garmin 企業雲端 API。

## Open Questions

*   目前無未決設計問題。跨平台架構、步數回補算式、78 筆種子食材重分類、酒類熱量覆寫、歷史快照規則與預設週課表，皆已於前期概念簡報（[concepts_brief.md](../../concepts_brief.md)）與規格審查中由作者確認。

## Critical User Journeys (CUJs)

### CUJ 1: 首次開啟、iOS 主畫面安裝提示與初始化

*   **Given**: 使用者於全新 iPhone（Safari 分頁）或 Android（Chrome）首次開啟固定 HTTPS 網址，本機 IndexedDB 尚無紀錄。
*   **When**:
    1. 在 iPhone Safari 一般分頁開啟時，系統偵測到尚未處於獨立主畫面模式（`!standalone`），頂部顯示橫幅提示「請先點選分享 → 加入主畫面，再從桌面圖示開啟輸入資料，以免儲存空間隔離」。
    2. 使用者從主畫面圖示啟動 App，系統於本機初始化 78 筆 7 大分類預設食材、4 項預設活動與週一至週日預設課表（見 Technical Plan §3），使用者於「計畫與設定」輸入身高、年齡、體重 `70 kg`、體脂率 `18%`、選擇「增肌減脂（Recomp）」並儲存。
*   **Then**: 系統算出 `LBM = 57.4 kg`、`BMR = 1610 kcal`、基準 `P = 154g / F = 46g / C = 168g`；開啟飛航模式重新啟動 App，畫面、預設食材與個人設定仍正常載入。

### CUJ 2: 每日 5 餐小數倍率記錄、調味料微調與酒類熱量對帳

*   **Given**: 使用者位於「今日記錄」分頁，當日星期課表對應為「重訓日（`ΔC +30g`、鈉上限 `2000mg`）」。
*   **When**:
    1. 點擊「午餐 12:00」新增餐點，於底部抽屜點選「蛋豆魚肉 → 雞胸（`100g`）」，輸入倍率 `1.5`；再新增「調味醬料 → 鹽（`100g`）」，系統預設帶入倍率 `0.05 (= 5g)`，使用者點兩下 `-0.01` 微調鈕改為 `0.03 (= 3g)`。
    2. 於「晚餐 20:15」新增「飲品與酒類 → 紅酒（`100g`，`kcalOverride: 85`）」，輸入倍率 `1.5 (= 150g)`。
*   **Then**:
    1. 雞胸列顯示 `1.5 (= 150g)`、`P 34.5g / F 4.4g / C 0.0g / Na 68mg / 177 kcal`；鹽列顯示 `0.03 (= 3g)`、`Na 1163mg / 0 kcal`。
    2. 紅酒列依 `kcalOverride` 計算為 `128 kcal`（含酒精差額熱量 `110 kcal`），頂部摘要更新總 `P / F / C / Na` 進度條與總攝取熱量，並標註 `（含酒精/標示差額 110 kcal）`。

### CUJ 3: Garmin 超額步數轉碳水回補與單日手動鎖定

*   **Given**: 使用者體重 `70 kg`、每日步數目標 `8,000` 步、步數回補比例 `100%`，當日基準加活動後原目標碳水為 `198g`（`154×4 + 46×9 + 198×4 = 1822 kcal`）。
*   **When**:
    1. 使用者看 Garmin 手錶，在「今日記錄」步數欄輸入 `14000`。
    2. 使用者決定今天聚餐控制熱量，開啟「單日手動目標覆寫」，系統預先帶入當日已解析目標（`P 154 / F 46 / C 251 / Na 2000`），使用者只把 `C` 改為 `180` 並儲存。
*   **Then**:
    1. 輸入 `14000` 步時，系統計算總步數消耗 `490 kcal`，超額 `6,000` 步回補 `+210 kcal`，換算 `+53g` 碳水，`targetC` 升至 `251g`、`targetKcal` 升至 `2034 kcal`，目標來源標籤顯示 `增肌減脂 + 重訓日(+30C) + 超額步數(+53C)`。
    2. 開啟單日手動覆寫後，標籤切換為 `單日手動鎖定中`，`targetP / F / Na` 維持預填值，`targetC` 固定為 `180g`，不隨活動切換或步數變動而改變，直到使用者解除鎖定。

### CUJ 4: 歷史日期快照保護、延遲落盤與餐單範本載入

*   **Given**: 使用者已連續記錄週一至週五共 5 天餐單（週六、週日未記帳），且已將平日固定早餐與午餐存為命名範本「平日備餐」。
*   **When**:
    1. 使用者用日曆點選上週日（未記帳空白日）查看課表，未輸入任何餐點或步數，隨後切回今日。
    2. 使用者於「計畫與設定」將體重從 `70 kg` 更新為 `68 kg`，並在「食材庫」刪除一項上週三吃過的自訂食材、修改「乳清」蛋白質數值。
    3. 在今日已有 1 筆早餐的情況下點擊「載入範本 → 平日備餐」。
*   **Then**:
    1. 上週日未發生實際編輯，不寫入 `0 kcal` 空白紀錄。
    2. 檢視週一至週五紀錄與 7 天報告時，過去 5 天的目標熱量與已吃食材數值維持記錄當下的快照，不出現缺漏或重算。
    3. 載入範本前系統顯示二次確認對話框，確認後只更新今日 5 個餐次內容，今日步數與當日活動不變。

### CUJ 5: 單欄 1 / 3 / 7 天精簡報告與雙軌 Gemini AI 分析

*   **Given**: 頂層選取日期為今日，最近 7 天內有 5 天記錄餐點、2 天未記帳。
*   **When**:
    1. 使用者切換至「報告與 AI」分頁，點選「7 天趨勢」。
    2. 若無 API Key，點擊「方式 1：一鍵複製精簡報告」；若已設定 Gemini API Key 且選「Pro 優先模式」，點擊「方式 2：App 內直接產生分析」（假設此時 `gemini-2.5-pro` 回傳 `429`）。
*   **Then**:
    1. 單欄文字報告列出 `已記錄 5 / 7 天` 的平均攝取與達成率（2 個空白日不計入分母）及各日摘要，點擊複製後顯示成功提示，可貼入 Gemini App 既有對話。
    2. App 內分析讀取有效文字模型清單，`Pro` 回傳 `429` 時自動改用 `Flash` 模型完成分析，並於結果上方顯示中文降級提示 `Pro 模型免費額度已滿，已自動改用 Flash 模型完成分析`。

### CUJ 6: 新增自訂食材（AI 估算）與手機端備份還原

*   **Given**: 使用者想新增包裝外食「舒肥雞胸（椒麻）」，且距離上次匯出備份已滿 15 天並有新紀錄。
*   **When**:
    1. 於「食材庫」點擊新增食材，選擇狀態「包裝標示」、單位 `100g`，點擊「AI 自動估算」。
    2. 看見頂部「距離上次備份已超過 14 天」提醒，前往設定點擊「匯出完整備份檔」，再於另一支測試環境匯入該 `.json` 檔。
*   **Then**:
    1. 系統呼叫 `Flash` 模型回傳 `P / F / C / Na` 預估值（一般食材 `kcalOverride` 為 `null`）填入表單，使用者確認微調後存入，不消耗 `Pro` 模型額度。
    2. 匯出時優先開啟手機系統分享選單（可存至檔案 / iCloud / Google Drive / LINE），避免 iOS 獨立視窗跳轉至純文字預覽畫面而無法返回；匯出的 JSON 預設不含 API Key。匯入時先於記憶體完成結構驗證並顯示紀錄筆數確認摘要，確認後以單一交易還原，並重設 14 天備份計時器。

## Technical Plan (Architecture)

### 1. 技術棧與模組分層架構

系統採用單一靜態前端建置產物：React 19 + TypeScript 5 嚴格模式 + Vite 6 + 本地打包單一全域樣式表（`src/ui/styles/global.css`）+ `vite-plugin-pwa` Workbox Service Worker。Vite 設定相對資源路徑（`base: './'`），同時相容 GitHub Pages 子路徑與 Cloudflare Pages 根路徑；執行期不載入任何外部字型或第三方 CDN。

程式碼切分為四個單向依賴模組，領域計算不依賴瀏覽器 API：

```mermaid
flowchart TD
    UI["src/ui/ (App 狀態持有、4 分頁介面、抽屜選單、橫幅、檔案分享與下載)"]
    STORE["src/storage/ (IndexedDB 儲存庫、單一交易匯入匯出、診斷紀錄)"]
    AI["src/ai/ (雲端 Gemini REST 介面卡、模型過濾、自動降級)"]
    DOMAIN["src/domain/ (純函式：BMR、目標優先序、步數回補、熱量對帳、報告組裝、備份驗證)"]

    UI --> DOMAIN
    UI --> STORE
    UI --> AI
    STORE --> DOMAIN
    AI --> DOMAIN
```

*   **`src/domain/`（純領域邏輯層）**：不含 DOM、`indexedDB`、`localStorage` 或 `fetch` 呼叫。負責 InBody / BMR 計算、三層目標優先序推導、超額步數碳水回補、倍率正規化與未捨入加總、酒類 `kcalOverride` 差額計算、`sourceLabel` 組字、本地日曆 `YYYY-MM-DD` 轉換、剪貼簿步數擷取、刪除活動時的週課表改派、備份信封組裝與驗證，以及 1 / 3 / 7 天純文字報告組裝。
*   **`src/storage/`（本機持久化層）**：`db.ts` 封裝原生 IndexedDB（資料庫名稱 `recompos_v3`，版本 `1`），只負責純資料讀寫、首次種子寫入與跨表單一交易匯入/匯出序列化，不呼叫任何 DOM 或分享 API。`diagnostics.ts` 以記憶體環狀陣列保存最近 50 筆錯誤，並以 `try/catch` 同步寫入 `localStorage`，因此 IndexedDB 故障時仍能記錄與複製錯誤。
*   **`src/ai/`（雲端 Gemini 介面層）**：透過 `fetch` 與 `x-goog-api-key` 標頭呼叫 Google Generative Language API（金鑰不出現在網址與錯誤紀錄中）。函式由呼叫端傳入 `AiConfig`，回傳結果與更新後的模型快取，由 UI 層交給 `db.ts` 保存；`src/ai/` 不直接讀寫 IndexedDB。
*   **`src/ui/`（行動端視圖層）**：`App.tsx` 統一持有業務狀態（個人設定、活動、週課表、食材、範本、目前選取日期 `selectedDate`、當日紀錄、AI 設定與最近一次 AI 分析結果），透過 1 層 Props 傳給 4 個分頁元件，分頁以回呼函式通知 `App.tsx` 寫入並重新載入相關狀態；不引入 Context 或外部狀態管理套件。全站套用表單樣式重設、`font-size >= 16px` 與 `env(safe-area-inset-top/bottom)` 安全邊距。

### 2. 行動端 4 分頁資訊架構與互動規格

| 底部導覽分頁 | 核心區塊與互動行為 | 互動約束與狀態規則 |
| :--- | :--- | :--- |
| **Tab 1：`今日記錄`** | 1. 頂部本地日期切換列（前一日 / 日曆選取 / 後一日 / 回今日），切換結果寫入頂層 `selectedDate`<br>2. 當日目標與攝取進度卡（目標來源標籤、`P / F / C / Na` 進度條、總攝取與剩餘熱量、酒類差額附註、單日手動鎖定開關）<br>3. 當日活動切換下拉與訓練備註輸入<br>4. Garmin 步數卡（數字鍵盤輸入、`+500 / +1000` 快捷鈕、剪貼簿貼上鈕、總步數消耗與超額回補碳水提示）<br>5. 固定 5 餐卡片與底部操作列（`複製前一日餐單`、`餐單範本`、`清空當日餐單`） | - 新增或編輯餐點時彈出**底部抽屜選單**：7 大分類晶片 → 關鍵字篩選 → 倍率輸入（`inputmode="decimal"`）+ 分類專屬步進鈕 + 即時克數預覽（如 `1.5 (= 150g)`）。<br>- 批次按鈕皆作用於 `selectedDate`：`複製前一日餐單` 複製 `selectedDate - 1` 的 5 餐內容，前一日無餐點時顯示提示並中止；複製與載入範本時每筆餐點重新產生 `entryId`。<br>- 批次按鈕只改動 5 個餐次（保留當日步數與活動）；若當日已有任一餐點，執行前顯示二次確認對話框。<br>- 開啟單日手動鎖定時，表單預填當日已解析的 `targetP / targetF / targetC / targetNa`。 |
| **Tab 2：`食材庫`** | 1. 關鍵字搜尋列 + 7 大分類篩選晶片<br>2. 食材清單（名稱、分類、單位、`P / F / C / Na`、計算熱量或 `kcalOverride` 標記）<br>3. 新增 / 編輯食材表單（「AI 自動估算」區塊：先在 `生重 / 熟重 / 乾重 / 包裝標示` 四選一，再呼叫 `Flash` 模型預填數值） | - 食材 `id` 建立後不隨改名或改分類變動。<br>- 編輯或刪除食材只影響之後的選取，已寫入日期紀錄與餐單範本的快照不受影響。 |
| **Tab 3：`報告與 AI`** | 1. 標題列顯示報告結束日（即 `selectedDate`），並提供「昨日 / 今日」快速切換鈕（直接更新 `selectedDate`）<br>2. 區間切換鈕（`1 天` / `3 天` / `7 天`）<br>3. 單欄純文字精簡報告預覽框<br>4. 下方兩個主按鈕：<br>`方式 1：一鍵複製精簡報告`（寫入系統剪貼簿）<br>`方式 2：App 內直接產生分析`（呼叫雲端 Gemini API，於下方以純文字顯示建議與實際使用模型） | - 3 / 7 天報告只以「至少有 1 筆餐點紀錄」的日期作為平均分母，空白日標為 `未記錄餐點（不計入平均）`；區間內全無餐點時顯示 `區間內尚無餐點紀錄`。<br>- 裝置離線時停用方式 2 並顯示離線提示，方式 1 正常運作。<br>- AI 分析結果只保存在 `App.tsx` 記憶體與 `localStorage` 最近一筆快取，不寫入 IndexedDB 與 JSON 備份。 |
| **Tab 4：`計畫與設定`** | 1. 個人基本資料與 InBody 表單（顯示 `LBM` 與 `BMR` 參考值）<br>2. 四大目標方向選擇器與全域手動基準克數切換<br>3. 步數目標（預設 `8,000`）與超額步數回補比例（`0% / 50% / 75% / 100%` 或自訂百分比）<br>4. 自訂活動 CRUD 清單與週一至週日固定課表<br>5. 雲端 Gemini API 設定（金鑰輸入、`Pro 優先 / Flash 優先`、一鍵偵測可用模型）與分步設定說明<br>6. 資料備份還原（匯出 / 匯入 JSON、還原預設 78 項食材）與系統維護（版本號、檢查更新、清除快取重載、複製最近 50 筆診斷紀錄） | - `休息日 (rest)` 為保底活動，不可刪除（可改數值）；刪除其他活動時，週課表中引用該活動的星期改派為 `rest`，未鎖定且 `date >= localToday` 的已落盤紀錄若使用該活動，也改為 `rest` 並重算目標。<br>- 活動表單驗證 `naLimit >= 500`。<br>- 「還原預設 78 項食材」經二次確認後，依穩定 `id` 將 78 筆預設食材覆寫為出廠值，保留 `isSeed: false` 的自建食材。<br>- 「清除快取並重新載入」在 `navigator.onLine === false` 時停用，並提示需連網後執行。<br>- iOS 非獨立瀏覽器模式時於全站頂部顯示「請先加入主畫面」橫幅；`now - lastBackupAt >= 14 天` 且 `hasUnsavedChangesSinceBackup === true` 時顯示備份提醒橫幅。 |

### 3. IndexedDB 資料模型、預設值與快照規格（`recompos_v3`, `schemaVersion = 1`）

開啟連線時綁定 `onversionchange` 事件並立即關閉連線，避免多視窗升級阻塞。共定義 7 個 Object Store，前 6 個為可攜式業務資料，第 7 個 `ai_config` 只留存本機，不納入 JSON 備份：

```text
IndexedDB: recompos_v3 (v1)
├── 1. profile_settings  (key: "singleton")
├── 2. activities        (keyPath: "id")
├── 3. weekly_schedule   (keyPath: "weekday" -> 1..7)
├── 4. foods             (keyPath: "id")
├── 5. meal_templates    (keyPath: "id")
├── 6. daily_logs        (keyPath: "date" -> 本地日曆 "YYYY-MM-DD")
└── 7. ai_config         (key: "singleton") [本機專用，排除於備份]
```

錯誤診斷紀錄不存於 IndexedDB，由 `src/storage/diagnostics.ts` 保存於記憶體與 `localStorage`（見 Detailed Implementation Plan 第 18 項）。

各資料表結構與預設值：

1.  **`profile_settings`**：
    *   `key: 'singleton'`、`sex: 'male' | 'female'`（預設 `'male'`）、`age: number`（預設 `30`）、`heightCm: number`（預設 `172`）、`weightKg: number`（預設 `70.0`）、`smmKg: number | null`（預設 `null`）、`pbfPercent: number`（預設 `18.0`）、`targetPbfPercent: number | null`（預設 `null`）、`goalDirection: 'bulk' | 'recomp' | 'maintain' | 'cut'`（預設 `'recomp'`）、`useManualMacroOverride: boolean`（預設 `false`）、`manualBaseP: number`（預設 `154`）、`manualBaseF: number`（預設 `46`）、`manualBaseC: number`（預設 `168`）、`dailyStepGoal: number`（預設 `8000`）、`stepEatBackRatio: number`（`0.0..1.0`，預設 `1.0`）、`seedInitializedVersion: number`（`1`）、`lastBackupAt: string`（首次初始化時設為當下 ISO 時間戳）、`hasUnsavedChangesSinceBackup: boolean`（預設 `false`，任何業務資料寫入時設為 `true`）、`updatedAt: string`。
2.  **`activities`**：
    *   欄位：`id: string`（預設活動使用下表 ID，自訂活動為 `'act_' + UUID`）、`icon: string`、`name: string`、`cDelta: number`（整數 `-300..+500`）、`naLimit: number`（整數 `500..10000`）、`isDefault: boolean`、`sortOrder: number`。
    *   預設活動：

        | `id` | `icon` | `name` | `cDelta` | `naLimit` | `sortOrder` |
        | :--- | :---: | :--- | ---: | ---: | ---: |
        | `weight` | 🏋️ | 重訓日 | `+30` | `2000` | `0` |
        | `cardio` | 🏃 | 有氧日 | `-40` | `1600` | `1` |
        | `rest` | 🛌 | 休息日 | `-50` | `1500` | `2` |
        | `soccer` | ⚽ | 踢球日 | `+60` | `2300` | `3` |

3.  **`weekly_schedule`**：
    *   欄位：`weekday: 1..7`（`1` 為週一、`7` 為週日）、`activityId: string`、`trainingNote: string`（上限 60 字）。
    *   預設課表（`trainingNote` 預設皆為空字串，使用者可於設定頁修改）：週一 `weight`、週二 `weight`、週三 `cardio`、週四 `weight`、週五 `weight`、週六 `soccer`、週日 `rest`。
4.  **`foods`**：
    *   欄位：`id: string`（78 筆種子保留原 JSON `id`，自建為 `'food_' + UUID`）、`category: '主食' | '蛋豆魚肉' | '蔬果堅果' | '超商與補給' | '飲品與酒類' | '調味醬料' | '辛香乾料'`、`name: string`、`unit: '100g' | '100ml' | '顆/份'`、`weightBasis: 'raw' | 'cooked' | 'dry' | 'packaged' | null`、`p: number`、`f: number`、`c: number`、`na: number`、`kcalOverride: number | null`、`isSeed: boolean`、`updatedAt: string`。
    *   78 筆種子食材初始為 `weightBasis: null`、`isSeed: true`。
5.  **`meal_templates`**：
    *   欄位：`id: string`（`'tpl_' + UUID`）、`name: string`、`slots: Record<MealSlotId, LoggedMealItem[]>`（內嵌完整食材快照）、`createdAt: string`、`updatedAt: string`。
6.  **`daily_logs`**（鍵值為手機本地時區的 `YYYY-MM-DD`，不得使用 `Date.prototype.toISOString()` 取日期）：
    *   欄位：`date: string`、`activityId: string`、`activitySnapshot: { name, icon, cDelta, naLimit }`、`trainingNote: string`、`steps: number`、`singleDayOverride: { enabled: boolean, targetP: number, targetF: number, targetC: number, targetNa: number } | null`、`targetSnapshot: { weightKg, pbfPercent, bmr, goalDirection, useManualMacroOverride, baseP, baseF, baseC, dailyStepGoal, stepEatBackRatio, stepKcalTotal, stepEatBackKcal, stepEatBackC, targetP, targetF, targetC, targetNa, targetKcal, sourceLabel }`、`meals: Record<'breakfast' | 'lunch' | 'snack' | 'dinner' | 'supplement', LoggedMealItem[]>`、`updatedAt: string`。
    *   每筆 `LoggedMealItem`：`entryId: string`、`foodId: string`、`nameSnapshot: string`、`categorySnapshot: FoodCategory`、`unitSnapshot: FoodUnit`、`pPerUnit: number`、`fPerUnit: number`、`cPerUnit: number`、`naPerUnit: number`、`kcalOverridePerUnit: number | null`、`multiplier: number`。
7.  **`ai_config`**：
    *   `{ key: 'singleton', geminiApiKey: string, priorityMode: 'pro_first' | 'flash_first', cachedModels: DiscoveredModel[], modelsCachedAt: string | null }`。修改 `geminiApiKey` 時同時清空 `cachedModels` 並將 `modelsCachedAt` 設為 `null`。

### 4. 計算公式、捨入順序與日期快照狀態機

#### 4.1 身體組成、基準營養素與超額步數碳水回補

1.  **除脂體重與基礎代謝率（參考指標，不影響飲食目標）**：
    *   `LBM = weightKg * (1 - pbfPercent / 100)`（顯示到小數點後 1 位；代入 BMR 時使用未捨入值）
    *   `BMR = round(370 + 21.6 * LBM)`
2.  **基準三大營養素（`baseP`, `baseF`, `baseC`）**：
    *   四大方向倍率（`g / kg` 體重）：`bulk` `(2.0, 0.9, 3.2)`、`recomp` `(2.2, 0.65, 2.4)`、`maintain` `(1.8, 0.8, 2.6)`、`cut` `(2.2, 0.6, 1.9)`。
    *   `useManualMacroOverride === false`：`baseP = round(weightKg * pMult)`，F、C 同理。
    *   `useManualMacroOverride === true`：`baseP = round(manualBaseP)`，F、C 同理。
3.  **步數消耗與超額步數回補**：
    *   `stepKcalTotal = round(steps * weightKg * 0.0005)`
    *   `excessSteps = max(0, steps - dailyStepGoal)`
    *   `stepEatBackKcal = round(excessSteps * weightKg * 0.0005 * stepEatBackRatio)`
    *   `stepEatBackC = round(stepEatBackKcal / 4)`
4.  **當日目標三層優先順序**：
    *   **第 1 層：單日手動目標覆寫**（`singleDayOverride.enabled === true`）：使用手動輸入的整數 `targetP`、`targetF`、`targetC`，`targetNa = max(500, round(singleDayOverride.targetNa))`，`targetKcal = round(targetP * 4 + targetF * 9 + targetC * 4)`，`sourceLabel = "單日手動鎖定中"`。
    *   **第 2 層：全域手動基準克數**（`useManualMacroOverride === true`）與 **第 3 層：四大方向體重倍率**（預設）：兩者只差在 `baseP / baseF / baseC` 來源，之後皆加上當日活動與超額步數回補：
        *   `targetP = baseP`、`targetF = baseF`
        *   `targetC = max(0, round(baseC + act.cDelta + stepEatBackC))`
        *   `targetNa = max(500, round(act.naLimit))`
        *   `targetKcal = round(targetP * 4 + targetF * 9 + targetC * 4)`
5.  **`sourceLabel` 組字規則（第 2、3 層）**：`[基準名稱] + [活動名稱]([帶正負號的 cDelta]C)`，若 `stepEatBackC > 0` 再接 ` + 超額步數(+[stepEatBackC]C)`。基準名稱：第 2 層為 `手動基準`；第 3 層依方向為 `增肌` / `增肌減脂` / `維持體態` / `減脂`。`cDelta >= 0` 時前綴 `+`（例如 `+30`、`+0`），負值直接顯示（例如 `-50`）。範例：`增肌減脂 + 重訓日(+30C) + 超額步數(+53C)`、`手動基準 + 休息日(-50C)`。

#### 4.2 餐點倍率、酒類 `kcalOverride` 與加總捨入規則

1.  **倍率正規化與分類步進**：
    *   輸入或步進後的倍率一律正規化為小數點後 3 位且不小於 `0`。
    *   `調味醬料` 與 `辛香乾料`：新增時預設 `0.05`，步進 `±0.01`；其餘 5 類：預設 `1.0`，步進 `±0.25`。
    *   即時換算標籤：`100g` 顯示「倍率 × 100」公克、`100ml` 顯示「倍率 × 100」毫升（皆取到小數點後 1 位）；`顆/份` 顯示「倍率」份。
2.  **先浮點加總、後顯示捨入**：
    *   單筆原始值：`rawP = pPerUnit * mult`（F、C、Na 同理），`macroKcal = rawP * 4 + rawF * 9 + rawC * 4`。
    *   熱量：`kcalOverridePerUnit !== null` 時 `rawKcal = kcalOverridePerUnit * mult`，否則 `rawKcal = macroKcal`；非三大營養素熱量差額 `rawNonMacroKcal = max(0, rawKcal - macroKcal)`。
    *   餐次小計與全日總計：先以雙精度浮點數加總範圍內所有 `raw*` 值，最後才在 UI 與報告端捨入。單列與餐次小計的 `P / F / C` 顯示到小數點後 1 位；頂部總計、`Na` 與 `kcal` 顯示整數；`round(sumRawNonMacroKcal) > 0` 時附註含酒精/標示差額熱量。
    *   **捨入函式**：所有捨入（含 §4.1 的 `round`）在數值上加 `Number.EPSILON` 後再四捨五入，避免浮點表示誤差（例如 `2.9 × 1.5` 在浮點數中為 `4.3499…`，直接取 1 位小數會得 `4.3`，修正後為 `4.4`）。實作細節見 Detailed Implementation Plan 第 13 項。
    *   因單列先捨入顯示，畫面各列相加可能與總計差 `±1 kcal` 或 `±0.1 g`；總計以未捨入加總為準。

#### 4.3 延遲落盤與歷史快照凍結狀態轉換

*   **未記帳日期預覽（Lazy Materialization）**：切換至資料庫尚無紀錄的日期時不寫入 IndexedDB，只在記憶體依目前 `profile_settings` 與該星期 `weekly_schedule` 計算預覽。
*   **落盤觸發點**：該日首次新增餐點、修改步數、切換當日活動、編輯訓練備註或開啟單日覆寫時，建立並寫入 `daily_logs[date]` 快照。產生 AI 分析不是落盤觸發點。
*   **目前與未來日期連動、過去日期凍結**：使用者修改個人體重、方向倍率、手動基準、步數門檻/回補比例或週課表時，對所有 `date >= localToday` 且未開啟單日鎖定的已落盤紀錄重算 `targetSnapshot`（週課表變更只影響該星期對應的日期）；`date < localToday` 的紀錄不變。使用者在過去日期編輯步數或活動時，重算沿用該日 `targetSnapshot` 保存的體重與參數。

### 5. 78 筆預設食材重分類與酒類修正

`src/domain/seedData.ts` 在建置期以靜態 `import` 讀入 [seed_foods_78.json](../../egm_handoff/seed_foods_78.json)（Vite 會把內容打包進 JS，執行期不發出網路請求），保留全部 78 筆原始 `id` 與 `p / f / c / na / unit`，捨棄原 `kcal` 欄位，再以 `id → 新分類` 對照表與下列 4 項酒類 `kcalOverride` 轉換；原 JSON 檔不修改：

| 新分類名稱 | 筆數 | 預設倍率 / 步進 | 包含項目（共 78 筆） |
| :--- | :---: | :---: | :--- |
| `主食` | 11 | `1.0` / `±0.25` | 馬鈴薯、玉米、地瓜、糙米飯、白飯、熟義大利麵、出前一丁、手工拉麵、韓國烏龍泡麵、乾義大利麵、白吐司 |
| `蛋豆魚肉` | 11 | `1.0` / `±0.25` | 雞胸、雞腿、豬里肌、鮭魚、牛排、蛋、生魚片、生鮭魚、豆腐、炒蛋、毛豆（原主食移入） |
| `蔬果堅果` | 23 | `1.0` / `±0.25` | 藍莓、香蕉、蘋果、合桃、黃豆芽、花耶菜、菠菜、空心菜、地瓜葉、節瓜、蕃茄、小黃瓜、香菇、杏包菇、鴻喜菇、泡菜、小白菜、蔓越苺、海帶芽(乾)、油菜、金針菇、青江菜、高麗菜 |
| `超商與補給` | 6 | `1.0` / `±0.25` | 飯糰（原主食移入）、海南雞飯糰（原食品移入）、魚肉棒（原肉移入）、乳清（原飲品移入）、能量凝膠（原飲品移入）、希臘優格（原飲品移入） |
| `飲品與酒類` | 6 | `1.0` / `±0.25` | 豆漿、咖啡、紅酒（`kcalOverride: 85`）、啤酒（`kcalOverride: 43`）、清酒（`kcalOverride: 109`）、0醣啤酒（`kcalOverride: 29`） |
| `調味醬料` | 11 | `0.05` / `±0.01` | 油、料酒(花鵰)（`kcalOverride: null`，保留煮沸揮發後 `12.8 kcal`）、鹽、糖、味精、豆瓣醬、豆豉、醬油、老抽、蕃茄醬、醋 |
| `辛香乾料` | 10 | `0.05` / `±0.01` | 蔥、薑、蒜、辣椒（以上 4 項原蔬果移入）、黑胡椒、白胡椒、花椒、薑黃粉、辣椒粉、咖喱粉 |

### 6. 剪貼簿步數擷取、單欄報告與雲端 Gemini API 契約

1.  **Garmin 步數輸入與剪貼簿擷取**：
    *   主輸入框使用數字鍵盤（`inputmode="numeric"`）。
    *   點擊「貼上步數」時，在點擊事件內同步呼叫 `navigator.clipboard.readText()`。解析順序：先移除日期片段（如 `2026/12/02`、`12-02`）與時間片段（如 `21:35`、`21:35:10`），再移除千分位逗號（`8,432` → `8432`），最後取剩餘獨立整數中最後一個落在 `0..150000` 的值，並顯示 `已貼上 X 步`。權限遭拒或無有效數字時，聚焦輸入框並提示手動輸入。
2.  **單欄 1 / 3 / 7 天精簡文字報告**：
    *   報告結束日為頂層 `selectedDate`，區間為結束日往前共 `N` 天（`N = 1 | 3 | 7`）。
    *   標頭區：日期區間、目前體態方向、InBody 摘要（體重、體脂率、SMM、LBM、BMR）。
    *   統計區（3 / 7 天）：列出 `已記錄餐點天數：M / N 天`；`M > 0` 時，各營養素達成率為 `round(M 天攝取總和 / M 天目標總和 × 100)%`（目標總和為 `0` 時顯示 `—`），並列出 M 天平均攝取熱量與平均步數；`M = 0` 時只輸出 `區間內尚無餐點紀錄`。
    *   每日明細區：依日期列出活動、步數（含超額回補碳水）、攝取 vs 目標 `Kcal / P / F / C / Na`（含酒精差額附註）；1 天模式列出 5 餐食材與克數，3 / 7 天模式列出各餐小計與主要食材，輸入長度控制在約 1,500 Tokens 內。
3.  **雲端 Gemini API 呼叫與自動降級**：
    *   **模型探索**：`GET https://generativelanguage.googleapis.com/v1beta/models?pageSize=100`（標頭 `x-goog-api-key`）。只保留 `supportedGenerationMethods` 含 `generateContent`、名稱屬於 `gemini-<版本>-pro` 或 `gemini-<版本>-flash`（含 `-lite`、`-preview`、`-latest` 變體）的模型，並排除名稱含 `tts`、`image`、`vision`、`audio`、`live`、`thinking`、`embedding` 的變體。結果存入 `ai_config.cachedModels`。快取為空或超過 24 小時時，於分析或估算前自動先執行一次探索；修改金鑰時清空快取。
    *   **排序（`rankModels`）**：第一排序鍵為使用者模式下的等級順序（`Pro 優先`：`pro > flash > flash-lite`；`Flash 優先`：`flash > pro > flash-lite`），第二排序鍵為版本號由新到舊（如 `2.5 > 2.0 > 1.5`），第三排序鍵為穩定版優先於 `preview / exp`。
    *   **生成與降級**：`POST https://generativelanguage.googleapis.com/v1beta/{model.name}:generateContent`（`model.name` 已含 `models/` 前綴）。取排序前 3 名依序嘗試（`pro` 逾時 25 秒、其他 15 秒）；遇 HTTP `404`、`429`、`500`、`503` 或逾時改試下一個；遇 `401 / 403` 立即停止並顯示中文金鑰檢查提示。解析回應時略過 `thought: true` 的內容片段。
    *   **AI 食材營養估算**：使用排序後第一個 `flash` 等級模型，`generationConfig: { responseMimeType: "application/json", temperature: 0.1, maxOutputTokens: 1024 }`，不傳送 `thinkingConfig`。傳入 `{ foodName, weightBasis, unit }`；驗證回傳 `p / f / c / na` 皆為 `>= 0` 的有限數；`kcalOverride` 僅在為 `> 0` 的有限數時保留，`0`、`null` 或缺漏一律正規化為 `null`。驗證通過後填入表單，由使用者確認才寫入 `foods`。

### 7. JSON 備份匯出與單一交易匯入

*   **備份信封結構**：`{ app: "daily-meal-log-3", schemaVersion: 1, exportedAt: string, counts: { dailyLogs, foods, activities, templates }, data: { profile_settings, activities, weekly_schedule, foods, meal_templates, daily_logs } }`，不含 `ai_config` 與診斷紀錄。
*   **匯出流程（`src/ui/`）**：由 `db.ts` 取得 6 張業務表內容，`src/domain/backupValidator.ts` 組成信封後產生 `meal-log-backup-YYYY-MM-DD.json` 檔案物件。若裝置支援檔案分享，呼叫系統分享選單（避免 iOS 獨立視窗跳轉至純文字預覽畫面而無法返回）；使用者取消分享（`AbortError`）時直接返回，不退回下載、不更新備份時間；不支援檔案分享時退回 `<a download>` 下載。分享或下載成功後更新 `lastBackupAt = now`、`hasUnsavedChangesSinceBackup = false`。
*   **匯入流程**：以檔案選擇器（`accept=".json,application/json"`）讀取文字，先於記憶體完成 JSON 解析與驗證：`app === "daily-meal-log-3"`、`schemaVersion === 1`（其他版本直接拒絕並顯示中文錯誤）、欄位型別、日期格式、`naLimit >= 500`、`activities` 必含 `rest`、`weekly_schedule` 涵蓋 `1..7` 且每個 `activityId` 皆存在於 `activities`。通過後顯示摘要確認框（天數與食材數），確認後以單一跨 6 張業務表的 IndexedDB `readwrite` 交易清空並寫入；任一筆寫入失敗時整筆交易中止回滾，原有資料不被部分覆寫。完成後重設 `lastBackupAt = now`、`hasUnsavedChangesSinceBackup = false`。

## Alternatives Considered

### Alternative A: 跨平台原生打包（Flutter / React Native / Capacitor 雙平台產出 `.ipa` 與 `.apk`）

*   **Pros**: 具備付費開發者憑證時可呼叫原生 API（iOS HealthKit、Android Health Connect）背景讀取步數，並使用原生檔案系統儲存資料。
*   **Cons**: Windows 無法本機編譯與除錯 iOS；未購買每年 \$99 美元 Apple Developer 帳號時，免費個人憑證側載每 7 天過期，且 Apple 禁止免費個人描述檔掛載 `com.apple.developer.healthkit`。
*   **Reason for Rejection**: Rejected by author (Loafer, see [concepts_brief.md](../../concepts_brief.md)): 專案不購買 Apple 開發者帳號且於 Windows 開發；免費側載每 7 天須接電腦重簽，仍無法讀取 HealthKit 步數，建置維護成本最高卻換不到核心效益。

### Alternative B: 混合雙軌制（iOS 部署 PWA + Android 以 Capacitor 額外打包 `.apk`）

*   **Pros**: iPhone 不需重簽，Android 可透過 `.apk` 宣告 Health Connect 權限讀取步數。
*   **Cons**: 需同時維護 Web PWA 與 Android Gradle / SDK 兩套建置與側載更新流程；兩位使用者都看 Garmin 手錶，Android 端仍須設定 Garmin Connect 同步與系統權限。
*   **Reason for Rejection**: Rejected by author (Loafer, see [concepts_brief.md](../../concepts_brief.md)): 為省去每日輸入一次 4～5 位數步數而長期維護原生打包與跨機傳檔，維護負擔高於收益。

### Alternative C: 保留區網 LM Studio + Tailscale HTTPS 本地模型連線

*   **Pros**: 家用電腦開機時可免費呼叫本地開源模型分析，資料不經第三方雲端。
*   **Cons**: 公開 HTTPS 網域的 PWA 跨網域呼叫 `https://*.ts.net` 會觸發 CORS 預檢與 Android Chrome 私有網路存取限制；電腦休眠、Tailscale 未連線或 LM Studio 未開 CORS 時，行動端只得到模糊的連線失敗錯誤。
*   **Reason for Rejection**: Rejected by author (Loafer, see [concepts_brief.md](../../concepts_brief.md)): 日常分析已由「一鍵複製至 Gemini App」與「雲端 Gemini API」涵蓋，移除後可去掉跨域網路故障點與設定步驟。

### Alternative D: 將全日步數消耗熱量無門檻全額加回飲食目標

*   **Pros**: 算式直覺，每走一步都增加可攝取熱量。
*   **Cons**: 四大方向體重倍率已包含每日約 6,000～8,000 步的日常活動；有氧日 / 踢球日已透過活動 `ΔC` 增加碳水。全額加回會每日多算 250～300 kcal，且若未換算為碳水克數，`P×4 + F×9 + C×4` 會與目標總熱量不一致。
*   **Reason for Rejection**: Rejected by author (Loafer, see [concepts_brief.md](../../concepts_brief.md)): 改採「超過每日步數目標的超額步數才按可調比例（`0%–100%`）轉碳水與熱量回補」。

### Alternative E: 直接傳送本機 `.html` 檔或以 iOS 捷徑 `?steps=` 網址參數傳入步數

*   **Pros**: 本機 `.html` 不需靜態網頁託管；網址參數看似可由捷徑自動帶入數字。
*   **Cons**: 實測 iOS 點開本機 `.html` 會進入 QuickLook 唯讀預覽器，封鎖 JavaScript 與外部樣式；iOS 捷徑開啟 `https://.../?steps=8000` 會進入 Safari 一般分頁，其 IndexedDB 與主畫面 PWA 容器隔離，寫入的步數在主畫面 App 讀不到。
*   **Reason for Rejection**: 前期原型實測證實受 iOS 沙盒與 QuickLook 限制而不可行，改採固定網址 HTTPS PWA 搭配數字輸入與剪貼簿擷取。

### Alternative F: 將份量改為填寫公克數取代倍率，或維持原 7 分類與純三大營養素酒類公式

*   **Pros**: 直接填公克數免除除以 100 的心算；維持原 JSON 結構不需分類轉換。
*   **Cons**: 改填公克數不符合使用者在試算表輸入 `1.5`、`0.03` 倍率的習慣；維持原分類會保留僅 1 筆的「食品」類與預設 `100g` 的蔥薑蒜辣椒，且純 `P×4 + F×9 + C×4` 會讓紅酒、啤酒漏計 70%–85% 的酒精熱量。
*   **Reason for Rejection**: Rejected by author (Loafer, see [concepts_brief.md](../../concepts_brief.md)): 保留小數倍率輸入（搭配即時克數顯示與調味/辛香 `±0.01` 步進），採用重整後的 7 大分類與酒類 `kcalOverride`。

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **安全性與隱私（Security & Privacy）**：
    *   **零後端與金鑰隔離**：身體數值、飲食紀錄與 Gemini API Key 只存於手機本機。JSON 備份排除 `ai_config`（避免使用者透過通訊軟體傳送備份時外洩金鑰）；呼叫 Gemini API 一律以 `x-goog-api-key` 標頭傳遞金鑰，不將 `?key=` 拼入網址；診斷紀錄寫入前遮罩金鑰字串。
    *   **內容安全政策與防注入（CSP & XSS Prevention）**：正式建置產物 `dist/index.html` 含嚴格 CSP（`default-src 'self'; connect-src 'self' https://generativelanguage.googleapis.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'`），由 `vite.config.ts` 只在 `npm run build` 時注入，開發模式（`npm run dev`）不注入，以免阻擋 React Fast Refresh 的行內腳本。AI 回傳文字一律以純文字渲染，不使用 `dangerouslySetInnerHTML` 或 `innerHTML`。
*   **效能、儲存空間與配額（Performance, Storage & Token Quota）**：
    *   **本機儲存與啟動延遲**：78 筆種子食材（約 22 KB）加上每年 365 天快照紀錄（每天約 2–3 KB）每年約 1.2 MB，遠低於行動瀏覽器 IndexedDB 配額；Service Worker 預快取後，離線冷啟動首屏渲染目標 `< 200 ms`，7 天區間查詢 `< 15 ms`。
    *   **雲端 AI 配額**：模型清單快取 24 小時以減少重複探索；食材估算固定使用 `Flash` 等級模型，不消耗免費額度較低的 `Pro` 配額；3 / 7 天報告壓縮為餐次小計與主要食材，單次分析輸入約 1,500 Tokens。
*   **部署更新、離線快取與故障排除（Rollout, Offline Lifecycle & Recovery）**：
    *   **受控更新**：Service Worker 採 `registerType: 'prompt'`，偵測到新版本時顯示「發現新版本，點擊套用更新」提示條，使用者點擊後才套用並重新載入，避免記帳輸入中途被刷新。
    *   **無網址列環境的快取重置與錯誤診斷**：iOS 主畫面 PWA 沒有重新整理鍵，Windows 也無法連接 Safari Web Inspector，因此設定頁提供「清除快取並重新載入」（註銷 Service Worker 與 Cache Storage，保留 IndexedDB 資料；離線時停用）與「複製最近 50 筆錯誤紀錄」。
    *   **備份版本檢查**：備份信封與 IndexedDB 皆記錄整數 `schemaVersion`；第一版只接受 `schemaVersion === 1`，驗證失敗於記憶體階段即阻擋，寫入失敗由單一交易回滾。

--------------------------------------------------------------------------------

### Additional Resources

*   專案前期業務規則與原型實測限制紀錄：[EGM_CONTEXT_BRIEF.md](../../egm_handoff/EGM_CONTEXT_BRIEF.md)
*   原始 78 筆預設食材種子資料：[seed_foods_78.json](../../egm_handoff/seed_foods_78.json)
*   前期概念評估簡報：[concepts_brief.md](../../concepts_brief.md)

### Future Improvements

*   **InBody 歷史趨勢折線圖**：各日 `targetSnapshot` 已保存當日體重，未來可在不更動資料結構的前提下，新增體重、骨骼肌重（SMM）與體脂率（PBF）的跨月趨勢圖。
*   **自訂組合料理（Recipe / Combo）**：未來可將多筆食材（如自製醃雞胸含雞胸、醬油、油、蒜）打包為單一組合項目，選取時展開寫入餐次。

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### 分階段交付與檢核點（Phasing & Checkpoints）

實作依序分為 4 個增量階段，每個階段結束時皆須通過 `npm run typecheck`、`npm run build` 與當時已建立的自動化測試：

*   **Phase 1 — 建置殼層與純領域計算核心（檔案 1–16、20、21、26、27、28）**：完成 Vite + TypeScript 設定、入口 HTML 與圖示、全域樣式、只顯示 App 名稱與載入狀態的最小 `App.tsx` 殼層、`main.tsx`、78 筆種子轉換、全部營養/步數回補/酒類差額計算、日期與剪貼簿解析、報告組裝與備份驗證純函式，並通過 `tests/domain.test.ts`。
*   **Phase 2 — IndexedDB 持久化、診斷紀錄與雲端 Gemini 介面層（檔案 17、18、19、29）**：完成 `recompos_v3` 7 張資料表存取、首次種子寫入、目前/未來日期連動與過去日期凍結、單一交易匯入/匯出序列化、診斷紀錄與 Gemini 模型探索降級客戶端，並通過 `tests/storageAndAi.test.ts`。
*   **Phase 3 — 行動端 4 分頁介面（檔案 21 擴充、22–25）**：將 `App.tsx` 擴充為完整狀態持有與 4 分頁切換，完成 iOS 安裝提示橫幅、14 天備份橫幅、更新提示條、4 個分頁元件、分類步進抽屜與二次確認對話框。
*   **Phase 4 — 旅程測試、部署管線與說明文件（檔案 30–32）**：完成 `tests/uiJourneys.test.tsx`（CUJ 1–6）、GitHub Actions 測試與 GitHub Pages 部署設定及 `README.md`。

### Target Files to Create/Modify

以下路徑皆相對於專案儲存庫根目錄。不修改 `egm_handoff/EGM_CONTEXT_BRIEF.md` 與 `egm_handoff/seed_foods_78.json`。允許建立的檔案共 32 個；另外 `node_modules/**`、`dist/**`、`coverage/**`、`.vite/**` 為工具產生的目錄，列入 `.gitignore`，不提交：

#### 1. `.gitignore` (Create)

*   **Type / Scope**: Git 設定檔
*   **Proposed Changes**: 忽略 `node_modules/`、`dist/`、`coverage/`、`.vite/` 與 `.env*`。保留 `docs/`、`egm_handoff/`、`concepts_brief.md` 與 `package-lock.json`。

#### 2. `package.json` (Create)

*   **Type / Scope**: NPM 套件與腳本設定
*   **Proposed Changes**: 宣告相容版本範圍。執行期相依：`react@^19.0.0`、`react-dom@^19.0.0`。開發相依：`typescript@^5.7.0`、`vite@^6.0.0`、`@vitejs/plugin-react@^4.3.4`、`vite-plugin-pwa@^0.21.1`、`vitest@^3.0.0`、`@vitest/coverage-v8@^3.0.0`、`jsdom@^26.0.0`、`fake-indexeddb@^6.0.0`、`@testing-library/react@^16.1.0`、`@testing-library/jest-dom@^6.6.0`、`@types/react@^19.0.0`、`@types/react-dom@^19.0.0`、`eslint@^9.0.0`、`@eslint/js@^9.0.0`、`typescript-eslint@^8.0.0`。設定 `"type": "module"` 與 `"engines": { "node": ">=22.12.0" }`。腳本：`dev`（`vite`）、`build`（`vite build`）、`preview`（`vite preview`）、`typecheck`（`tsc --noEmit`）、`lint`（`eslint .`）、`test`（`vitest run`）、`test:coverage`（`vitest run --coverage`）。

#### 3. `package-lock.json` (Create)

*   **Type / Scope**: NPM 相依鎖定檔
*   **Proposed Changes**: 於 Phase 1 在 Windows 本機以 Node.js 22 執行 `npm install` 產生並提交，供 CI 的 `npm ci` 使用。不手動編輯。

#### 4. `tsconfig.json` (Create)

*   **Type / Scope**: TypeScript 編譯器設定
*   **Proposed Changes**: `compilerOptions` 設定 `strict: true`、`noUncheckedIndexedAccess: true`、`target: "ES2022"`、`module: "ESNext"`、`moduleResolution: "Bundler"`、`jsx: "react-jsx"`、`resolveJsonModule: true`、`noEmit: true`、`types: ["vite/client", "vite-plugin-pwa/react", "@testing-library/jest-dom"]`；`include: ["src", "tests", "vite.config.ts"]`。如此不需另建 `vite-env.d.ts`，即可解析 `virtual:pwa-register/react`、CSS 匯入、JSON 匯入與測試斷言型別。

#### 5. `vite.config.ts` (Create)

*   **Type / Scope**: 建置、PWA Service Worker 與 Vitest 測試設定
*   **Proposed Changes**:
    *   `base: './'`。
    *   外掛一：`@vitejs/plugin-react`。
    *   外掛二：同檔內嵌的行內外掛 `{ name: 'html-csp', apply: 'build', transformIndexHtml }`，在 `<head>` 開頭插入 Non-Functional Requirements 所列 CSP 的 `<meta http-equiv="Content-Security-Policy">`；開發模式不執行。
    *   外掛三：`VitePWA({ registerType: 'prompt', injectRegister: false, workbox: { globPatterns: ['**/*.{js,css,html,png,webmanifest}'] }, manifest: { name: '每日餐單記錄 3.0', short_name: '餐單記錄', start_url: './', scope: './', display: 'standalone', orientation: 'portrait', theme_color: '#2E7D32', background_color: '#FFFFFF', icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] } })`。
    *   `test: { environment: 'jsdom', setupFiles: ['tests/setup.ts'], coverage: { provider: 'v8', include: ['src/domain/**', 'src/storage/**', 'src/ai/**'] } }`。

#### 6. `eslint.config.js` (Create)

*   **Type / Scope**: 靜態分析與模組邊界檢查
*   **Proposed Changes**: ESLint v9 平面設定，套用 `@eslint/js` 建議規則與 `typescript-eslint` 建議規則；忽略 `dist/`、`coverage/`。針對 `src/domain/**` 設定 `no-restricted-imports`，禁止匯入 `src/ui/**`、`src/storage/**`、`src/ai/**`；針對 `src/storage/**` 與 `src/ai/**` 禁止匯入 `src/ui/**`。

#### 7. `index.html` (Create)

*   **Type / Scope**: PWA 入口 HTML
*   **Proposed Changes**: `lang="zh-Hant"`；`<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`；iOS 主畫面標籤（`apple-mobile-web-app-capable`、`apple-mobile-web-app-title` 為「餐單記錄」、`<link rel="apple-touch-icon" href="apple-touch-icon.png">`）；`<div id="root">` 與 `<script type="module" src="/src/main.tsx">`。不寫入 CSP（由第 5 項於建置時注入）。

#### 8. `public/icons/icon-192.png` (Create)

*   **Type / Scope**: PWA 安裝圖示（192×192 PNG）
*   **Proposed Changes**: 純色背景 `#2E7D32`、置中白色「餐」字的 192×192 PNG，供 Android Chrome 安裝清單使用。

#### 9. `public/icons/icon-512.png` (Create)

*   **Type / Scope**: PWA 安裝與啟動畫面圖示（512×512 PNG）
*   **Proposed Changes**: 與第 8 項相同設計的 512×512 PNG，「餐」字位於中央 80% 安全區內，以符合 `maskable` 裁切。

#### 10. `public/apple-touch-icon.png` (Create)

*   **Type / Scope**: iOS 主畫面圖示（180×180 PNG）
*   **Proposed Changes**: 與第 8 項相同設計的 180×180 PNG（iOS 主畫面不支援 SVG 圖示）。

#### 11. `src/domain/types.ts` (Create)

*   **Type / Scope**: 領域型別契約
*   **Proposed Changes**: 定義 `FoodCategory`（7 類）、`FoodUnit`（`100g | 100ml | 顆/份`）、`WeightBasis`、`GoalDirection`、`MealSlotId`、`ProfileSettings`、`Activity`、`WeeklyScheduleEntry`、`FoodItem`（`kcalOverride: number | null`）、`LoggedMealItem`、`DailyTargetSnapshot`、`SingleDayOverride`、`DailyLog`（不含 AI 分析欄位）、`MealTemplate`、`DiscoveredModel`（`name`, `displayName`, `tier: 'pro' | 'flash' | 'flash-lite'`, `version: number`, `isStable: boolean`）、`AiConfig`、`AiAnalysisResult`（`endDate`, `rangeDays`, `model`, `text`, `notice`, `createdAt`）、`DiagnosticLogEntry`、`BackupEnvelopeV1`，欄位與 Technical Plan §3、§7 一致。

#### 12. `src/domain/seedData.ts` (Create)

*   **Type / Scope**: 種子資料轉換模組
*   **Proposed Changes**: 以 `import rawSeeds from '../../egm_handoff/seed_foods_78.json'` 讀入原始資料，匯出：
    *   `SEED_FOODS: FoodItem[]`：依 Technical Plan §5 的 `id → category` 對照表轉換 78 筆，保留原 `id / name / unit / p / f / c / na`，捨棄 `kcal`，設定 `weightBasis: null`、`isSeed: true`，並對 `飲品_紅酒 / 飲品_啤酒 / 飲品_清酒 / 飲品_0醣啤酒` 設定 `kcalOverride` 為 `85 / 43 / 109 / 29`，其餘為 `null`。模組載入時檢查轉換後恰為 78 筆，否則丟出錯誤。
    *   `DEFAULT_ACTIVITIES`：Technical Plan §3 的 4 項預設活動（`isDefault: true`）。
    *   `DEFAULT_WEEKLY_SCHEDULE`：週一 `weight`、週二 `weight`、週三 `cardio`、週四 `weight`、週五 `weight`、週六 `soccer`、週日 `rest`，`trainingNote: ''`。
    *   `GOAL_MULTIPLIERS`：四大方向倍率表；`GOAL_LABELS`：`增肌 / 增肌減脂 / 維持體態 / 減脂`。
    *   `createDefaultProfile(nowIso)`：回傳 §3 所列預設值的 `ProfileSettings`，`lastBackupAt = nowIso`、`hasUnsavedChangesSinceBackup = false`。

#### 13. `src/domain/calculations.ts` (Create)

*   **Type / Scope**: 純領域數學模組
*   **Proposed Changes**: 匯出純函式：
    *   `roundTo(value, digits)`：`Math.round((value + Number.EPSILON) * 10^digits) / 10^digits`；`formatOneDecimal(value)` 回傳 `roundTo(value, 1).toFixed(1)`；整數捨入為 `roundTo(value, 0)`。所有捨入皆使用此函式。
    *   `computeLbmAndBmr(profile)`、`computeBaseMacros(profile)`、`computeStepMetrics(steps, weightKg, dailyStepGoal, stepEatBackRatio)`。
    *   `resolveDailyTargets(profile, activity, steps, singleDayOverride)`：依 §4.1 三層優先序回傳 `DailyTargetSnapshot`（含 `sourceLabel`，組字規則見 §4.1 第 5 點）。
    *   `buildOverridePrefill(snapshot)`：回傳開啟單日鎖定時預填的 `{ targetP, targetF, targetC, targetNa }`。
    *   `normalizeMultiplier(value)`：`max(0, roundTo(value, 3))`；`getDefaultMultiplierAndStep(category)`：調味醬料 / 辛香乾料回傳 `{ 0.05, 0.01 }`，其他 `{ 1.0, 0.25 }`；`formatEquivalentAmount(multiplier, unit)`。
    *   `computeItemNutrition(item)`：回傳 `raw*` 值與 `rawNonMacroKcal`；`sumMealsNutrition(items)`：先加總 `raw*` 再提供顯示用捨入值。
    *   `createDailyLogSnapshot(date, profile, activity, scheduleNote)`：建立新的 `DailyLog`。
    *   `shouldRecalculateOnSettingsChange(log, localToday)`：`log.date >= localToday && !log.singleDayOverride?.enabled`。
    *   `reassignScheduleOnActivityDelete(schedule, deletedActivityId)`：回傳改派為 `rest` 後的週課表。
    *   `cloneMealsWithNewEntryIds(meals, idFactory)`：複製前一日或載入範本時使用。

#### 14. `src/domain/dateAndParsers.ts` (Create)

*   **Type / Scope**: 本地時區日曆與字串解析
*   **Proposed Changes**: 匯出：
    *   `getLocalDateString(date?)`：以本地 `getFullYear / getMonth / getDate` 組合 `YYYY-MM-DD`。
    *   `shiftLocalDate(ymd, deltaDays)`、`getIsoWeekday(ymd)`（回傳 `1..7`）、`getTrailingDateRange(endYmd, days)`。
    *   `parseStepCountFromClipboard(rawText)`：依序 (1) 移除 `\d{4}[/-]\d{1,2}[/-]\d{1,2}` 與 `\d{1,2}[/-]\d{1,2}` 日期片段；(2) 移除 `\d{1,2}:\d{2}(:\d{2})?` 時間片段；(3) 移除位於數字之間、後接 3 位數字的千分位逗號；(4) 以 `\d+` 取出整數，回傳最後一個落在 `0..150000` 的值，無則回傳 `null`。
    *   `redactSecrets(text)`：將符合 Google API Key 樣式（`AIza` 開頭、其後至少 20 個英數字、`_` 或 `-`）的字串替換為 `[REDACTED_KEY]`。

#### 15. `src/domain/reportBuilder.ts` (Create)

*   **Type / Scope**: 單欄精簡報告產生器
*   **Proposed Changes**: 匯出 `buildConciseReport({ endDate, rangeDays, profile, logsByDate })`：依 Technical Plan §6.2 輸出純文字報告，未落盤或無餐點的日期不計入 `M`，`M = 0` 時只輸出 `區間內尚無餐點紀錄`，達成率依 §6.2 公式計算，目標總和為 `0` 時顯示 `—`。匯出 `buildGeminiCoachingPrompt(reportText)`：包裝教練指令，要求以繁體中文針對達成率、鈉攝取與訓練日碳水配置提出具體建議。

#### 16. `src/domain/backupValidator.ts` (Create)

*   **Type / Scope**: 備份信封組裝與驗證
*   **Proposed Changes**: 匯出 `buildBackupEnvelope(stores, nowIso)` 與 `validateBackupPayload(rawText)`。驗證規則依 Technical Plan §7（`app`、`schemaVersion === 1`、欄位型別、日期格式、`naLimit >= 500`、`rest` 存在、週課表 `1..7` 參照有效），通過時回傳強型別資料與筆數摘要，失敗時回傳中文錯誤訊息。不實作版本遷移。

#### 17. `src/storage/db.ts` (Create)

*   **Type / Scope**: IndexedDB 儲存庫
*   **Proposed Changes**: 匯出以下函式，只做資料讀寫，不呼叫 DOM 或分享 API：
    *   連線與種子：`openRecompDb()`（建立 7 張 Object Store 並綁定 `onversionchange` 關閉連線）、`ensureSeeded(nowIso)`（只在 `profile_settings` 不存在時寫入預設個人設定、`SEED_FOODS`、`DEFAULT_ACTIVITIES`、`DEFAULT_WEEKLY_SCHEDULE`）、`resetDefaultSeedFoods()`（依 `id` 覆寫 78 筆預設食材，保留 `isSeed: false`）。
    *   個人設定：`getProfile()`、`saveProfile(profile)`。
    *   活動：`listActivities()`、`saveActivity(activity)`、`deleteActivity(activityId, localToday)`（`rest` 拒絕刪除；在單一交易中刪除活動、以 `reassignScheduleOnActivityDelete` 改派週課表，並將使用該活動、未鎖定且 `date >= localToday` 的紀錄改為 `rest` 並重算）。
    *   週課表：`getWeeklySchedule()`、`saveWeeklyScheduleEntry(entry)`。
    *   食材：`listFoods()`、`saveFood(food)`、`deleteFood(foodId)`。
    *   範本：`listTemplates()`、`saveTemplate(template)`、`deleteTemplate(templateId)`。
    *   每日紀錄：`getDailyLog(date)`、`getDailyLogsInRange(startDate, endDate)`、`saveDailyLog(log)`、`recalculateLogsFromDate(localToday, profile, activities, schedule)`（對符合 `shouldRecalculateOnSettingsChange` 的紀錄重算）。
    *   AI 設定：`getAiConfig()`、`saveAiConfig(config)`。
    *   備份：`exportAllBusinessStores()`（回傳 6 張業務表內容）、`importBackupAtomically(validatedData)`（單一跨 6 表 `readwrite` 交易清空並寫入，失敗回滾）、`markBackupCompleted(nowIso)`。
    *   所有業務資料寫入函式同時將 `hasUnsavedChangesSinceBackup` 設為 `true`。

#### 18. `src/storage/diagnostics.ts` (Create)

*   **Type / Scope**: 錯誤診斷紀錄
*   **Proposed Changes**: 匯出 `appendDiagnosticLog(scope, message)`、`getDiagnosticReport()`、`clearDiagnosticLogs()`。以記憶體陣列保存最近 50 筆 `{ timestamp, scope, message }`（超過時移除最舊一筆），訊息先經 `redactSecrets` 遮罩；每次寫入以 `try/catch` 同步存入 `localStorage` 鍵 `dml3_diag_logs`，模組載入時讀回。`localStorage` 不可用時只保留記憶體紀錄。

#### 19. `src/ai/geminiClient.ts` (Create)

*   **Type / Scope**: 雲端 Gemini API 介面層
*   **Proposed Changes**: 匯出：
    *   `discoverAvailableModels(apiKey)`：依 Technical Plan §6.3 呼叫模型清單並過濾，回傳 `DiscoveredModel[]`（含 `tier`、`version`、`isStable`）。
    *   `rankModels(models, priorityMode)`：依 §6.3 三個排序鍵排序。
    *   `ensureFreshModels(config, nowIso)`：快取為空或超過 24 小時時呼叫探索，回傳 `{ models, updatedConfig }`，由 UI 層呼叫 `saveAiConfig` 保存。
    *   `generateDietAnalysis(config, prompt)`：取排序前 3 名依序嘗試，套用逾時與降級規則，回傳 `{ text, model, notice }`（`notice` 為中文降級提示或 `null`）；`401 / 403` 時丟出含中文金鑰檢查提示的錯誤。
    *   `estimateFoodMacrosWithFlash(config, { foodName, weightBasis, unit })`：依 §6.3 設定呼叫並驗證、正規化 `kcalOverride`，回傳 `{ p, f, c, na, kcalOverride }`。
    *   回應解析略過 `thought: true` 片段；錯誤經 `appendDiagnosticLog` 記錄（不含金鑰）。

#### 20. `src/ui/styles/global.css` (Create)

*   **Type / Scope**: 全域樣式表
*   **Proposed Changes**: 定義色彩、字體與間距 CSS 變數（主色 `#2E7D32`）；統一 iOS WebKit 與 Android Blink 表單外觀（移除預設內陰影與圓角差異，`input / select / textarea / button` 字級 `16px`）；頂部與底部導覽列套用 `env(safe-area-inset-top/bottom)`；進度條、底部抽屜、對話框、橫幅與 Toast 樣式。

#### 21. `src/ui/App.tsx` (Create)

*   **Type / Scope**: React 根元件與狀態持有者
*   **Proposed Changes**: Phase 1 為只顯示 App 名稱與「載入中」的殼層。Phase 3 擴充為：啟動時呼叫 `openRecompDb`、`ensureSeeded` 並嘗試 `navigator.storage?.persist?.()`；持有 Technical Plan §1 所列業務狀態與 `selectedDate`（預設 `localToday`），以 1 層 Props 與寫入回呼傳給 4 個分頁；底部 4 分頁切換；iOS 非獨立模式橫幅；14 天備份提醒橫幅；以 `virtual:pwa-register/react` 的 `useRegisterSW` 顯示更新提示條；全域 Toast。最近一次 AI 分析結果保存於狀態，並寫入 `localStorage` 鍵 `dml3_last_ai_analysis`（啟動時讀回）。

#### 22. `src/ui/tabs/TodayLogTab.tsx` (Create)

*   **Type / Scope**: Tab 1「今日記錄」
*   **Proposed Changes**: 實作 Technical Plan §2 Tab 1 的全部區塊與規則：日期切換列（更新 `selectedDate`）、目標與攝取摘要卡（`sourceLabel`、酒類差額附註、單日鎖定編輯彈窗並以 `buildOverridePrefill` 預填）、活動切換與備註（已刪除活動的歷史紀錄以 `activitySnapshot` 顯示為唯讀選項）、步數卡（剪貼簿貼上使用 `parseStepCountFromClipboard`）、5 餐卡片、新增/編輯餐點底部抽屜（分類步進與即時克數）、`複製前一日餐單` / `餐單範本` / `清空當日餐單`（作用於 `selectedDate`，當日已有餐點時二次確認，複製與載入使用 `cloneMealsWithNewEntryIds`）。未落盤日期依 §4.3 只在記憶體預覽。

#### 23. `src/ui/tabs/FoodDatabaseTab.tsx` (Create)

*   **Type / Scope**: Tab 2「食材庫」
*   **Proposed Changes**: 關鍵字搜尋、7 大分類篩選晶片、食材列表（單位、營養素、計算熱量或 `kcalOverride` 標記）、新增/編輯抽屜表單（四選一 `weightBasis` 後才可按「AI 自動估算」，結果預填待確認）、刪除確認對話框。

#### 24. `src/ui/tabs/ReportAndAiTab.tsx` (Create)

*   **Type / Scope**: Tab 3「報告與 AI」
*   **Proposed Changes**: 標題列顯示結束日 `selectedDate` 與「昨日 / 今日」切換鈕；`1 / 3 / 7 天` 切換；以 `buildConciseReport` 產生預覽；`方式 1：一鍵複製精簡報告`（`navigator.clipboard.writeText`，失敗時選取預覽文字並提示手動複製）；`方式 2：App 內直接產生分析`（離線或未設金鑰時停用並說明原因；先 `ensureFreshModels` 再 `generateDietAnalysis`，顯示載入狀態、中文降級提示與實際使用模型，結果以純文字顯示並交由 `App.tsx` 保存）。

#### 25. `src/ui/tabs/PlanAndSettingsTab.tsx` (Create)

*   **Type / Scope**: Tab 4「計畫與設定」
*   **Proposed Changes**: 實作 Technical Plan §2 Tab 4 的全部區塊與規則：個人與 InBody 表單（顯示 `LBM`、`BMR`，儲存後呼叫 `recalculateLogsFromDate`）、方向與全域手動基準克數、步數目標與回補比例、活動 CRUD（`naLimit >= 500`、`rest` 不可刪除）、週課表編輯器、Gemini 設定（金鑰遮罩輸入、修改金鑰時清空模型快取、`Pro / Flash` 優先、一鍵偵測模型、分步設定說明：免金鑰使用 Gemini App 與申請 Google AI Studio 金鑰）。備份區：匯出依 §7 流程呼叫系統分享（處理 `AbortError`）或下載後 `markBackupCompleted`；匯入以 `validateBackupPayload` 驗證、顯示摘要確認、`importBackupAtomically`；「還原預設 78 項食材」二次確認後呼叫 `resetDefaultSeedFoods`。維護區：版本號、檢查更新、「清除快取並重新載入」（離線停用）、「複製最近 50 筆錯誤紀錄」（`getDiagnosticReport`）。

#### 26. `src/main.tsx` (Create)

*   **Type / Scope**: 瀏覽器啟動掛載點
*   **Proposed Changes**: 匯入 `src/ui/styles/global.css`；註冊 `window` 的 `error` 與 `unhandledrejection` 事件，呼叫 `appendDiagnosticLog`；以 `createRoot` 掛載 `<App />`。

#### 27. `tests/setup.ts` (Create)

*   **Type / Scope**: 測試環境初始化
*   **Proposed Changes**: 載入 `fake-indexeddb/auto` 與 `@testing-library/jest-dom/vitest`；提供可控的 `navigator.clipboard`、`navigator.canShare / share`、`navigator.onLine`、`window.matchMedia` 與 `localStorage` 模擬，並於每個測試後重設 IndexedDB 與模擬狀態。

#### 28. `tests/domain.test.ts` (Create)

*   **Type / Scope**: 領域核心單元測試
*   **Proposed Changes**: 驗證：(1) `SEED_FOODS` 共 78 筆、7 分類筆數 `11/11/23/6/6/11/10`、4 項酒類 `kcalOverride`、全部 `weightBasis: null`；預設活動與週課表符合 §3。(2) `BMR`、四大方向倍率、超額步數回補（未達標為 `0`、超額按比例換算）、三層優先序與 `sourceLabel`（含 `手動基準`、負數 `cDelta`、回補為 `0` 時省略）、單日鎖定預填。(3) `normalizeMultiplier(0.3 - 0.25) === 0.05`、分類步進預設值、`formatOneDecimal(2.9 * 1.5) === '4.4'`、CUJ 2 紅酒 `128 kcal` 與差額 `110 kcal`。(4) UTC+8 凌晨 `00:30` 的 `getLocalDateString` 為當地日期；`parseStepCountFromClipboard('2026/12/02 8,432 步') === 8432`、`('8,432 步 21:35') === 8432`。(5) 7 天報告排除空白日、`M = 0` 輸出 `區間內尚無餐點紀錄`、達成率公式。(6) `validateBackupPayload` 拒絕錯誤 `app`、`schemaVersion !== 1`、`naLimit < 500`、缺少 `rest`、週課表參照不存在的活動。(7) `reassignScheduleOnActivityDelete`、`shouldRecalculateOnSettingsChange` 與 `cloneMealsWithNewEntryIds` 行為。

#### 29. `tests/storageAndAi.test.ts` (Create)

*   **Type / Scope**: IndexedDB、診斷紀錄與 Gemini 介面整合測試
*   **Proposed Changes**: 驗證：(1) `ensureSeeded` 首次寫入預設資料，再次呼叫不覆蓋已編輯食材；`resetDefaultSeedFoods` 覆寫 78 筆預設並保留自建食材。(2) 查詢未落盤日期不產生寫入。(3) 修改體重後，`date >= localToday` 未鎖定紀錄重算、鎖定紀錄與過去日期不變；刪除自訂活動時週課表改派 `rest`，`rest` 不可刪除。(4) `exportAllBusinessStores` 不含 `ai_config`；`importBackupAtomically` 中途失敗時原資料保持不變。(5) `diagnostics.ts` 最多保留 50 筆、遮罩金鑰、`localStorage` 拋錯時仍可寫入記憶體。(6) 以模擬 `fetch` 驗證：模型過濾排除 `tts / image / audio / embedding`；`rankModels` 在兩種模式下的順序；`429` 與 `404` 時降級並回傳中文降級提示；`401` 立即停止；`estimateFoodMacrosWithFlash` 使用 `maxOutputTokens: 1024`、略過 `thought: true` 片段、將 `kcalOverride: 0` 正規化為 `null`；請求網址為 `/v1beta/{model.name}:generateContent` 且金鑰只在標頭。

#### 30. `tests/uiJourneys.test.tsx` (Create)

*   **Type / Scope**: 關鍵使用者旅程元件整合測試
*   **Proposed Changes**: 以 Testing Library 驗證：(1) CUJ 1：iOS 非獨立模式顯示安裝提示橫幅，初始化後顯示預設資料。(2) CUJ 2：新增雞胸 `1.5`（顯示 `F 4.4g`）、鹽預設 `0.05` 經兩次 `-0.01` 變 `0.03`、紅酒 `1.5` 顯示 `128 kcal` 與差額標註。(3) CUJ 3：輸入 `14000` 步後目標碳水 `251g` 與 `sourceLabel`；開啟單日鎖定預填後改 `C = 180`，再改步數目標不變。(4) CUJ 4：當日已有餐點時「載入範本」與「清空當日餐單」顯示二次確認，確認後步數不變。(5) CUJ 5：切換 7 天報告顯示 `已記錄 5 / 7 天` 並執行一鍵複製；切到「昨日」後結束日改變。(6) CUJ 6：選擇 `包裝標示` 後 AI 估算預填（模擬 `fetch`）；14 天備份橫幅顯示；匯出時使用者取消分享不更新 `lastBackupAt`；匯入有效檔案顯示摘要並還原。

#### 31. `.github/workflows/deploy-pwa.yml` (Create)

*   **Type / Scope**: GitHub Actions 測試與 GitHub Pages 部署
*   **Proposed Changes**: 觸發條件為推送至 `main` 分支與手動執行（`workflow_dispatch`）。`permissions: { contents: read, pages: write, id-token: write }`；`concurrency: { group: 'pages', cancel-in-progress: true }`。`build` 工作：`actions/checkout@v4`、`actions/setup-node@v4`（`node-version: '22'`、`cache: 'npm'`）、`npm ci`、`npm run typecheck`、`npm run lint`、`npm test`、`npm run build`、`actions/configure-pages@v5`、`actions/upload-pages-artifact@v3`（`path: dist`）。`deploy` 工作：`needs: build`、`environment: github-pages`、`actions/deploy-pages@v4`。

#### 32. `README.md` (Create)

*   **Type / Scope**: 建置、部署與手機安裝說明
*   **Proposed Changes**: 說明 Windows 本機安裝 Node.js 22 與開發/測試/建置指令；GitHub Pages 啟用步驟（Settings → Pages → Source 選 GitHub Actions）與 Cloudflare Pages 替代設定（建置指令 `npm run build`、輸出目錄 `dist`）；iPhone Safari「加入主畫面」與 Android Chrome「安裝應用程式」分步操作說明；手機端備份與還原步驟。

### Verification Plan

*   **Compilation/Build**: `npm run typecheck` 與 `npm run build` 零錯誤；檢查 `dist/index.html` 含 CSP `<meta>`、`dist/` 內不含任何外部 CDN 網址；`npm run dev` 啟動後頁面可正常顯示（未注入 CSP）。
*   **Unit Tests**: `npm test` 執行 `tests/domain.test.ts`、`tests/storageAndAi.test.ts`、`tests/uiJourneys.test.tsx`，全部通過。
*   **Static Analysis & Linting**: `npm run lint` 零錯誤，無模組邊界違規。
*   **Test Coverage Requirement**: `npm run test:coverage`：`src/domain/**` 分支覆蓋率 `>= 90%`；`src/domain/**`、`src/storage/**`、`src/ai/**` 合併計算的行覆蓋率 `>= 85%`。
*   **E2E/Integration**: `tests/uiJourneys.test.tsx` 涵蓋 CUJ 1–6；建置後以 `npm run preview` 搭配瀏覽器離線模式，驗證重新整理後仍可載入 4 個分頁、新增餐點、切換日期與產生純文字報告；部署後於 iPhone 與 Android 實機完成主畫面安裝與飛航模式開啟驗證。

--------------------------------------------------------------------------------

*Drafted with EGM*
