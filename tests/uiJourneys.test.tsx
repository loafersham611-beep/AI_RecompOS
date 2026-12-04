import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { buildBackupEnvelope } from '../src/domain/backupValidator';
import {
  createDailyLogSnapshot,
  createLoggedMealItemFromFood,
  resolveDailyTargets,
} from '../src/domain/calculations';
import { getLocalDateString, shiftLocalDate } from '../src/domain/dateAndParsers';
import { SEED_FOODS } from '../src/domain/seedData';
import {
  ensureSeeded,
  exportAllBusinessStores,
  getProfile,
  listActivities,
  saveAiConfig,
  saveDailyLog,
  saveProfile,
} from '../src/storage/db';
import { App } from '../src/ui/App';
import { getMockClipboardText, setMockStandalone } from './setup';

function mockJsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('CUJ 1–6 Mobile UI Integration Journeys', () => {
  it('CUJ 1: displays iOS non-standalone install banner and initializes 78 seed foods & default BMR/macros', async () => {
    Object.defineProperty(window.navigator, 'userAgent', {
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15',
      configurable: true,
    });
    setMockStandalone(false);

    render(<App />);

    expect(
      await screen.findByText(/請先點選分享 → 加入主畫面/),
    ).toBeInTheDocument();

    // Wait for DB initialization
    await screen.findByLabelText('當日營養摘要');

    // Navigate to FoodDatabaseTab -> 78 seed foods
    fireEvent.click(screen.getByRole('button', { name: /食材庫/ }));
    expect(await screen.findByText(/食材庫（共 78 項）/)).toBeInTheDocument();

    // Navigate to PlanAndSettingsTab -> verify LBM 57.4 kg, BMR 1610 kcal, P 154 / F 46 / C 168
    fireEvent.click(screen.getByRole('button', { name: /計畫與設定/ }));
    expect(await screen.findByText(/LBM = 57.4 kg/)).toBeInTheDocument();
    expect(screen.getByText(/BMR = 1610 kcal/)).toBeInTheDocument();
    expect(
      screen.getByText(/目前基準營養素：P = 154g \/ F = 46g \/ C = 168g/),
    ).toBeInTheDocument();
  });

  it('CUJ 2: logs chicken breast 1.5x, adjusts salt 0.05 -> 0.03 via -0.01 stepper, and reconciles red wine 128 kcal', async () => {
    render(<App />);
    await screen.findByLabelText('當日營養摘要');

    // Ensure today's activity is 重訓日
    fireEvent.change(screen.getByLabelText('當日活動'), {
      target: { value: 'weight' },
    });

    // 1. Add 雞胸 1.5 to 午餐 12:00
    fireEvent.click(screen.getByLabelText('新增午餐 12:00餐點'));
    const drawer1 = await screen.findByRole('dialog', { name: '選取餐點與份量' });
    fireEvent.click(within(drawer1).getByRole('button', { name: '蛋豆魚肉' }));
    fireEvent.click(within(drawer1).getByRole('button', { name: /雞胸/ }));
    fireEvent.change(within(drawer1).getByLabelText('份量倍率'), {
      target: { value: '1.5' },
    });
    fireEvent.click(within(drawer1).getByRole('button', { name: '加入餐單' }));

    const lunchCard = screen.getByLabelText('午餐 12:00');
    await waitFor(() => {
      expect(within(lunchCard).getByText('1.5 (= 150g)')).toBeInTheDocument();
      expect(
        within(lunchCard).getByText(
          /P 34.5g \/ F 4.4g \/ C 0.0g \/ Na 68mg \/ 177 kcal/,
        ),
      ).toBeInTheDocument();
    });

    // 2. Add 鹽 to 午餐 12:00: default 0.05 -> click -0.01 twice -> 0.03 (= 3g)
    fireEvent.click(screen.getByLabelText('新增午餐 12:00餐點'));
    const drawer2 = await screen.findByRole('dialog', { name: '選取餐點與份量' });
    fireEvent.click(within(drawer2).getByRole('button', { name: '調味醬料' }));
    fireEvent.click(within(drawer2).getByRole('button', { name: /^鹽\s/ }));
    expect(within(drawer2).getByLabelText('份量倍率')).toHaveValue('0.05');

    const minusBtn = within(drawer2).getByLabelText('減少倍率 0.01');
    fireEvent.click(minusBtn);
    fireEvent.click(minusBtn);
    expect(within(drawer2).getByLabelText('份量倍率')).toHaveValue('0.03');
    fireEvent.click(within(drawer2).getByRole('button', { name: '加入餐單' }));

    await waitFor(() => {
      expect(within(lunchCard).getByText('0.03 (= 3g)')).toBeInTheDocument();
      expect(within(lunchCard).getByText(/Na 1163mg \/ 0 kcal/)).toBeInTheDocument();
    });

    // 3. Add 紅酒 1.5 to 晚餐 20:15 -> 128 kcal (alcohol diff 110 kcal)
    fireEvent.click(screen.getByLabelText('新增晚餐 20:15餐點'));
    const drawer3 = await screen.findByRole('dialog', { name: '選取餐點與份量' });
    fireEvent.click(within(drawer3).getByRole('button', { name: '飲品與酒類' }));
    fireEvent.click(within(drawer3).getByRole('button', { name: /紅酒/ }));
    fireEvent.change(within(drawer3).getByLabelText('份量倍率'), {
      target: { value: '1.5' },
    });
    fireEvent.click(within(drawer3).getByRole('button', { name: '加入餐單' }));

    const dinnerCard = screen.getByLabelText('晚餐 20:15');
    await waitFor(() => {
      expect(
        within(dinnerCard).getByText(/128 kcal（含酒精差額熱量 110 kcal）/),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText('（含酒精/標示差額 110 kcal）'),
    ).toBeInTheDocument();
  });

  it('CUJ 3: adds Garmin excess steps eat-back (+53C -> 251g) and locks single-day target override', async () => {
    render(<App />);
    const summaryCard = await screen.findByLabelText('當日營養摘要');

    fireEvent.change(screen.getByLabelText('當日活動'), {
      target: { value: 'weight' },
    });

    const stepInput = screen.getByLabelText('今日步數');
    fireEvent.change(stepInput, { target: { value: '14000' } });

    await waitFor(() => {
      expect(
        within(summaryCard).getByText(
          '增肌減脂 + 重訓日(+30C) + 超額步數(+53C)',
        ),
      ).toBeInTheDocument();
      expect(within(summaryCard).getByText('2034')).toBeInTheDocument();
    });

    // Open single-day manual target override -> prefilled with P 154 / F 46 / C 251 / Na 2000
    fireEvent.click(screen.getByRole('button', { name: '單日手動目標覆寫' }));
    const modal = await screen.findByRole('dialog', {
      name: '單日手動目標覆寫設定',
    });
    expect(within(modal).getByLabelText('單日目標蛋白質')).toHaveValue(154);
    expect(within(modal).getByLabelText('單日目標脂肪')).toHaveValue(46);
    expect(within(modal).getByLabelText('單日目標碳水')).toHaveValue(251);
    expect(within(modal).getByLabelText('單日目標鈉上限')).toHaveValue(2000);

    fireEvent.change(within(modal).getByLabelText('單日目標碳水'), {
      target: { value: '180' },
    });
    fireEvent.click(within(modal).getByRole('button', { name: '儲存單日目標' }));

    await waitFor(() => {
      expect(screen.getByText('單日手動鎖定中')).toBeInTheDocument();
    });

    // Changing steps while locked must keep C locked at 180g (targetKcal = 154*4 + 46*9 + 180*4 = 1750)
    fireEvent.change(stepInput, { target: { value: '18000' } });
    await waitFor(() => {
      expect(within(summaryCard).getByText('單日手動鎖定中')).toBeInTheDocument();
      expect(within(summaryCard).getByText('1750')).toBeInTheDocument();
    });
  });

  it('CUJ 4: requires secondary confirmation before loading template or clearing meals while preserving steps', async () => {
    render(<App />);
    await screen.findByLabelText('當日營養摘要');

    // Set steps to 9500 and add 1 breakfast item
    fireEvent.change(screen.getByLabelText('今日步數'), {
      target: { value: '9500' },
    });
    fireEvent.click(screen.getByLabelText('新增早餐 09:00餐點'));
    const addDrawer = await screen.findByRole('dialog', { name: '選取餐點與份量' });
    fireEvent.click(within(addDrawer).getByRole('button', { name: /白飯/ }));
    fireEvent.click(within(addDrawer).getByRole('button', { name: '加入餐單' }));
    await waitFor(() => {
      expect(
        within(screen.getByLabelText('早餐 09:00')).getByText('白飯'),
      ).toBeInTheDocument();
    });

    // Save as template "平日備餐"
    fireEvent.click(screen.getByRole('button', { name: '餐單範本' }));
    const tplModal = await screen.findByRole('dialog', { name: '餐單範本管理' });
    fireEvent.change(
      within(tplModal).getByPlaceholderText(/輸入新範本名稱/),
      { target: { value: '平日備餐' } },
    );
    fireEvent.click(within(tplModal).getByRole('button', { name: '儲存範本' }));
    await within(tplModal).findByText('平日備餐');

    // Load template while day already has meals -> secondary confirmation required
    fireEvent.click(within(tplModal).getByRole('button', { name: '載入範本' }));
    const confirmLoad = await screen.findByRole('alertdialog', {
      name: /確認套用範本「平日備餐」/,
    });
    fireEvent.click(
      within(confirmLoad).getByRole('button', { name: '確認載入範本' }),
    );

    await waitFor(() => {
      expect(screen.getByLabelText('今日步數')).toHaveValue('9500');
    });

    // Clear meals -> secondary confirmation required, steps remain 9500
    fireEvent.click(screen.getByRole('button', { name: '清空當日餐單' }));
    const confirmClear = await screen.findByRole('alertdialog', {
      name: /確認清空當日餐單/,
    });
    fireEvent.click(within(confirmClear).getByRole('button', { name: '確認清空' }));

    await waitFor(() => {
      expect(
        within(screen.getByLabelText('早餐 09:00')).queryByText('白飯'),
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText('今日步數')).toHaveValue('9500');
    });
  });

  it('CUJ 5: renders 7-day report (5/7 logged days), copies report, switches to yesterday, and handles 429 fallback', async () => {
    const today = getLocalDateString();
    await ensureSeeded();
    const profile = await getProfile();
    const acts = await listActivities();
    const chicken = SEED_FOODS.find((f) => f.id === '肉_雞胸')!;

    // Persist 5 days with meals out of the trailing 7 days (leave 2 days blank)
    for (let offset = 0; offset < 5; offset += 1) {
      const date = shiftLocalDate(today, -offset);
      const log = createDailyLogSnapshot(date, profile, acts[0]!, '');
      log.steps = 8500;
      log.targetSnapshot = resolveDailyTargets(profile, acts[0]!, 8500, null);
      log.meals.lunch.push(createLoggedMealItemFromFood(chicken, 1.5, `e_${offset}`));
      await saveDailyLog(log);
    }

    await saveAiConfig({
      key: 'singleton',
      geminiApiKey: 'AIzaSyMockKeyForUiJourneyTest1234567890',
      priorityMode: 'pro_first',
      cachedModels: [
        {
          name: 'models/gemini-2.5-pro',
          displayName: 'Gemini 2.5 Pro',
          tier: 'pro',
          version: 2.5,
          isStable: true,
        },
        {
          name: 'models/gemini-2.5-flash',
          displayName: 'Gemini 2.5 Flash',
          tier: 'flash',
          version: 2.5,
          isStable: true,
        },
      ],
      modelsCachedAt: new Date().toISOString(),
    });

    render(<App />);
    await screen.findByLabelText('當日營養摘要');

    fireEvent.click(screen.getByRole('button', { name: /報告與 AI/ }));
    await screen.findByText(`報告結束日：${today}`);

    fireEvent.click(screen.getByRole('button', { name: '7 天趨勢' }));
    await waitFor(() => {
      expect(screen.getByText(/已記錄 5 \/ 7 天/)).toBeInTheDocument();
    });

    // Method 1: 1-click copy concise report
    fireEvent.click(
      screen.getByRole('button', { name: '方式 1：一鍵複製精簡報告' }),
    );
    await waitFor(() => {
      expect(getMockClipboardText()).toContain('已記錄 5 / 7 天');
    });

    // Method 2: Pro returns 429 -> automatic Flash fallback with Chinese notice
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ error: 'quota' }, 429))
      .mockResolvedValueOnce(
        mockJsonResponse({
          candidates: [
            { content: { parts: [{ text: '整體蛋白質達成率穩定。' }] } },
          ],
        }),
      );

    fireEvent.click(
      screen.getByRole('button', { name: '方式 2：App 內直接產生分析' }),
    );
    expect(
      await screen.findByText('Pro 模型免費額度已滿，已自動改用 Flash 模型完成分析'),
    ).toBeInTheDocument();
    expect(screen.getByText('整體蛋白質達成率穩定。')).toBeInTheDocument();

    // Switch report end date to Yesterday
    const yesterday = shiftLocalDate(today, -1);
    fireEvent.click(screen.getByRole('button', { name: '昨日' }));
    await waitFor(() => {
      expect(screen.getByText(`報告結束日：${yesterday}`)).toBeInTheDocument();
    });
  });

  it('CUJ 6: estimates custom food via Flash, shows 14-day backup banner, handles share AbortError, and imports backup', async () => {
    const fifteenDaysAgo = new Date(
      Date.now() - 15 * 24 * 60 * 60 * 1000,
    ).toISOString();
    await ensureSeeded(fifteenDaysAgo);
    const prof = await getProfile();
    await saveProfile(
      {
        ...prof,
        lastBackupAt: fifteenDaysAgo,
        hasUnsavedChangesSinceBackup: true,
      },
      fifteenDaysAgo,
    );

    await saveAiConfig({
      key: 'singleton',
      geminiApiKey: 'AIzaSyMockKeyForUiJourneyTest1234567890',
      priorityMode: 'pro_first',
      cachedModels: [
        {
          name: 'models/gemini-2.5-flash',
          displayName: 'Gemini 2.5 Flash',
          tier: 'flash',
          version: 2.5,
          isStable: true,
        },
      ],
      modelsCachedAt: new Date().toISOString(),
    });

    render(<App />);
    await screen.findByLabelText('當日營養摘要');

    // 14-day backup reminder banner must be visible
    expect(
      screen.getByText(/距離上次備份已超過 14 天/),
    ).toBeInTheDocument();

    // Go to FoodDatabaseTab -> add custom food with Flash AI estimation
    fireEvent.click(screen.getByRole('button', { name: /食材庫/ }));
    fireEvent.click(await screen.findByRole('button', { name: '+ 新增食材' }));

    const foodDialog = await screen.findByRole('dialog', {
      name: '新增或編輯食材',
    });
    fireEvent.change(within(foodDialog).getByLabelText('食材名稱'), {
      target: { value: '舒肥雞胸（椒麻）' },
    });

    // Before choosing weightBasis, AI button is disabled
    const aiBtn = within(foodDialog).getByRole('button', {
      name: 'AI 自動估算',
    });
    expect(aiBtn).toBeDisabled();

    fireEvent.click(within(foodDialog).getByRole('button', { name: '包裝標示' }));
    expect(aiBtn).not.toBeDisabled();

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: '{"p": 24.5, "f": 2.2, "c": 1.8, "na": 410, "kcalOverride": null}',
                },
              ],
            },
          },
        ],
      }),
    );

    fireEvent.click(aiBtn);
    await waitFor(() => {
      expect(within(foodDialog).getByLabelText('蛋白質克數')).toHaveValue('24.5');
      expect(within(foodDialog).getByLabelText('鈉毫克數')).toHaveValue('410');
    });

    fireEvent.click(within(foodDialog).getByRole('button', { name: '儲存食材' }));
    await screen.findByText(/食材庫（共 79 項）/);

    // Go to PlanAndSettingsTab -> test export backup AbortError does NOT clear 14-day banner
    fireEvent.click(screen.getByRole('button', { name: /計畫與設定/ }));
    await screen.findByLabelText('資料備份與還原');

    Object.defineProperty(window.navigator, 'canShare', {
      value: vi.fn(() => true),
      configurable: true,
    });
    const abortErr = new Error('User cancelled share');
    abortErr.name = 'AbortError';
    const shareMock = vi
      .fn()
      .mockRejectedValueOnce(abortErr)
      .mockResolvedValueOnce(undefined);
    Object.defineProperty(window.navigator, 'share', {
      value: shareMock,
      configurable: true,
    });

    // 1st click: user cancels share -> banner remains, lastBackupAt unchanged
    fireEvent.click(screen.getByRole('button', { name: '匯出完整備份檔' }));
    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getByText(/距離上次備份已超過 14 天/),
    ).toBeInTheDocument();

    // 2nd click: share succeeds -> lastBackupAt updated & 14-day banner disappears
    fireEvent.click(screen.getByRole('button', { name: '匯出完整備份檔' }));
    await waitFor(() => {
      expect(
        screen.queryByText(/距離上次備份已超過 14 天/),
      ).not.toBeInTheDocument();
    });

    // Test importing a valid backup file shows summary confirmation & restores weightKg = 66.5
    const currentStores = await exportAllBusinessStores();
    currentStores.profile_settings.weightKg = 66.5;
    const backupEnvelope = buildBackupEnvelope(currentStores);
    const backupFile = new File(
      [JSON.stringify(backupEnvelope)],
      'meal-log-backup-2026-12-04.json',
      { type: 'application/json' },
    );

    const fileInput = screen.getByLabelText('匯入備份檔案選擇器');
    fireEvent.change(fileInput, { target: { files: [backupFile] } });

    const importModal = await screen.findByRole('alertdialog', {
      name: '確認匯入備份檔',
    });
    expect(within(importModal).getByText('79')).toBeInTheDocument();

    fireEvent.click(
      within(importModal).getByRole('button', { name: '確認匯入還原' }),
    );
    await waitFor(() => {
      expect(screen.getByLabelText('體重')).toHaveValue('66.5');
    });
  });
});
