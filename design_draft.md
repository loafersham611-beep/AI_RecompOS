# 每日餐單記錄 3.0（Daily Meal Log 3.0）

*   **Author:** Loafer
*   **Status:** Draft
*   **Date:** 2026-12-02

--------------------------------------------------------------------------------

## Overview

「每日餐單記錄 3.0」是一款專為手機單手操作設計的個人飲食營養、運動課表、Garmin 步數與 InBody 身體組成追蹤應用程式。本系統將原本維護於 Google 試算表的飲食計算表，重寫為單一程式碼庫的永久離線優先網頁應用程式（Permanent HTTPS Offline-First PWA）。

*   **服務對象與使用情境**：由兩位獨立使用者分別於各自的手機上使用（1 台 iPhone、1 台 Android，兩人皆配戴 Garmin 手錶）。每支手機皆為單一使用者的獨立本機環境，資料完全保存在各自手機內，不架設雲端帳號資料庫，也不做單機多人切換或電腦端雙向同步。
*   **核心價值與影響**：解決手機操作試算表欄位擁擠、離線無法開啟、iPhone 本機網頁失效與免費側載每 7 天過期的問題，讓使用者能在 20 秒內完成一餐的份量倍率記錄，即時掌握蛋白質（`P`）、脂肪（`F`）、碳水化合物（`C`）、鈉（`Na`）、含酒精實際熱量與超額步數碳水回補目標，並以單鍵複製文字或呼叫雲端 Gemini API 取得飲食調整建議。
*   **資源成本與交付階段**：開發與建置皆在 Windows 環境完成；靜態網頁託管費用為每月 \$0 美元（GitHub Pages 或 Cloudflare Pages），無須支付每年 \$99 美元 Apple 開發者年費；雲端 AI 可選擇 \$0 免金鑰複製至 Gemini App 或使用 Google AI Studio 免費/付費金鑰。實作切分為 4 個可獨立驗證的階段（領域計算核心 → 本機儲存與備份 → 行動端 4 分頁介面 → 雲端 Gemini 串接與 PWA 離線封裝）。
*   **成功檢核標準（Metrics & Exams）**：
    1. **期中檢核**：領域計算單元測試 100% 通過（涵蓋 BMR、四大方向倍率、超額步數碳水回補、酒類 `kcalOverride` 熱量對帳與 78 筆重分類種子資料載入），且無網路狀態下可完整新增餐點與匯出備份檔。
    2. **最終驗收**：於 iPhone（Safari 加入主畫面）與 Android（Chrome 安裝應用程式）實機驗證雙平台畫面一致、輸入框點擊不發生自動放大跳動、重開機與飛航模式下歷史資料零遺失，且 1 / 3 / 7 天報告數字與明細加總完全吻合。

## The Problem

### 現有做法與限制（State of the Art）

目前個人飲食與訓練營養追蹤依賴「Google 試算表」搭配前期測試過的單頁網頁原型（詳見 [EGM_CONTEXT_BRIEF.md](file:///C:/Users/shamc/Documents/Gemini/EGM_Projects/AI_RecompOS/egm_handoff/EGM_CONTEXT_BRIEF.md)），在實機日常使用中遭遇四類結構性障礙：

1.  **iPhone 與 Android 安裝及跨平台限制**：
    *   在 iPhone 直接點開下載的本機 `.html` 檔時，iOS 系統強制以 QuickLook 唯讀預覽器開啟，封鎖所有 JavaScript 執行與外部樣式表，導致按鈕完全失效。
    *   若改採跨平台原生框架打包 iOS `.ipa`，Windows 電腦無法本機編譯與除錯 iOS；且在未購買每年 \$99 美元 Apple Developer 帳號的情況下，免費個人憑證透過 AltStore / Sideloadly 側載每 7 天就會過期失效，同時 Apple 官方禁止免費個人描述檔啟用 `HealthKit` 權限，依然無法自動讀取健康步數。
2.  **試算表移植手機的操作與分類摩擦**：
    *   在 375px–390px 寬的手機螢幕上塞入雙層下拉選單、5 餐明細、課表與報告，導致觸控目標過小且頁面過長。
    *   原 [seed_foods_78.json](file:///C:/Users/shamc/Documents/Gemini/EGM_Projects/AI_RecompOS/egm_handoff/seed_foods_78.json) 中，「食品」類僅有 `海南雞飯糰` 1 筆孤立項目，辛香料 `蔥 / 薑 / 蒜 / 辣椒` 混在預設 `100g` 的「蔬果」類；而「調味 / 乾香料」（如每 `100g` 含鈉 `38,758 mg` 的鹽）若套用固定 `±0.25` 按鈕，誤按一下即暴增 `25g`（`+9,690 mg` 鈉）。
3.  **營養與能量計算邏輯缺口**：
    *   酒類（紅酒、啤酒、清酒、0醣啤酒）原本僅以 `P×4 + F×9 + C×4` 計算，漏計酒精本身熱量（如 `100g` 紅酒僅算成 `12 kcal` 而非實際約 `85 kcal`）；部分種子靜態 `kcal` 欄位亦與公式存在小數捨入落差。
    *   使用者希望將每日 Garmin 手錶多走的步數消耗自動回補至當日可攝取熱量，但若未扣除日常基礎步數門檻或未同步轉為目標碳水克數，會造成熱量重複計算及三大營養素與總熱量算式脫鉤。
4.  **歷史紀錄脆弱與 AI 呼叫報錯**：
    *   修改體重、課表或編輯/刪除食材若直接連動舊紀錄，會事後竄改過去數週的歷史報告；iOS 主畫面 PWA 與 Safari 分頁資料庫隔離、刪除桌面圖示或清除網站資料亦可能導致本機紀錄清空。
    *   雲端 Gemini API 若寫死單一模型名稱（如 `gemini-2.5-pro`），免費金鑰或特定區域會直接回傳 `404` 或 `429` 配額錯誤。

### 新方案解決思路（New Approach）

採用單一 TypeScript + 本地編譯打包 CSS 的**永久 HTTPS 離線優先 PWA**，部署於永久靜態 HTTPS 空間並由 Service Worker 快取所有資源與重整後 7 大分類 78 筆預設食材：
*   iPhone 與 Android 皆透過瀏覽器「加入主畫面 / 安裝應用程式」取得獨立全螢幕圖示，零年費、免每 7 天重簽且離線可用。
*   引入「分類差異化步進（調味料 `±0.01`）+ 即時克數顯示」、「酒類 `kcalOverride` 熱量修正」與「超額步數按比例自動轉碳水回補公式」，消除所有計算誤差。
*   透過 IndexedDB「寫入時快照（Snapshot-on-Write）」、「本地時區延遲落盤」與「手機原生分享選單（Web Share API）原子化 JSON 備份」，保護歷史帳本不被事後改寫或意外遺失。
*   提供單欄精簡報告，支援免金鑰一鍵複製貼回手機 Gemini App 既有對話，以及動態查詢 `/v1beta/models` 過濾並自動降級備援的雲端 Gemini API 分析。

## Goals

*   **G1 — 雙平台一致且零維護成本的離線 PWA**：單一前端建置產物（零執行期外部 CDN），於 iOS Safari 主畫面與 Android Chrome 安裝模式下具備一致視覺排版（含 `safe-area-inset` 安全區域與 `>= 16px` 表單字級防自動縮放），首次載入後於飛航模式離線狀態可 100% 執行記帳、查詢、課表切換與備份匯出，並內建版本更新套用、清除快取重載與本機最近 50 筆錯誤診斷複製功能。
*   **G2 — 精確個人指標、週課表與超額步數碳水回補**：支援輸入性別、年齡、身高與 InBody（體重、骨骼肌重 SMM、體脂率 PBF、目標體脂率），自動計算除脂體重 `LBM` 與 Katch-McArdle `BMR`；支援四大方向體重倍率、全域手動固定克數、自訂活動 CRUD（`ΔC` 與鈉上限 `>= 500mg`）、週一至週日固定課表，以及「超過每日步數目標才按可調比例（`0%–100%`）自動轉碳水與熱量回補」及單日手動目標鎖定。
*   **G3 — 重整 7 大分類 78 筆食材庫、酒類熱量修正與 AI 估算**：內建重新均衡分類的 78 筆種子食材（`主食 11`、`蛋豆魚肉 11`、`蔬果堅果 23`、`超商與補給 6`、`飲品與酒類 6`、`調味醬料 11`、`辛香乾料 10`），支援 `kcalOverride` 修正酒類與特殊標示食品熱量；支援搜尋、篩選、新增/編輯/刪除（`100g`、`100ml`、`顆/份`），以及強制指定「生重 / 熟重 / 乾重 / 包裝標示」狀態的 `Flash` 模型 AI 營養估算。
*   **G4 — 防呆快速的每日 5 餐倍率記錄與範本管理**：固定 5 個餐次（`早餐 09:00`、`午餐 12:00`、`下午茶 17:15`、`晚餐 20:15`、`補充`），透過底部抽屜選單選取食材、輸入小數倍率（即時顯示換算克數，一般分類預設 `1.0` / `±0.25`，調味與辛香分類預設 `0.05` / `±0.01`）；支援複製昨日餐單、儲存/載入命名餐單範本、清空今日餐單（含非空覆寫二次確認）與本地時區日曆切換。
*   **G5 — 歷史紀錄寫入時快照與防遺失原子備份**：所有已記帳日期採寫入時快照凍結當日體重、目標與餐點單位營養素，日後修改體重、步數門檻或編輯/刪除食材與活動絕不改寫歷史紀錄；未編輯日期採延遲落盤不產生 `0 kcal` 空白紀錄；提供 iOS 安裝前防呆提示、預設不含金鑰的 Web Share API 單鍵 JSON 備份匯出、記憶體預先驗證之原子匯入還原與 14 天未備份提醒。
*   **G6 — 單欄 1 / 3 / 7 天精簡報告與雲端 Gemini 彈性串接**：單欄顯示 1 / 3 / 7 天飲食與步數報告（排除未記帳空白日於平均分母之外，若有酒類自動標註含酒精差額熱量），下方僅提供「一鍵複製精簡報告」與「App 內直接產生分析（串接雲端 Gemini API，動態過濾快取可用模型、支援 Pro 優先 / Flash 優先與 `404`/`429` 自動降級備援）」兩個動作，並內建新手免金鑰與金鑰申請教學。

## Non-Goals

*   **NG1 — 不做多人切換或雙人並排介面**：每支手機僅服務單一持有者，不包含使用者設定檔切換或雙人對照畫面。
*   **NG2 — 不做電腦端雙向同步或雲端帳號後端**：不建立伺服器、使用者登入或跨裝置自動同步機制。
*   **NG3 — 不串接區網 LM Studio 或本地端推論伺服器**：不實作 LM Studio / Tailscale 連線設定、CORS 代理或區網模型教學，AI 分析統一由 Gemini App 複製貼上與雲端 Gemini API 負責。
*   **NG4 — 不打包原生 `.ipa` / `.apk` 或串接原生健康 API**：不產出原生安裝包，不串接 Apple HealthKit、Android Health Connect、手機背景計步感測器或 Garmin 企業雲端 API。

## Open Questions

*   目前無未決設計問題。所有跨平台架構、步數回補算式、78 筆種子食材重分類、酒類熱量覆寫與歷史快照規則皆已於 Stage 1（[concepts_brief.md](file:///C:/Users/shamc/Documents/Gemini/EGM_Projects/AI_RecompOS/concepts_brief.md)）與作者確認收斂。

## Critical User Journeys (CUJs)

### CUJ 1: 首次開啟與 iOS 主畫面安裝防呆初始化

*   **Given**: 使用者於全新 iPhone（Safari 分頁）或 Android（Chrome）首次開啟永久 HTTPS 網址，本機 IndexedDB 尚無紀錄。
*   **When**:
    1. 在 iPhone Safari 一般分頁開啟時，系統偵測到尚未處於獨立主畫面模式（`!standalone`），頂部顯示醒目橫幅提示「請先點選分享 → 加入主畫面，再從桌面圖示開啟輸入資料，以免儲存空間隔離」。
    2. 使用者從主畫面圖示啟動 App，系統於本機初始化 78 筆 7 大分類預設食材、4 項預設活動（重訓日、有氧日、休息日、踢球日）與週一至週日預設課表，使用者於「計畫與設定」輸入身高、年齡、體重 `70 kg`、體脂率 `18%`、選擇「增肌減脂（Recomp）」並儲存。
*   **Then**: 系統立即算出 `LBM = 57.4 kg`、`BMR = 1610 kcal`、基準 `P = 154g / F = 46g / C = 168g`，並開啟飛航模式關閉網路重新啟動 App，畫面與所有預設食材、個人設定仍完整載入且無錯誤。

### CUJ 2: 每日 5 餐小數倍率記錄、調味料微調與酒類熱量對帳

*   **Given**: 使用者位於「今日記錄」分頁，當日星期課表對應為「重訓日（`ΔC +30g`、鈉上限 `2000mg`）」。
*   **When**:
    1. 點擊「午餐 12:00」新增餐點，於底部抽屜點選「蛋豆魚肉 → 雞胸（`100g`）」，輸入倍率 `1.5`；再新增「調味醬料 → 鹽（`100g`）」，系統預設帶入倍率 `0.05 (= 5g)`，使用者點兩下 `-0.01` 微調鈕改為 `0.03 (= 3g)`。
    2. 於「晚餐 20:15」新增「飲品與酒類 → 紅酒（`100g`，`kcalOverride: 85`）」，輸入倍率 `1.5 (= 150g)`。
*   **Then**:
    1. 雞胸列即時顯示 `1.5 (= 150g)`、`P 34.5g / F 4.4g / C 0.0g / Na 68mg / 177 kcal`；鹽列顯示 `0.03 (= 3g)`、`Na 1163mg / 0 kcal`（不會因誤按 `+0.25` 暴增 25g 鹽）。
    2. 紅酒列依 `kcalOverride` 計算為 `128 kcal`（含酒精差額熱量 `110 kcal`），當日頂部摘要即時更新總 `P / F / C / Na` 達成進度條與總攝取熱量，並標註 `（含酒精/標示差額 110 kcal）`，使三大營養素克數與總熱量對帳清楚無矛盾。

### CUJ 3: Garmin 超額步數自動轉碳水回補與單日手動鎖定

*   **Given**: 使用者體重 `70 kg`、每日步數目標 `8,000` 步、步數回補比例 `100%`，當日基準加活動後原目標碳水為 `198g`（`154×4 + 46×9 + 198×4 = 1822 kcal`）。
*   **When**:
    1. 使用者看一眼 Garmin 手錶，在「今日記錄」步數欄輸入 `14000` 步。
    2. 隨後若使用者決定今天聚餐固定控制熱量，點擊當日目標開啟「單日手動目標覆寫」並手動填入 `C = 180g`。
*   **Then**:
    1. 輸入 `14000` 步當下，系統計算總步數消耗 `490 kcal`，超額 `6,000` 步回補 `+210 kcal`，自動換算 `+53g` 碳水加回當日目標，使 `targetC` 升至 `251g`、`targetKcal` 升至 `2034 kcal`，目標來源標籤顯示 `增肌減脂 + 重訓日(+30C) + 超額步數(+53C)`。
    2. 開啟「單日手動目標覆寫」後，標籤切換為 `單日手動鎖定中`，`targetC` 固定為 `180g`，不再隨活動切換或步數變動而跳動，直到使用者點擊解除鎖定為止。

### CUJ 4: 歷史日期快照保護、延遲落盤與餐單範本載入

*   **Given**: 使用者已連續記錄週一至週五共 5 天餐單（週六、週日尚未打開記帳），且已將平日固定早餐與午餐存為命名範本「平日備餐」。
*   **When**:
    1. 使用者用日曆點選上週日（未記帳空白日）查看課表，並未輸入任何餐點或步數，隨後切回今日。
    2. 使用者於「計畫與設定」將體重從 `70 kg` 更新為 `68 kg`，並在「食材庫」刪除一項上週三吃過的自訂食材、修改「乳清」蛋白質數值。
    3. 在今日已有 1 筆早餐的情況下點擊「載入範本 → 平日備餐」。
*   **Then**:
    1. 上週日因未發生實際編輯，不會寫入 `0 kcal` 空白紀錄。
    2. 回頭檢視週一至週五的歷史紀錄與 7 天報告時，過去 5 天的目標熱量與已吃食材數值皆維持記錄當下的快照不變、不出現缺漏或重算。
    3. 載入範本前系統跳出二次確認對話框，確認後僅更新今日 5 個餐次內容，今日已填的步數與當日活動維持不變。

### CUJ 5: 單欄 1 / 3 / 7 天精簡報告與雙軌 Gemini AI 分析

*   **Given**: 最近 7 天內有 5 天實際記錄餐點、2 天空白未記帳。
*   **When**:
    1. 使用者切換至「報告與 AI」分頁，點選「7 天趨勢」。
    2. 若無 API Key，點擊「方式 1：一鍵複製精簡報告」；若有設定免費或付費 Gemini API Key 且選「Pro 優先模式」，點擊「方式 2：App 內直接產生分析」（假設此時 `gemini-2.5-pro` 回傳 `429` 配額已滿）。
*   **Then**:
    1. 上方單欄文字報告清楚列出 `已記錄 5 / 7 天` 之平均攝取與達成率（空白 2 天不計入分母拉低平均）及各日摘要，點擊複製後顯示成功提示，可直接貼入 Gemini App 既有對話。
    2. 點擊 App 內分析時，系統讀取快取之有效文字模型清單，遇 `Pro` 回傳 `429` 時自動降級改用 `Flash` 模型完成分析，並於結果上方以白話提示 `Pro 模型免費額度已滿，已自動改用 Flash 模型完成分析`。

### CUJ 6: 新增自訂食材（AI 估算）與手機端原子化備份還原

*   **Given**: 使用者想新增包裝外食「舒肥雞胸（椒麻）」，且距離上次匯出備份已滿 15 天。
*   **When**:
    1. 於「食材庫」點擊新增食材，選擇狀態「熟重 / 包裝標示」、單位 `100g`，點擊「AI 自動估算」。
    2. 看見頂部「距離上次備份已超過 14 天」提醒，前往設定點擊「匯出完整備份檔」，再於另一支測試環境匯入該 `.json` 檔。
*   **Then**:
    1. 系統固定呼叫 `Flash` 模型回傳結構化 `P / F / C / Na` 預估值填入表單供使用者確認微調後存入，不消耗 `Pro` 模型額度。
    2. 點擊匯出時優先喚起手機系統分享選單（可存至檔案 / iCloud / Google Drive / LINE，不發生 iOS 獨立視窗卡死），且匯出之 JSON 預設不含 API Key；匯入時先於記憶體完成結構驗證並顯示紀錄筆數確認摘要，確認後以單一交易完整還原並重設 14 天備份計時器。


--------------------------------------------------------------------------------

## Technical Plan (Architecture)

### 1. 技術棧與模組分層架構

系統採用單一靜態前端建置產物（React 19 + TypeScript 5 嚴格模式 + Vite 6 + 本地打包 CSS Modules + `vite-plugin-pwa` Workbox Service Worker），設定相對資源路徑（`base: './'`）以同時相容 GitHub Pages 子路徑與 Cloudflare Pages 根路徑，執行期不載入任何外部字型或第三方 CDN。

程式碼嚴格切分為四個單向依賴模組，確保領域計算與瀏覽器 API 徹底解耦：

```mermaid
flowchart TD
    UI["src/ui/ (行動端 4 分頁介面、抽屜選單、安裝與備份橫幅)"]
    STORE["src/storage/ (IndexedDB 儲存庫、寫入時快照、原子備份、錯誤環狀紀錄)"]
    AI["src/ai/ (雲端 Gemini REST 介面卡、模型過濾快取、404/429 自動降級)"]
    DOMAIN["src/domain/ (純函式計算核心：BMR、目標優先序、步數回補、熱量對帳、報告組裝)"]

    UI --> DOMAIN
    UI --> STORE
    UI --> AI
    STORE --> DOMAIN
    AI --> DOMAIN
```

*   **`src/domain/`（純領域邏輯層）**：不含任何 DOM、`indexedDB` 或 `fetch` 呼叫。負責 InBody / BMR 計算、三層目標優先序推導、超額步數碳水回補、份量倍率正規化與未捨入加總、酒類 `kcalOverride` 差額計算、本地日曆 `YYYY-MM-DD` 轉換、剪貼簿步數擷取、備份結構驗證及 1 / 3 / 7 天純文字報告組裝。
*   **`src/storage/`（本機持久化層）**：封裝原生 `IndexedDB`（資料庫名稱 `recompos_v3`，初始版本 `1`），處理首次啟動 78 筆種子食材與預設活動/課表寫入、延遲落盤與寫入時快照、跨資料表單一交易備份匯入/匯出，以及本機最近 50 筆錯誤環狀紀錄（自動遮罩 API Key）。
*   **`src/ai/`（雲端 Gemini 介面層）**：透過 `fetch` 與 `x-goog-api-key` 標頭呼叫 Google Generative Language API（避免金鑰暴露於網址列與錯誤紀錄），實作 `/v1beta/models` 模型白名單過濾、24 小時本機快取、`Pro / Flash` 優先序排列、`AbortController` 逾時中斷與自動降級重試，以及固定使用 `Flash` 模型的結構化 JSON 食材營養估算。
*   **`src/ui/`（行動端視圖層）**：固定底部 4 分頁導覽架構，統一套用表單樣式重設（CSS Reset）、`font-size >= 16px`（防止 iOS WebKit 點擊輸入框自動放大畫面）及 `env(safe-area-inset-top/bottom)` 安全邊距。

### 2. 行動端 4 分頁資訊架構與互動規格

| 底部導覽分頁 | 核心區塊與互動行為 | 防呆與狀態規則 |
| :--- | :--- | :--- |
| **Tab 1：`今日記錄`** | 1. 頂部本地日期切換列（前一日 / 日曆選取 / 後一日 / 回今日）<br>2. 當日目標與攝取進度卡（顯示目標來源標籤、`P / F / C / Na` 進度條、總攝取與剩餘熱量、酒類差額附註、單日手動鎖定開關）<br>3. 當日活動切換下拉與訓練備註輸入<br>4. Garmin 步數卡（數字鍵盤輸入、`+500 / +1000` 快捷鈕、剪貼簿擷取貼上鈕、總步數消耗與超額回補碳水提示）<br>5. 固定 5 餐卡片（`早餐 09:00`、`午餐 12:00`、`下午茶 17:15`、`晚餐 20:15`、`補充`）與底部操作列（`複製昨日餐單`、`餐單範本`、`清空今日餐單`） | - 點擊新增或編輯餐點時彈出**底部抽屜選單**：7 大分類晶片 → 關鍵字即時篩選 → 倍率輸入（`inputmode="decimal"`）+ 分類專屬步進鈕 + 即時克數預覽（如 `1.5 (= 150g)`）。<br>- `複製昨日`、`載入範本`、`清空今日` 僅改動 5 個餐次內容（保留當日步數與活動）；若當日已有任一餐點，執行前必彈出二次確認對話框。 |
| **Tab 2：`食材庫`** | 1. 關鍵字搜尋列 + 7 大分類篩選晶片<br>2. 食材清單（顯示名稱、分類、單位、`P / F / C / Na`、計算熱量或 `kcalOverride` 標記）<br>3. 新增 / 編輯食材表單（含「AI 自動估算」區塊：必選 `生重 / 熟重 / 乾重 / 包裝標示` 後呼叫 `Flash` 模型預填數值） | - 食材 `id` 建立後永不隨改名或改分類變動。<br>- 編輯或刪除食材僅影響日後新增選取，已寫入歷史日期與餐單範本的快照資料不受影響。<br>- 設定頁另附「補齊 / 還原預設 78 項食材」功能。 |
| **Tab 3：`報告與 AI`** | 1. 區間切換鈕（`1 天` / `3 天` / `7 天`）<br>2. 上方單欄純文字精簡報告預覽框<br>3. 下方雙主按鈕：<br>　- `方式 1：一鍵複製精簡報告`（寫入系統剪貼簿供貼入 Gemini App 既有對話）<br>　- `方式 2：App 內直接產生分析`（呼叫雲端 Gemini API 並於下方顯示純文字排版建議與實際使用模型） | - 3 / 7 天報告僅統計「至少有 1 筆餐點紀錄」的日期作為平均分母，空白日明確標為 `未記錄餐點（不計入平均）`。<br>- 裝置離線時停用方式 2 按鈕並顯示離線提示，方式 1 複製功能照常運作。 |
| **Tab 4：`計畫與設定`** | 1. 個人基本資料與 InBody 表單（顯示即時 `LBM` 與 `BMR` 參考值）<br>2. 四大目標方向選擇器與全域手動固定克數切換<br>3. 步數目標（預設 `8,000`）與超額步數回補比例（`0% / 50% / 75% / 100%` 或自訂百分比）<br>4. 自訂活動 CRUD 清單與週一至週日固定課表設定<br>5. 雲端 Gemini API 設定（金鑰輸入、`Pro 優先 / Flash 優先`、一鍵偵測可用模型）與新手圖文步驟說明<br>6. 資料備份還原（匯出 / 匯入 JSON）與系統維護（版本號、檢查更新、清除快取重載、複製最近 50 筆診斷紀錄） | - `休息日 (rest)` 為系統保底活動不可刪除（可改數值）；刪除已被週課表引用的自訂活動前提示並自動將該星期幾退回 `rest`。<br>- 活動表單強制驗證 `naLimit >= 500`。<br>- iOS 非獨立瀏覽器模式時於全站頂部固定顯示「請先加入主畫面」防呆橫幅；超過 14 天未備份且有資料異動時顯示備份提醒橫幅。 |

### 3. IndexedDB 資料模型與快照規格（`recompos_v3`, `schemaVersion = 1`）

開啟連線時必須綁定 `db.onversionchange = () => db.close()` 以防多視窗升級阻塞。共定義 7 個 Object Store，其中前 6 個屬於可攜式業務資料，第 7 個 `secrets_and_diagnostics` 僅留存本機，預設不納入 JSON 備份匯出：

```text
IndexedDB: recompos_v3 (v1)
├── 1. profile_settings        (key: "singleton")
├── 2. activities              (keyPath: "id")
├── 3. weekly_schedule         (keyPath: "weekday" -> 1..7)
├── 4. foods                   (keyPath: "id")
├── 5. meal_templates          (keyPath: "id")
├── 6. daily_logs              (keyPath: "date" -> 本地日曆 "YYYY-MM-DD")
└── 7. secrets_and_diagnostics (keyPath: "key" -> "ai_config" | "diag_logs") [本機專用，排除於預設匯出]
```

各資料表結構契約如下：

1.  **`profile_settings`**：
    *   欄位：`key: 'singleton'`、`sex: 'male' | 'female'`（預設 `'male'`）、`age: number`（預設 `30`）、`heightCm: number`（預設 `172`）、`weightKg: number`（預設 `70.0`）、`smmKg: number | null`（預設 `null`）、`pbfPercent: number`（預設 `18.0`）、`targetPbfPercent: number | null`（預設 `null`）、`goalDirection: 'bulk' | 'recomp' | 'maintain' | 'cut'`（預設 `'recomp'`）、`useManualMacroOverride: boolean`（預設 `false`）、`manualBaseP / manualBaseF / manualBaseC: number`、`dailyStepGoal: number`（預設 `8000`）、`stepEatBackRatio: number`（`0.0..1.0`，預設 `1.0`）、`seedInitializedVersion: number`（`1`）、`lastBackupAt: string | null`、`hasUnsavedChangesSinceBackup: boolean`、`updatedAt: string`。
2.  **`activities`**：
    *   欄位：`id: string`（預設 `'weight' | 'cardio' | 'rest' | 'soccer'`，自訂為 `'act_' + UUID`）、`icon: string`、`name: string`、`cDelta: number`（整數 `-300..+500`）、`naLimit: number`（整數 `500..10000`）、`isDefault: boolean`、`sortOrder: number`。
3.  **`weekly_schedule`**：
    *   欄位：`weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7`（`1` 為週一、`7` 為週日）、`activityId: string`、`trainingNote: string`（上限 60 字）。
4.  **`foods`**：
    *   欄位：`id: string`（78 筆種子保留原穩定識別碼，自訂新增為 `'food_' + UUID`）、`category: '主食' | '蛋豆魚肉' | '蔬果堅果' | '超商與補給' | '飲品與酒類' | '調味醬料' | '辛香乾料'`、`name: string`、`unit: '100g' | '100ml' | '顆/份'`、`weightBasis: 'raw' | 'cooked' | 'dry' | 'packaged' | null`、`p: number`、`f: number`、`c: number`、`na: number`、`kcalOverride: number | null`、`isSeed: boolean`、`updatedAt: string`。
5.  **`meal_templates`**：
    *   欄位：`id: string`（`'tpl_' + UUID`）、`name: string`、`slots: Record<MealSlotId, LoggedMealItem[]>`（內嵌完整食材快照）、`createdAt: string`、`updatedAt: string`。
6.  **`daily_logs`**（鍵值強制使用手機本地時區組合之 `YYYY-MM-DD`，嚴禁使用 `Date.prototype.toISOString()`）：
    *   欄位：`date: string`、`activityId: string`、`activitySnapshot: { name, icon, cDelta, naLimit }`、`trainingNote: string`、`steps: number`、`singleDayOverride: { enabled: boolean, targetP: number, targetF: number, targetC: number, targetNa: number } | null`、`targetSnapshot: { weightKg, pbfPercent, bmr, goalDirection, useManualMacroOverride, baseP, baseF, baseC, dailyStepGoal, stepEatBackRatio, stepKcalTotal, stepEatBackKcal, stepEatBackC, targetP, targetF, targetC, targetNa, targetKcal, sourceLabel }`、`meals: Record<'breakfast' | 'lunch' | 'snack' | 'dinner' | 'supplement', LoggedMealItem[]>`、`aiAnalysisText: string | null`、`aiAnalysisModel: string | null`、`updatedAt: string`。
    *   每筆 `LoggedMealItem` 快照欄位：`entryId: string`、`foodId: string`、`nameSnapshot: string`、`categorySnapshot: FoodCategory`、`unitSnapshot: FoodUnit`、`pPerUnit: number`、`fPerUnit: number`、`cPerUnit: number`、`naPerUnit: number`、`kcalOverridePerUnit: number | null`、`multiplier: number`。
7.  **`secrets_and_diagnostics`**：
    *   `key = 'ai_config'`：`{ geminiApiKey: string, priorityMode: 'pro_first' | 'flash_first', cachedModels: DiscoveredModel[], modelsCachedAt: string | null }`。
    *   `key = 'diag_logs'`：`{ entries: Array<{ timestamp: string, scope: string, message: string }> }`（上限 50 筆環狀覆寫，寫入前自動將任何 `AIza[0-9A-Za-z_-]{20,}` 金鑰樣式替換為 `[REDACTED_KEY]`）。

### 4. 決定性計算公式、捨入順序與日期快照狀態機

#### 4.1 身體組成、基準營養素與超額步數碳水回補
1.  **除脂體重與基礎代謝率（參考指標）**：
    *   `LBM = weightKg * (1 - pbfPercent / 100)`（畫面顯示四捨五入至小數點後 1 位；代入 BMR 採未捨入浮點數）
    *   `BMR = Math.round(370 + 21.6 * LBM)`
2.  **基準三大營養素（`baseP`, `baseF`, `baseC`）**：
    *   四大方向預設倍率（`g / kg` 體重）：`bulk` `(2.0, 0.9, 3.2)`、`recomp` `(2.2, 0.65, 2.4)`、`maintain` `(1.8, 0.8, 2.6)`、`cut` `(2.2, 0.6, 1.9)`。
    *   若 `useManualMacroOverride === false`：`baseP = Math.round(weightKg * pMult)`、`baseF = Math.round(weightKg * fMult)`、`baseC = Math.round(weightKg * cMult)`。
    *   若 `useManualMacroOverride === true`：`baseP = Math.round(manualBaseP)`、`baseF = Math.round(manualBaseF)`、`baseC = Math.round(manualBaseC)`。
3.  **步數消耗與超額步數轉碳水回補**：
    *   `stepKcalTotal = Math.round(steps * weightKg * 0.0005)`
    *   `excessSteps = Math.max(0, steps - dailyStepGoal)`
    *   `stepEatBackKcal = Math.round(excessSteps * weightKg * 0.0005 * stepEatBackRatio)`
    *   `stepEatBackC = Math.round(stepEatBackKcal / 4)`
4.  **當日目標三層優先順序**：
    *   **最高優先（單日手動目標覆寫開啟 `singleDayOverride.enabled === true`）**：直接使用手動輸入之整數 `targetP`、`targetF`、`targetC`、`targetNa = Math.max(500, Math.round(singleDayOverride.targetNa))`，`targetKcal = Math.round(targetP * 4 + targetF * 9 + targetC * 4)`，`sourceLabel = "單日手動鎖定中"`。
    *   **標準自動計算（未開啟單日覆寫）**：
        *   `targetP = baseP`
        *   `targetF = baseF`
        *   `targetC = Math.max(0, Math.round(baseC + act.cDelta + stepEatBackC))`
        *   `targetNa = Math.max(500, Math.round(act.naLimit))`
        *   `targetKcal = Math.round(targetP * 4 + targetF * 9 + targetC * 4)`

#### 4.2 餐點倍率、酒類 `kcalOverride` 與無誤差加總規則
1.  **倍率正規化與分類步進**：
    *   所有輸入或步進加減後的倍率一律執行 `normMult = Math.max(0, Math.round(value * 1000) / 1000)`，消除浮點數尾差。
    *   `調味醬料` 與 `辛香乾料`：新增時預設 `0.05`，步進按鈕 `±0.01`；其餘 5 類：新增時預設 `1.0`，步進按鈕 `±0.25`。
    *   即時換算標籤：`unit === '100g'` 顯示 `= ${Math.round(normMult * 1000) / 10}g`；`'100ml'` 顯示 `= ${Math.round(normMult * 1000) / 10}ml`；`'顆/份'` 顯示 `= ${normMult} 份`。
2.  **先浮點加總、後顯示捨入（消除單列與總計對帳誤差）**：
    *   單筆原始浮點值：`rawP = pPerUnit * normMult`、`rawF = fPerUnit * normMult`、`rawC = cPerUnit * normMult`、`rawNa = naPerUnit * normMult`、`macroKcal = rawP * 4 + rawF * 9 + rawC * 4`。
    *   熱量與酒類差額：若 `kcalOverridePerUnit !== null`，則 `rawKcal = kcalOverridePerUnit * normMult`；否則 `rawKcal = macroKcal`。非三大營養素熱量差額 `rawNonMacroKcal = Math.max(0, rawKcal - macroKcal)`。
    *   餐次小計與全日總計：先將該範圍內所有餐點的 `rawP / rawF / rawC / rawNa / rawKcal / rawNonMacroKcal` 以雙精度浮點數完整加總，最後在 UI 與文字報告端統一捨入（單列明細與餐次小計 `P/F/C` 顯示至小數點後 1 位，當日頂部摘要總計、`Na` 與 `kcal` 顯示 `Math.round()` 整數；當 `Math.round(sumRawNonMacroKcal) > 0` 時附註含酒精/標示差額熱量）。

#### 4.3 延遲落盤與歷史快照凍結狀態轉換
*   **未記帳日期預覽（Lazy Materialization）**：切換至資料庫尚無紀錄的日期時，不寫入 IndexedDB，僅於記憶體依當下 `profile_settings` 與該星期幾 `weekly_schedule` 計算預覽畫面。
*   **落盤觸發點**：使用者於該日首次新增餐點、修改步數、切換當日活動、編輯訓練備註或開啟單日覆寫時，建立並寫入 `daily_logs[date]` 快照。
*   **今日連動 vs 歷史凍結**：當使用者於設定頁修改個人體重、方向倍率、步數門檻/回補比例或「今日對應星期幾」的課表時，若「今日（`localToday`）」已有紀錄且未開啟單日手動鎖定，系統自動同步重算今日的 `targetSnapshot`；而所有過去日期（`date < localToday`）的 `daily_logs` 嚴格保持凍結不變（若使用者在歷史日期主動編輯該日步數或活動，重算時仍沿用該日 `targetSnapshot` 凍結的歷史體重與參數，除非主動點選「套用目前最新個人設定重算此日」）。

### 5. 78 筆預設食材重分類與酒類修正表

建置期將原 [seed_foods_78.json](file:///C:/Users/shamc/Documents/Gemini/EGM_Projects/AI_RecompOS/egm_handoff/seed_foods_78.json) 轉換為內建常數模組，完整保留全部 78 筆原始識別碼 `id` 與 `p / f / c / na / unit` 數值，移除過時靜態 `kcal` 欄位，套用以下分類重映射與 4 項飲用酒類 `kcalOverride`：

| 新分類名稱 | 筆數 | 預設倍率 / 步進 | 包含項目（共 78 筆） |
| :--- | :---: | :---: | :--- |
| `主食` | 11 | `1.0` / `±0.25` | 馬鈴薯、玉米、地瓜、糙米飯、白飯、熟義大利麵、出前一丁、手工拉麵、韓國烏龍泡麵、乾義大利麵、白吐司 |
| `蛋豆魚肉` | 11 | `1.0` / `±0.25` | 雞胸、雞腿、豬里肌、鮭魚、牛排、蛋、生魚片、生鮭魚、豆腐、炒蛋、毛豆（原主食移入） |
| `蔬果堅果` | 23 | `1.0` / `±0.25` | 藍莓、香蕉、蘋果、合桃、黃豆芽、花耶菜、菠菜、空心菜、地瓜葉、節瓜、蕃茄、小黃瓜、香菇、杏包菇、鴻喜菇、泡菜、小白菜、蔓越苺、海帶芽(乾)、油菜、金針菇、青江菜、高麗菜 |
| `超商與補給` | 6 | `1.0` / `±0.25` | 飯糰（原主食移入）、海南雞飯糰（原食品移入）、魚肉棒（原肉移入）、乳清（原飲品移入）、能量凝膠（原飲品移入）、希臘優格（原飲品移入） |
| `飲品與酒類` | 6 | `1.0` / `±0.25` | 豆漿、咖啡、紅酒（`kcalOverride: 85`）、啤酒（`kcalOverride: 43`）、清酒（`kcalOverride: 109`）、0醣啤酒（`kcalOverride: 29`） |
| `調味醬料` | 11 | `0.05` / `±0.01` | 油、料酒(花鵰)（`kcalOverride: null`，保留煮沸揮發 `12.8 kcal`）、鹽、糖、味精、豆瓣醬、豆豉、醬油、老抽、蕃茄醬、醋 |
| `辛香乾料` | 10 | `0.05` / `±0.01` | 蔥、薑、蒜、辣椒（以上 4 項原蔬果移入）、黑胡椒、白胡椒、花椒、薑黃粉、辣椒粉、咖喱粉 |

### 6. 剪貼簿步數擷取、單欄報告與雲端 Gemini API 契約

1.  **Garmin 步數輸入與剪貼簿安全擷取**：
    *   主輸入框使用 `<input type="text" inputmode="numeric" pattern="[0-9]*">`。
    *   點擊「貼上步數」時，於同步點擊手勢內呼叫 `navigator.clipboard.readText()`；解析器先移除千分位逗號（`8,432` → `8432`），以正規表示式擷取所有獨立整數區段，若內容含日期格式（如 `2026/12/02` 或 `12-02`）先剔除日期片段，再取最後一個介於 `0..150000` 的整數填入並顯示確認提示 `已貼上 X 步`；若權限遭拒或無有效數字，自動聚焦輸入框並提示手動輸入。
2.  **單欄 1 / 3 / 7 天精簡文字報告格式**：
    *   標頭區：日期區間、目前體態方向、InBody 摘要（體重、體脂率、SMM、LBM、BMR）。
    *   統計區（3 / 7 天模式）：列出 `已記錄餐點天數：M / N 天`，計算這 `M` 天之平均攝取熱量、`P / F / C / Na` 達成率與平均步數。
    *   每日明細區：依日期列出當日活動、步數（含超額回補碳水）、攝取 vs 目標 `Kcal / P / F / C / Na`（含酒精差額附註）；1 天模式完整列出 5 餐食材與克數明細，3 / 7 天模式列出各餐小計與重點食材摘要以控制 Token 長度在約 1,500 Tokens 內。
3.  **雲端 Gemini API 呼叫與自動降級規格**：
    *   **模型探索與過濾**：呼叫 `GET https://generativelanguage.googleapis.com/v1beta/models`（標頭 `x-goog-api-key`），僅保留同時滿足 `name` 以 `models/gemini-` 開頭、`supportedGenerationMethods` 包含 `"generateContent"`、且名稱（不分大小寫）**不包含** `tts | image | imagen | vision | embedding | aqa | robotics | computer-use | live | learnlm | veo` 的純文字對話模型。結果快取 24 小時。
    *   **排序與備援重試**：依世代版本號（如 `2.5 > 2.0 > 1.5`）與使用者模式（`Pro 優先`：`pro > flash > flash-lite`；`Flash 優先`：`flash > pro > flash-lite`，同級優先選非 `exp/preview` 穩定版）排序，取前 3 名候選模型依序嘗試（`Pro` 逾時 25 秒、`Flash` 逾時 15 秒）。若遇 HTTP `404`、`429`、`500`、`503` 或逾時，自動切換下一候選模型；若因 `401 / 403` 金鑰無效則立即停止並顯示中文金鑰檢查提示。
    *   **AI 食材營養估算契約**：固定選取可用清單中排名第一的 `flash` 模型，設定 `generationConfig: { responseMimeType: "application/json", temperature: 0.1, maxOutputTokens: 256 }`，傳入 `{ foodName, weightBasis, unit }`，驗證回傳 JSON 欄位 `{ p, f, c, na, kcalOverride }` 皆為合法非負數值後填入表單，由使用者確認後才寫入 `foods` 資料表。

### 7. 原子化 JSON 備份匯出與匯入契約

*   **備份信封結構（Backup Envelope）**：
    `{ app: "daily-meal-log-3", schemaVersion: 1, exportedAt: string, counts: { dailyLogs, foods, activities, templates }, data: { profile_settings, activities, weekly_schedule, foods, meal_templates, daily_logs } }`（預設不含 `secrets_and_diagnostics`）。
*   **匯出流程**：組裝 `File([jsonString], "meal-log-backup-YYYY-MM-DD.json", { type: "application/json" })`。若 `navigator.canShare?.({ files: [file] })` 為真，呼叫 `navigator.share({ files: [file], title: "每日餐單記錄 3.0 備份" })`（避免 iOS 獨立 PWA `blob:` 下載卡死）；否則退回動態 `<a download>` 下載。成功後更新 `lastBackupAt = now` 與 `hasUnsavedChangesSinceBackup = false`。
*   **原子匯入流程**：透過 `<input type="file" accept=".json,application/json">` 讀取文字，先在記憶體內完整執行 JSON 解析、`app === "daily-meal-log-3"` 與 `schemaVersion` 遷移/欄位型別檢查；驗證通過後彈出摘要確認框（顯示將還原之天數與食材數），使用者確認後開啟單一跨 6 張業務表的 IndexedDB `readwrite` 交易執行清空與寫入——任一筆寫入失敗時由瀏覽器自動中止並回滾整筆交易，確保既有本機資料絕不損毀。


--------------------------------------------------------------------------------

## Alternatives Considered

### Alternative A: 跨平台原生打包（Flutter / React Native / Capacitor 雙平台產出 `.ipa` 與 `.apk`）

*   **Pros**: 具備付費開發者憑證時可呼叫原生系統 API（如 iOS HealthKit、Android Health Connect）背景讀取步數，並使用原生檔案系統儲存資料庫。
*   **Cons**: Windows 電腦無法本機編譯與除錯 iOS；未購買每年 \$99 美元 Apple Developer 帳號時，免費個人憑證透過 AltStore / Sideloadly 側載每 7 天即過期失效，且 Apple 官方禁止免費個人描述檔掛載 `com.apple.developer.healthkit` 受限權限。
*   **Reason for Rejection**: Rejected by author (`Loafer`): 專案明確不購買每年 \$99 美元 Apple 開發者帳號且於 Windows 環境開發；免費側載不僅每 7 天必須接電腦重簽，且依然無法讀取 iOS HealthKit 步數，投入最高建置維護成本卻無法換取核心效益。

### Alternative B: 混合雙軌制（iOS 部署 PWA + Android 以 Capacitor 額外打包 `.apk`）

*   **Pros**: iPhone 免重簽，同時 Android 手機可透過 `.apk` 宣告 Android 14+ Health Connect 權限讀取同步步數。
*   **Cons**: 需同時維護 Web PWA 與 Android Gradle / SDK 兩套建置管線與側載更新流程；兩位使用者皆配戴 Garmin 手錶，手錶錶面已直接顯示即時步數，Android 端仍須額外設定 Garmin Connect 同步與複雜系統權限頁面跳轉。
*   **Reason for Rejection**: Rejected by author (`Loafer`): 在已排除區網明文 HTTP 需求且兩人皆看 Garmin 手錶的前提下，為省去每日輸入一次 4～5 位數步數而長期維護原生 `.apk` 打包與跨機傳檔更新，維護負擔高於實際收益。

### Alternative C: 保留區網 LM Studio + Tailscale HTTPS 本地模型連線

*   **Pros**: 在家用電腦開機時可免費呼叫本地端開源語言模型產生飲食分析，資料不經第三方雲端 API。
*   **Cons**: 公開 HTTPS 網域託管的 PWA 跨網域呼叫 `https://*.ts.net`（`tailscale serve`）會觸發瀏覽器 CORS 預檢與 Android Chrome 私有網路存取（Private Network Access）攔截；電腦休眠、Tailscale 未連線或 LM Studio 未開 CORS 時，行動端 `fetch` 僅回傳模糊連線失敗錯誤，排查門檻高。
*   **Reason for Rejection**: Rejected by author (`Loafer`): 日常分析主力已由「一鍵複製文字報告貼回手機 Gemini App」與「雲端 Gemini API」完全覆蓋，移除 LM Studio 連線與教學可徹底消除跨域網路故障點與設定複雜度。

### Alternative D: 將全日所有步數消耗熱量無門檻全額加回飲食目標

*   **Pros**: 算式直覺，每走一步都直接增加當日可攝取熱量數字。
*   **Cons**: 四大體態方向的體重倍率本身已包含每日約 6,000～8,000 步的日常基礎活動消耗，且有氧日 / 踢球日已透過活動 `ΔC` 增加碳水；若從第 1 步起全額加回步數熱量會造成每日重複多算 250～300 kcal，且若未同步換算為目標碳水克數，會導致 `P×4 + F×9 + C×4` 與目標總熱量無法對齊。
*   **Reason for Rejection**: Rejected by author (`Loafer`): 確認改採「超過每日步數目標的超額步數才按可調比例（`0%–100%`）自動轉碳水與熱量回補」，兼顧高步數日能量補充與日常減脂熱量控制。

### Alternative E: 直接傳送本機 `.html` 檔或以 iOS 捷徑 `?steps=` 網址參數傳入步數

*   **Pros**: 本機 `.html` 免申請靜態網頁託管空間；網址參數表面上可由捷徑自動開啟網頁帶入數字。
*   **Cons**: 實測證實 iOS 點開本機 `.html` 會強制進入系統 QuickLook 唯讀預覽器，封鎖所有 JavaScript 與外部樣式；而 iOS 捷徑開啟 `https://.../?steps=8000` 會進入 Safari 一般分頁，其 IndexedDB 與主畫面獨立 PWA 容器完全隔離，寫入的步數無法在主畫面 App 內讀取。
*   **Reason for Rejection**: 因 iOS 系統底層沙盒與 QuickLook 限制於原型階段驗證不可行而排除，改採永久 HTTPS 託管 PWA 搭配數字快填與剪貼簿安全擷取。

### Alternative F: 將份量全面改為填寫公克數取代倍率，或維持原 7 分類與純三大營養素酒類公式

*   **Pros**: 直接填公克數可免除除以 100 的心算；維持原 JSON 結構則無須調整種子轉換邏輯。
*   **Cons**: 改填公克數違背使用者既有試算表輸入 `1.5`、`0.03` 倍率的操作直覺；而維持原分類會保留僅 1 筆項目的「食品」孤立分類與預設 `100g` 的蔥薑蒜辣椒，且純 `P×4 + F×9 + C×4` 會使紅酒、啤酒漏計 70%–85% 的酒精熱量。
*   **Reason for Rejection**: Rejected by author (`Loafer`): 確認保留小數倍率輸入習慣（搭配即時克數顯示與調味/辛香 `±0.01` 步進），並採納重整後的均衡 7 大分類與酒類 `kcalOverride` 熱量修正機制。

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **安全性與隱私保護（Security & Privacy）**：
    *   **零後端與金鑰隔離**：所有個人身體數值、飲食紀錄與 Gemini API Key 僅存於使用者手機本機 IndexedDB。匯出 JSON 備份檔時預設完全排除 `secrets_and_diagnostics` 表（避免使用者透過通訊軟體備份時外洩金鑰）；呼叫 Gemini API 一律透過 `x-goog-api-key` HTTP 標頭傳遞金鑰，嚴禁將 `?key=` 拼入網址列，且錯誤診斷環狀紀錄自動遮罩金鑰字串。
    *   **內容安全政策與防注入（CSP & XSS Prevention）**：`index.html` 配置嚴格 CSP（`default-src 'self'; connect-src 'self' https://generativelanguage.googleapis.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'`），雲端 AI 回傳之文字分析一律以純文字段落與安全元件渲染，禁止使用 `dangerouslySetInnerHTML` 或 `innerHTML`。
*   **效能、儲存空間與配額成本（Performance, Storage & Token Quota）**：
    *   **本機儲存與啟動延遲**：78 筆種子食材（約 22 KB）加上每年 365 天完整快照紀錄（每天約 2–3 KB）每年僅佔約 1.2 MB，遠低於行動瀏覽器 IndexedDB 配額上限；靜態資源經 Service Worker 預快取後，離線冷啟動首屏渲染時間目標 `< 200 ms`，單日 7 天區間查詢 `< 15 ms`。
    *   **雲端 AI 配額保護**：`/v1beta/models` 偵測結果快取 24 小時以減少無謂請求；單筆食材 AI 營養估算強制綁定 `Flash` 模型（`maxOutputTokens: 256`），避免消耗免費版每日稀缺的 `Pro` 隱藏推理 Token 配額；3 / 7 天報告自動壓縮為餐次小計與重點摘要，將單次分析輸入控制在約 1,500 Tokens 內。
*   **部署更新、離線快取與緊急回復（Rollout, Offline Lifecycle & Rollback）**：
    *   **受控更新不中斷輸入**：Service Worker 採用 `registerType: 'prompt'`，偵測到新部署版本時顯示「發現新版本，點擊套用更新」提示條，使用者點擊後才觸發 `skipWaiting()` 與頁面重載，防止記帳輸入到一半被強制刷新。
    *   **無網址列緊急逃生門**：針對 iOS 主畫面獨立 PWA 無瀏覽器重整鍵與無 Windows Web Inspector 的限制，於設定頁固定提供「清除快取並重新載入（註銷 Service Worker 與 Cache Storage，完整保留 IndexedDB 飲食資料）」按鈕，以及最近 50 筆未捕捉錯誤複製功能。
    *   **向前相容資料遷移**：JSON 備份信封與 IndexedDB 皆內建整數 `schemaVersion`；匯入備份若驗證失敗於記憶體階段即阻擋，資料庫寫入階段失敗則由單一 IndexedDB 交易自動回滾。

--------------------------------------------------------------------------------

### Additional Resources

*   專案前期業務規則與踩坑紀錄：[EGM_CONTEXT_BRIEF.md](file:///C:/Users/shamc/Documents/Gemini/EGM_Projects/AI_RecompOS/egm_handoff/EGM_CONTEXT_BRIEF.md)
*   原始 78 筆預設食材種子資料：[seed_foods_78.json](file:///C:/Users/shamc/Documents/Gemini/EGM_Projects/AI_RecompOS/egm_handoff/seed_foods_78.json)
*   Stage 1 多視角金魚審查定案概念簡報：[concepts_brief.md](file:///C:/Users/shamc/Documents/Gemini/EGM_Projects/AI_RecompOS/concepts_brief.md)

### Future Improvements

*   **InBody 歷史趨勢折線圖**：目前 InBody 更新後舊日期體重已保存在各日 `targetSnapshot` 中，未來可在不更動既有資料結構的前提下，新增獨立視覺化圖表檢視體重、骨骼肌重（SMM）與體脂率（PBF）的跨月變化曲線。
*   **自訂組合料理（Recipe / Combo）一鍵展開**：未來可擴充將多筆食材（如自製醃雞胸含雞胸、醬油、油、蒜）打包為單一組合項目，選取時自動展開或合併寫入餐次。


--------------------------------------------------------------------------------

## Detailed Implementation Plan

### 分階段交付與檢核點（Phasing & Checkpoints）

實作嚴格依序分為 4 個增量階段，每個階段結束時皆須保持專案可通過型別檢查、建置與自動化測試：

*   **Phase 1 — 專案建置骨架與純領域計算核心（檔案 1–5、10–15、25–26）**：完成 Vite + TypeScript 嚴格模式設定、78 筆重分類種子常數、全部營養/步數回補/酒類差額計算、日期與剪貼簿解析、報告組裝與備份驗證純函式，並通過 `tests/domain.test.ts` 全數單元測試。
*   **Phase 2 — IndexedDB 持久化、寫入快照與雲端 Gemini 介面層（檔案 16–17、27）**：完成 `recompos_v3` 7 張資料表存取、首次啟動種子寫入、今日連動 vs 歷史凍結狀態轉換、單一交易原子備份匯入/匯出、錯誤環狀紀錄與 Gemini 模型探索降級客戶端，並通過 `tests/storageAndAi.test.ts` 整合測試。
*   **Phase 3 — 行動端 4 分頁介面、抽屜選單與防呆橫幅（檔案 6–9、18–24）**：完成跨平台 CSS Reset 與安全邊距、iOS 非獨立模式橫幅、14 天備份橫幅、4 大分頁元件、分類差異化步進抽屜與二次確認對話框，確保 `npm run build` 零錯誤。
*   **Phase 4 — 端到端旅程測試、PWA 離線封裝與部署管線（檔案 28–30）**：完成 `tests/uiJourneys.test.tsx`（驗證 CUJ 1–6 核心互動）、GitHub Actions 自動測試與 GitHub Pages HTTPS 部署設定及專案操作說明文件。

### Target Files to Create/Modify

本專案為全新建立之獨立程式碼庫，不修改 `./egm_handoff/EGM_CONTEXT_BRIEF.md` 與 `./egm_handoff/seed_foods_78.json` 原始交接檔；除建置輸出目錄 `./dist/**`（由 `npm run build` 產生並列入忽略）外，允許建立之完整檔案清單共 30 個如下：

#### 1. `./.gitignore` (Create)

*   **Type / Scope**: Git 設定檔
*   **Proposed Changes**: 忽略 `node_modules/`、`dist/`、`coverage/`、`.vite/` 與本地 `.env*` 檔案，確保建置暫存與本機測試金鑰不被提交至版本庫（保留 `./docs/`、`./egm_handoff/` 與 `./concepts_brief.md`）。

#### 2. `./package.json` (Create)

*   **Type / Scope**: NPM 套件與腳本設定
*   **Proposed Changes**: 鎖定執行期相依套件（`react@^19.0.0`、`react-dom@^19.0.0`）與開發測試相依套件（`typescript@^5.7.0`、`vite@^6.0.0`、`@vitejs/plugin-react@^4.3.0`、`vite-plugin-pwa@^0.21.0`、`vitest@^3.0.0`、`@vitest/coverage-v8@^3.0.0`、`jsdom@^26.0.0`、`fake-indexeddb@^6.0.0`、`@testing-library/react@^16.1.0`、`@testing-library/jest-dom@^6.6.0`、`@types/react@^19.0.0`、`@types/react-dom@^19.0.0`、`eslint@^9.0.0`、`typescript-eslint@^8.0.0`），並定義腳本 `dev`、`build`、`preview`、`typecheck`、`lint`、`test`、`test:coverage`。這是統一 Windows 本機與 CI 建置環境的必要基礎。

#### 3. `./tsconfig.json` (Create)

*   **Type / Scope**: TypeScript 編譯器設定
*   **Proposed Changes**: 啟用 `strict: true`、`noUncheckedIndexedAccess: true`、`target: "ES2022"`、`moduleResolution: "Bundler"`、`jsx: "react-jsx"`，在編譯期杜絕未處理的 `undefined` 陣列或日期索引存取。

#### 4. `./vite.config.ts` (Create)

*   **Type / Scope**: 建置、PWA Service Worker 與 Vitest 測試設定
*   **Proposed Changes**: 設定 `base: './'` 相對路徑；配置 `VitePWA`（`registerType: 'prompt'`，預快取全數打包後之 `js/css/html/svg/png/webmanifest`，設定 Web App Manifest 名稱 `每日餐單記錄 3.0`、`display: 'standalone'`、`orientation: 'portrait'`）；配置 Vitest 使用 `jsdom` 環境與 `./tests/setup.ts` 初始化檔。確保靜態部署後具備完整離線啟動與受控更新能力。

#### 5. `./eslint.config.js` (Create)

*   **Type / Scope**: 靜態分析與架構邊界檢查設定
*   **Proposed Changes**: 配置 ESLint v9 與 `typescript-eslint` 規則，並以 `no-restricted-imports` 強制禁止 `./src/domain/**` 匯入 `./src/ui/**`、`./src/storage/**` 或 `./src/ai/**`，確保純領域邏輯層不受瀏覽器狀態污染。

#### 6. `./index.html` (Create)

*   **Type / Scope**: PWA 應用程式入口 HTML
*   **Proposed Changes**: 設定 `lang="zh-Hant"`、`viewport-fit=cover`、iOS 主畫面獨立模式標籤（`apple-mobile-web-app-capable`、`apple-mobile-web-app-title`、`apple-touch-icon`）以及嚴格的 `Content-Security-Policy` 標頭（僅放行自身靜態資源與 `https://generativelanguage.googleapis.com`）。

#### 7. `./public/icons/icon-192.svg` (Create)

*   **Type / Scope**: PWA 標準尺寸向量圖示
*   **Proposed Changes**: 建立本地打包之 192×192 應用程式圖示供 Android Chrome 安裝清單使用，避免外部圖示請求。

#### 8. `./public/icons/icon-512.svg` (Create)

*   **Type / Scope**: PWA 高解析度與啟動畫面圖示
*   **Proposed Changes**: 建立本地打包之 512×512 應用程式圖示供 PWA 安裝啟動畫面使用。

#### 9. `./public/apple-touch-icon.png` (Create)

*   **Type / Scope**: iOS Safari 加入主畫面專用圖示
*   **Proposed Changes**: 建立 180×180 PNG 桌面圖示（iOS Safari 主畫面不支援純 SVG 作為桌面圖示，必須提供 PNG 確保 iPhone 桌面顯示正常）。

#### 10. `./src/domain/types.ts` (Create)

*   **Type / Scope**: TypeScript 領域型別契約
*   **Proposed Changes**: 定義全系統共用之資料結構與列舉型別，包含 7 大分類 `FoodCategory`、3 種單位 `FoodUnit`（`100g | 100ml | 顆/份`）、4 種重量狀態 `WeightBasis`、4 大目標方向 `GoalDirection`、5 個固定餐次 `MealSlotId`、`ProfileSettings`、`Activity`、`WeeklyScheduleEntry`、`FoodItem`（含 `kcalOverride: number | null`）、`LoggedMealItem`、`DailyTargetSnapshot`、`SingleDayOverride`、`DailyLog`、`MealTemplate`、`DiscoveredModel`、`AiConfig`、`DiagnosticLogEntry` 與 `BackupEnvelopeV1`。消除各模組間的型別歧義。

#### 11. `./src/domain/seedData.ts` (Create)

*   **Type / Scope**: TypeScript 種子常數模組
*   **Proposed Changes**: 將 `./egm_handoff/seed_foods_78.json` 全數 78 筆預設食材完整轉錄並套用 Technical Plan 第 5 節之 7 大分類重映射與 4 項酒類 `kcalOverride`（紅酒 `85`、啤酒 `43`、清酒 `109`、0醣啤酒 `29`），同時匯出 4 項預設活動（`weight`、`cardio`、`rest`、`soccer`）、四大方向倍率常數表、週一至週日預設課表及初始 `ProfileSettings`。確保離線首次啟動無須額外發送網路請求載入 JSON。

#### 12. `./src/domain/calculations.ts` (Create)

*   **Type / Scope**: TypeScript 純領域數學模組
*   **Proposed Changes**: 實作並匯出以下純函式：`computeLbmAndBmr`、`computeBaseMacros`、`computeStepMetrics`（含 `excessSteps`、`stepEatBackKcal`、`stepEatBackC`）、`resolveDailyTargets`（實作單日手動鎖定 > 基準 + 活動 `ΔC` + 超額步數回補碳水之優先序與來源說明字串）、`normalizeMultiplier`（固定小數點後 3 位）、`getDefaultMultiplierAndStep`（區分調味/辛香 `0.05 / ±0.01` 與一般分類 `1.0 / ±0.25`）、`formatEquivalentAmount`、`computeItemNutrition`（處理 `kcalOverride` 與酒精差額熱量 `nonMacroKcal`）、`sumMealsNutrition`（先雙精度加總後統一捨入）與 `createDailyLogSnapshot`。集中管理所有算式，確保畫面與報告數字 100% 一致。

#### 13. `./src/domain/dateAndParsers.ts` (Create)

*   **Type / Scope**: TypeScript 本地時區日曆與字串解析工具
*   **Proposed Changes**: 實作 `getLocalDateString(date?: Date)`（以本地 `getFullYear / getMonth / getDate` 組合 `YYYY-MM-DD`，徹底避開 UTC+8 凌晨跨日錯誤）、`shiftLocalDate(ymd, deltaDays)`、`getIsoWeekday(ymd)`（回傳 `1..7`）、`getTrailingDateRange(endYmd, days)`、`parseStepCountFromClipboard(rawText)`（剔除千分位逗號與日期區段後擷取 `0..150000` 有效整數）以及 `redactSecrets(text)`（遮罩 API Key 字串）。

#### 14. `./src/domain/reportBuilder.ts` (Create)

*   **Type / Scope**: TypeScript 單欄精簡報告產生器
*   **Proposed Changes**: 實作 `buildConciseReport(params)`（支援 `1 | 3 | 7` 天模式，排除無餐點紀錄之空白日於平均攝取分母之外，輸出 InBody、當日活動、步數與超額回補、攝取 vs 目標 `Kcal/P/F/C/Na` 達成率、含酒精熱量差額附註及餐次明細）與 `buildGeminiCoachingPrompt(reportText)`（包裝教練分析系統指令，要求針對達成率、鈉攝取與訓練日碳水配置給出具體繁體中文建議）。

#### 15. `./src/domain/backupValidator.ts` (Create)

*   **Type / Scope**: TypeScript 備份信封結構驗證與遷移器
*   **Proposed Changes**: 實作 `buildBackupEnvelope(stores)` 與 `validateBackupPayload(rawJson)`，在記憶體內嚴格檢查 `app === "daily-meal-log-3"`、`schemaVersion`、6 張業務表陣列/物件欄位型別、日期格式與活動 `naLimit >= 500`，回傳通過後之強型別資料與紀錄筆數摘要（或具體中文錯誤訊息），防止損毀檔案進入資料庫交易。

#### 16. `./src/storage/db.ts` (Create)

*   **Type / Scope**: IndexedDB 儲存庫與交易管理層
*   **Proposed Changes**: 實作 `openRecompDb`（建立 `recompos_v3` v1 共 7 張 Object Store 並掛載 `onversionchange` 自動關閉連線）、`ensureSeeded`（僅於首次啟動寫入種子資料）、`resetDefaultSeedFoods`（補齊或還原 78 筆預設食材而不影響歷史紀錄）、各資料表讀寫方法、延遲落盤查詢與「修改個人設定時僅同步刷新未鎖定之今日快照、嚴格凍結過去日期快照」邏輯、刪除自訂活動時將受影響之週課表自動退回 `rest`、`exportBackupFile`（Web Share API `navigator.share({ files })` 優先、`<a>` 下載備援，並重設 `lastBackupAt`）、`importBackupAtomically`（單一跨 6 表 `readwrite` 交易覆寫，失敗自動回滾）以及 `appendDiagnosticLog` / `getDiagnosticReport`（最近 50 筆錯誤環狀紀錄）。

#### 17. `./src/ai/geminiClient.ts` (Create)

*   **Type / Scope**: 雲端 Gemini API 介面層
*   **Proposed Changes**: 實作 `discoverAvailableModels(apiKey)`（以 `x-goog-api-key` 標頭呼叫 `GET /v1beta/models`，套用白名單與排除正規表示式過濾非文字對話模型）、`rankModels(models, priorityMode)`（支援 `pro_first` 與 `flash_first` 排序）、`generateDietAnalysis`（讀取 24 小時快取模型清單，對前 3 名候選模型執行 `AbortController` 25s/15s 逾時保護與 `404/429/500/503` 自動降級重試，回傳分析文字、實際使用模型與中文降級提示）以及 `estimateFoodMacrosWithFlash`（強制選用排名第一之 `flash` 模型與 `responseMimeType: "application/json"` 估算指定生熟乾重狀態之食材 `P/F/C/Na`）。

#### 18. `./src/ui/styles/global.css` (Create)

*   **Type / Scope**: 本地打包跨平台樣式表
*   **Proposed Changes**: 定義色彩、字體與間距 CSS 變數；實作 iOS WebKit 與 Android Blink 統一表單重設（移除預設內陰影與圓角差異，強制所有 `input / select / textarea / button` 字級 `>= 16px` 杜絕 iOS 點擊自動放大）；配置頂部與底部導覽列 `env(safe-area-inset-top/bottom)` 安全邊距、進度條、底部抽屜動畫與對話框樣式。

#### 19. `./src/ui/App.tsx` (Create)

*   **Type / Scope**: React 根元件與全域橫幅協調器
*   **Proposed Changes**: 管理資料庫載入狀態、目前作用中分頁（4 分頁切換）、iOS 非獨立瀏覽器模式偵測橫幅（引導先加入主畫面）、超過 14 天未備份且有異動之提醒橫幅、`vite-plugin-pwa` 新版本點擊更新提示條，以及全域 Toast 通知狀態。

#### 20. `./src/ui/tabs/TodayLogTab.tsx` (Create)

*   **Type / Scope**: Tab 1「今日記錄」視圖元件
*   **Proposed Changes**: 實作本地日曆切換列、當日目標與 `P/F/C/Na/Kcal` 進度摘要卡（含目標來源標籤、酒類差額提示與單日手動目標鎖定編輯彈窗）、當日活動切換與訓練備註、Garmin 步數輸入卡（數字鍵盤、`+500/+1000`、剪貼簿安全貼上、總消耗與超額碳水回補顯示）、5 個固定餐次卡片、新增/編輯餐點底部抽屜（7 分類晶片、搜尋、小數倍率輸入、分類差異化步進鈕與即時克數顯示），以及附帶非空二次確認的 `複製昨日餐單`、`儲存/載入餐單範本` 與 `清空今日餐單` 功能。

#### 21. `./src/ui/tabs/FoodDatabaseTab.tsx` (Create)

*   **Type / Scope**: Tab 2「食材庫」視圖元件
*   **Proposed Changes**: 實作關鍵字即時搜尋、7 大分類篩選晶片、食材列表（標示單位、四大營養素與計算熱量或 `kcalOverride` 標籤）、新增/編輯食材抽屜表單（含必選 `生重 / 熟重 / 乾重 / 包裝標示` 後觸發之 `Flash` AI 營養估算按鈕與預填確認流程）及刪除確認對話框。

#### 22. `./src/ui/tabs/ReportAndAiTab.tsx` (Create)

*   **Type / Scope**: Tab 3「報告與 AI」視圖元件
*   **Proposed Changes**: 實作 `1 天 / 3 天 / 7 天` 單欄純文字報告即時預覽框，以及下方兩個明確主按鈕：(1) `方式 1：一鍵複製精簡報告`（呼叫 `navigator.clipboard.writeText` 並提供選取備援），(2) `方式 2：App 內直接產生分析`（檢查網路狀態與金鑰設定、顯示載入中與模型自動降級白話提示、以純文字區塊安全顯示並保存當日分析結果）。

#### 23. `./src/ui/tabs/PlanAndSettingsTab.tsx` (Create)

*   **Type / Scope**: Tab 4「計畫與設定」視圖元件
*   **Proposed Changes**: 實作個人檔案與 InBody 表單（即時顯示唯讀參考指標 `LBM` 與 `BMR`）、四大方向選擇與全域手動基準克數切換、每日步數目標與超額回補比例（`0%–100%`）設定、自訂活動 CRUD（驗證 `naLimit >= 500`、保護 `rest` 不可刪除）、週一至週日固定課表編輯器、雲端 Gemini API 設定（金鑰遮罩輸入、`Pro/Flash` 優先切換、一鍵偵測可用模型清單、免金鑰 Gemini App 與申請免費 API Key 新手教學）、JSON 備份匯出/匯入與還原預設 78 筆食材按鈕，以及版本號顯示、檢查更新、清除快取重載（保留 IndexedDB）與一鍵複製診斷紀錄按鈕。

#### 24. `./src/main.tsx` (Create)

*   **Type / Scope**: 瀏覽器啟動掛載點
*   **Proposed Changes**: 註冊 `window.addEventListener('error')` 與 `window.addEventListener('unhandledrejection')` 將執行期異常寫入本機錯誤環狀紀錄（遮罩機密資訊），並掛載 `<App />` 與全域 `./src/ui/styles/global.css`。

#### 25. `./tests/setup.ts` (Create)

*   **Type / Scope**: 自動化測試環境初始化
*   **Proposed Changes**: 載入 `fake-indexeddb/auto` 與 `@testing-library/jest-dom`，並建立測試用之 `navigator.clipboard`、`navigator.canShare / share` 及 `window.matchMedia` 可控模擬樁（Mocks）。

#### 26. `./tests/domain.test.ts` (Create)

*   **Type / Scope**: 領域核心單元測試套件
*   **Proposed Changes**: 驗證：(1) 78 筆種子食材總數、7 分類筆數（`11+11+23+6+6+11+10=78`）與 4 項酒類 `kcalOverride`；(2) Katch-McArdle `BMR`、四大方向倍率、超額步數回補碳水（未達標為 `0`、超額按比例換算 `C` 與 `Kcal`）與單日手動鎖定優先序；(3) `0.3 - 0.25` 浮點數精度修正、調味辛香 `0.05 / ±0.01` 步進與雙精度加總後捨入零尾差；(4) UTC+8 凌晨時段本地日期判定與剪貼簿 `"2026/12/02 8,432 步"` 正確擷取 `8432`；(5) 3 / 7 天報告排除空白未記帳日於平均分母之外；(6) 備份信封格式驗證攔截非法結構與過低 `naLimit`。

#### 27. `./tests/storageAndAi.test.ts` (Create)

*   **Type / Scope**: IndexedDB 儲存快照與 Gemini 介面層整合測試
*   **Proposed Changes**: 驗證：(1) 首次啟動自動寫入 78 筆食材與預設活動/課表，重開不覆蓋使用者已編輯食材；(2) 預覽未記帳日期不產生 IndexedDB 寫入；(3) 修改體重、刪除食材或刪除自訂活動時，今日未鎖定紀錄同步更新目標、受影響之週課表自動退回 `rest`，且過去日期的歷史快照與 7 天報告完全維持原值不變；(4) 匯出 JSON 預設排除 `geminiApiKey`，匯入中途若發生錯誤時整筆 IndexedDB 交易完整回滾不破壞舊資料；(5) Gemini `/v1beta/models` 正確剔除 `tts / image / embedding` 模型，且遇 `429` 或 `404` 時自動降級至 `Flash` 候選模型並回傳白話提示。

#### 28. `./tests/uiJourneys.test.tsx` (Create)

*   **Type / Scope**: 行動端關鍵使用者旅程（CUJ）元件整合測試
*   **Proposed Changes**: 以 Testing Library 模擬驗證：(1) iOS 非獨立瀏覽器模式下顯示「先加入主畫面」防呆橫幅；(2) 於「今日記錄」新增雞胸 `1.5`、鹽 `0.03`（驗證預設 `0.05` 與 `-0.01` 微調）及紅酒 `1.5`（驗證 `128 kcal` 與酒精差額標註）；(3) 輸入 `14000` 步觸發超額碳水回補，以及開啟單日手動鎖定後不再隨步數變動；(4) 當日已有餐點時點選「載入範本」或「清空今日」必彈出二次確認且保留當日步數；(5) 「報告與 AI」切換 7 天趨勢並執行一鍵複製報告。

#### 29. `./.github/workflows/deploy-pwa.yml` (Create)

*   **Type / Scope**: GitHub Actions 自動化驗證與永久 HTTPS 部署管線
*   **Proposed Changes**: 於推送至主分支時依序執行 `npm ci`、`npm run typecheck`、`npm run lint`、`npm test`、`npm run build`，全數通過後將 `./dist` 靜態產物部署至 GitHub Pages，提供永久免費 HTTPS 網址供 iPhone 與 Android 安裝。

#### 30. `./README.md` (Create)

*   **Type / Scope**: 專案建置、部署與手機安裝操作手冊
*   **Proposed Changes**: 說明 Windows 本機開發/測試/打包指令、GitHub Pages / Cloudflare Pages 零費用部署步驟、iPhone Safari「加入主畫面」與 Android Chrome「安裝應用程式」圖文操作流程，以及手機端備份與還原指引。

### Verification Plan

*   **Compilation/Build**: 執行 `npm run typecheck`（`tsc --noEmit`）與 `npm run build` 必須零錯誤完成，且檢查產出之 `./dist/index.html` 與打包樣式檔中不包含任何外部 CDN 網址。
*   **Unit Tests**: 執行 `npm test`（`vitest run`），`./tests/domain.test.ts` 與 `./tests/storageAndAi.test.ts` 全數測試案例必須 100% 通過。
*   **Static Analysis & Linting**: 執行 `npm run lint`（`eslint .`）必須零錯誤、零模組邊界違規（確認 `src/domain/` 無反向依賴）。
*   **Test Coverage Requirement**: 執行 `npm run test:coverage`，要求 `./src/domain/` 分支覆蓋率（Branch Coverage）達 `90%+`，整體核心邏輯（`domain + storage + ai`）覆蓋率達 `85%+`。
*   **E2E/Integration**: `./tests/uiJourneys.test.tsx` 涵蓋 CUJ 1–6 自動化驗證全數通過；建置後以 `npm run preview` 搭配瀏覽器離線模式（Offline）驗證重新整理仍可載入全部 4 個分頁、新增餐點、切換日期與產生純文字報告。

--------------------------------------------------------------------------------

*Drafted with EGM*
