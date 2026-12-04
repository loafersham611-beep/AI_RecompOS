import { describe, expect, it, vi } from 'vitest';
import {
  discoverAvailableModels,
  ensureFreshModels,
  estimateFoodMacrosWithFlash,
  generateDietAnalysis,
  rankModels,
} from '../src/ai/geminiClient';
import {
  createDailyLogSnapshot,
  createEmptyMeals,
  createLoggedMealItemFromFood,
  resolveDailyTargets,
} from '../src/domain/calculations';
import { SEED_FOODS } from '../src/domain/seedData';
import type { AiConfig, DiscoveredModel, FoodItem } from '../src/domain/types';
import {
  deleteActivity,
  deleteFood,
  deleteTemplate,
  ensureSeeded,
  exportAllBusinessStores,
  getAiConfig,
  getDailyLog,
  getDailyLogsInRange,
  getProfile,
  getWeeklySchedule,
  importBackupAtomically,
  listActivities,
  listFoods,
  listTemplates,
  markBackupCompleted,
  openRecompDb,
  recalculateLogsFromDate,
  resetDefaultSeedFoods,
  saveActivity,
  saveAiConfig,
  saveDailyLog,
  saveFood,
  saveProfile,
  saveTemplate,
  saveWeeklyScheduleEntry,
} from '../src/storage/db';
import {
  appendDiagnosticLog,
  clearDiagnosticLogs,
  getDiagnosticLogs,
  getDiagnosticReport,
} from '../src/storage/diagnostics';

function jsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('1. IndexedDB seeding, idempotency & factory seed reset', () => {
  it('seeds 78 foods, 4 activities, 7 schedule days once and preserves edits across re-seed', async () => {
    const t0 = '2026-12-01T08:00:00.000Z';
    await ensureSeeded(t0);

    const profile = await getProfile();
    expect(profile.weightKg).toBe(70);
    expect(profile.lastBackupAt).toBe(t0);
    expect(profile.hasUnsavedChangesSinceBackup).toBe(false);

    const foods = await listFoods();
    expect(foods).toHaveLength(78);
    expect(await listActivities()).toHaveLength(4);
    expect(await getWeeklySchedule()).toHaveLength(7);

    // Edit a seed food and add a custom food
    const whey = foods.find((f) => f.id === '飲品_乳清')!;
    await saveFood({ ...whey, p: 31 }, '2026-12-01T09:00:00.000Z');

    const customFood: FoodItem = {
      id: 'food_custom_椒麻雞胸',
      category: '超商與補給',
      name: '椒麻舒肥雞胸',
      unit: '100g',
      weightBasis: 'packaged',
      p: 24,
      f: 2.5,
      c: 1.2,
      na: 390,
      kcalOverride: null,
      isSeed: false,
      updatedAt: '2026-12-01T09:05:00.000Z',
    };
    await saveFood(customFood, '2026-12-01T09:05:00.000Z');
    expect((await getProfile()).hasUnsavedChangesSinceBackup).toBe(true);

    // Re-running ensureSeeded must NOT overwrite edited seed food
    await ensureSeeded('2026-12-02T00:00:00.000Z');
    const afterReSeed = await listFoods();
    expect(afterReSeed).toHaveLength(79);
    expect(afterReSeed.find((f) => f.id === '飲品_乳清')?.p).toBe(31);

    // Delete one seed food, then resetDefaultSeedFoods -> restores 78 seeds and keeps custom food
    await deleteFood('主食_白飯', '2026-12-02T01:00:00.000Z');
    expect(await listFoods()).toHaveLength(78);

    await resetDefaultSeedFoods('2026-12-02T02:00:00.000Z');
    const afterReset = await listFoods();
    expect(afterReset).toHaveLength(79);
    expect(afterReset.find((f) => f.id === '飲品_乳清')?.p).toBe(26);
    expect(afterReset.find((f) => f.id === '主食_白飯')).toBeDefined();
    expect(afterReset.find((f) => f.id === 'food_custom_椒麻雞胸')?.name).toBe(
      '椒麻舒肥雞胸',
    );
  });
});

describe('2. Lazy materialization & template CRUD', () => {
  it('queries unpersisted dates and ranges without creating empty daily_logs', async () => {
    await ensureSeeded('2026-12-03T00:00:00.000Z');

    expect(await getDailyLog('2026-11-30')).toBeNull();
    expect(await getDailyLogsInRange('2026-11-25', '2026-12-03')).toEqual([]);

    const exported = await exportAllBusinessStores();
    expect(exported.daily_logs).toHaveLength(0);
    expect(exported.profile_settings.hasUnsavedChangesSinceBackup).toBe(false);

    // Meal template save/list/delete
    await saveTemplate(
      {
        id: 'tpl_weekday',
        name: '平日備餐',
        slots: {
          ...createEmptyMeals(),
          breakfast: [createLoggedMealItemFromFood(SEED_FOODS[0]!, 1, 'e1')],
        },
        createdAt: '2026-12-03T01:00:00.000Z',
        updatedAt: '2026-12-03T01:00:00.000Z',
      },
      '2026-12-03T01:00:00.000Z',
    );
    expect(await listTemplates()).toHaveLength(1);
    await deleteTemplate('tpl_weekday', '2026-12-03T02:00:00.000Z');
    expect(await listTemplates()).toHaveLength(0);
  });
});

describe('3. Historical snapshot freeze, current/future recalculation & activity deletion', () => {
  it('recalculates unlocked logs >= localToday while keeping past & locked logs frozen', async () => {
    await ensureSeeded('2026-12-01T00:00:00.000Z');
    const initialProfile = await getProfile();
    const activities = await listActivities();
    const schedule = await getWeeklySchedule();
    const weightAct = activities.find((a) => a.id === 'weight')!;

    // Past log (2026-12-01, unlocked, 70kg -> baseP 154)
    const pastLog = createDailyLogSnapshot('2026-12-01', initialProfile, weightAct, '');
    await saveDailyLog(pastLog);

    // Today log (2026-12-03, unlocked, 70kg -> baseP 154)
    const todayLog = createDailyLogSnapshot('2026-12-03', initialProfile, weightAct, '');
    await saveDailyLog(todayLog);

    // Future locked log (2026-12-04, singleDayOverride enabled)
    const futureLocked = createDailyLogSnapshot(
      '2026-12-04',
      initialProfile,
      weightAct,
      '',
    );
    futureLocked.singleDayOverride = {
      enabled: true,
      targetP: 170,
      targetF: 50,
      targetC: 190,
      targetNa: 2100,
    };
    futureLocked.targetSnapshot = resolveDailyTargets(
      initialProfile,
      weightAct,
      0,
      futureLocked.singleDayOverride,
    );
    await saveDailyLog(futureLocked);

    // Change weight from 70kg to 60kg (recomp baseP: 60 * 2.2 = 132)
    const lighterProfile = await saveProfile({
      ...initialProfile,
      weightKg: 60,
    });
    await recalculateLogsFromDate(
      '2026-12-03',
      lighterProfile,
      activities,
      schedule,
    );

    const reloadedPast = (await getDailyLog('2026-12-01'))!;
    const reloadedToday = (await getDailyLog('2026-12-03'))!;
    const reloadedFuture = (await getDailyLog('2026-12-04'))!;

    expect(reloadedPast.targetSnapshot.weightKg).toBe(70);
    expect(reloadedPast.targetSnapshot.targetP).toBe(154);

    expect(reloadedToday.targetSnapshot.weightKg).toBe(60);
    expect(reloadedToday.targetSnapshot.targetP).toBe(132);

    expect(reloadedFuture.targetSnapshot.targetP).toBe(170);
    expect(reloadedFuture.targetSnapshot.sourceLabel).toBe('單日手動鎖定中');
  });

  it('guards rest activity, validates naLimit >= 500, and reassigns schedule + unlocked logs on delete', async () => {
    await ensureSeeded('2026-12-03T00:00:00.000Z');

    await expect(deleteActivity('rest', '2026-12-03')).rejects.toThrow(/不可刪除/);
    await expect(
      saveActivity({
        id: 'act_low_na',
        icon: '⚡',
        name: '低鈉測試',
        cDelta: 0,
        naLimit: 400,
        isDefault: false,
        sortOrder: 10,
      }),
    ).rejects.toThrow(/500/);

    const hiit = await saveActivity({
      id: 'act_hiit',
      icon: '🔥',
      name: '間歇日',
      cDelta: 45,
      naLimit: 2200,
      isDefault: false,
      sortOrder: 4,
    });

    await saveWeeklyScheduleEntry({
      weekday: 3,
      activityId: 'act_hiit',
      trainingNote: '衝刺間歇',
    });

    const profile = await getProfile();
    const pastHiitLog = createDailyLogSnapshot('2026-12-02', profile, hiit, '');
    const todayHiitLog = createDailyLogSnapshot('2026-12-03', profile, hiit, '');
    await saveDailyLog(pastHiitLog);
    await saveDailyLog(todayHiitLog);

    await deleteActivity('act_hiit', '2026-12-03');

    const scheduleAfter = await getWeeklySchedule();
    expect(scheduleAfter.find((s) => s.weekday === 3)?.activityId).toBe('rest');

    // Past log retains frozen HIIT snapshot
    const pastAfter = (await getDailyLog('2026-12-02'))!;
    expect(pastAfter.activityId).toBe('act_hiit');
    expect(pastAfter.activitySnapshot.name).toBe('間歇日');

    // Today unlocked log reassigned to rest (-50C)
    const todayAfter = (await getDailyLog('2026-12-03'))!;
    expect(todayAfter.activityId).toBe('rest');
    expect(todayAfter.activitySnapshot.name).toBe('休息日');
    expect(todayAfter.targetSnapshot.sourceLabel).toContain('休息日(-50C)');
  });
});

describe('4. Backup export isolation & single-transaction atomic import rollback', () => {
  it('excludes ai_config from export, clears cache on API key change, and rolls back failed imports', async () => {
    await ensureSeeded('2026-12-03T00:00:00.000Z');
    const mockModel: DiscoveredModel = {
      name: 'models/gemini-2.5-flash',
      displayName: 'Gemini 2.5 Flash',
      tier: 'flash',
      version: 2.5,
      isStable: true,
    };

    await saveAiConfig({
      key: 'singleton',
      geminiApiKey: 'AIzaSyTestSecretKey1234567890abcdef',
      priorityMode: 'pro_first',
      cachedModels: [mockModel],
      modelsCachedAt: '2026-12-03T01:00:00.000Z',
    });

    // Saving AI config does NOT mark business backup dirty
    expect((await getProfile()).hasUnsavedChangesSinceBackup).toBe(false);

    // Changing API key clears cachedModels & modelsCachedAt
    const updatedAi = await saveAiConfig({
      key: 'singleton',
      geminiApiKey: 'AIzaSyDifferentSecretKey9876543210xyz',
      priorityMode: 'flash_first',
      cachedModels: [mockModel],
      modelsCachedAt: '2026-12-03T01:00:00.000Z',
    });
    expect(updatedAi.cachedModels).toEqual([]);
    expect(updatedAi.modelsCachedAt).toBeNull();
    expect((await getAiConfig()).priorityMode).toBe('flash_first');

    // Save a daily log so we have original state to verify rollback
    const origProfile = await saveProfile({
      ...(await getProfile()),
      weightKg: 73.5,
    });
    const activities = await listActivities();
    await saveDailyLog(
      createDailyLogSnapshot('2026-12-03', origProfile, activities[0]!, '原始紀錄'),
    );

    const exported = await exportAllBusinessStores();
    expect('ai_config' in (exported as unknown as Record<string, unknown>)).toBe(false);
    expect(JSON.stringify(exported)).not.toContain('AIzaSy');

    // Attempt an import with duplicate daily_log dates -> triggers ConstraintError mid-transaction!
    const corruptImport = structuredClone(exported);
    corruptImport.profile_settings.weightKg = 99.9;
    corruptImport.foods = corruptImport.foods.slice(0, 2);
    corruptImport.daily_logs.push({ ...corruptImport.daily_logs[0]! }); // Duplicate primary key '2026-12-03'

    await expect(
      importBackupAtomically(corruptImport, '2026-12-03T05:00:00.000Z'),
    ).rejects.toThrow();

    // Verify all 6 stores rolled back cleanly to original state (weight 73.5, 78 foods, 1 log)
    expect((await getProfile()).weightKg).toBe(73.5);
    expect(await listFoods()).toHaveLength(78);
    expect((await getDailyLog('2026-12-03'))?.trainingNote).toBe('原始紀錄');

    // Now import valid modified data atomically
    const validImport = structuredClone(exported);
    validImport.profile_settings.weightKg = 68.2;
    await importBackupAtomically(validImport, '2026-12-03T06:00:00.000Z');

    const restoredProfile = await getProfile();
    expect(restoredProfile.weightKg).toBe(68.2);
    expect(restoredProfile.hasUnsavedChangesSinceBackup).toBe(false);
    expect(restoredProfile.lastBackupAt).toBe('2026-12-03T06:00:00.000Z');

    const marked = await markBackupCompleted('2026-12-04T00:00:00.000Z');
    expect(marked.lastBackupAt).toBe('2026-12-04T00:00:00.000Z');

    // Verify openRecompDb handles onversionchange by closing v1 without blocking v2 upgrade
    await openRecompDb();
    await new Promise<void>((resolve, reject) => {
      const upgradeReq = indexedDB.open('recompos_v3', 2);
      upgradeReq.onsuccess = () => {
        upgradeReq.result.close();
        resolve();
      };
      upgradeReq.onblocked = () => reject(new Error('v1 connection did not close on versionchange'));
      upgradeReq.onerror = () => reject(upgradeReq.error);
    });
  });
});

describe('5. Diagnostics ring buffer, secret masking & storage error resilience', () => {
  it('caps at 50 entries, redacts API keys, and survives localStorage failures', () => {
    clearDiagnosticLogs();
    for (let i = 1; i <= 52; i += 1) {
      appendDiagnosticLog(
        'ai',
        `Fail #${i} header AIzaSySecretTokenValue1234567890`,
        '2026-12-03T10:00:00.000Z',
      );
    }

    const entries = getDiagnosticLogs();
    expect(entries).toHaveLength(50);
    expect(entries[0]?.message).toContain('Fail #3');
    expect(getDiagnosticReport()).toContain('[REDACTED_KEY]');
    expect(getDiagnosticReport()).not.toContain('AIzaSySecretTokenValue');

    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: () => {
          throw new Error('Blocked');
        },
        setItem: () => {
          throw new Error('QuotaExceeded');
        },
        removeItem: () => {
          throw new Error('Blocked');
        },
      },
      configurable: true,
      writable: true,
    });

    appendDiagnosticLog('storage', 'Memory fallback entry');
    expect(getDiagnosticLogs()).toHaveLength(50);
    expect(getDiagnosticLogs()[49]?.message).toBe('Memory fallback entry');
  });
});

describe('6. Cloud Gemini API client discovery, ranking, fallback & Flash macro estimation', () => {
  const TEST_KEY = 'AIzaSyMockKeyForTestingOnly1234567890';

  it('filters out non-text models, ranks Pro/Flash modes, and caches models for 24h', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        models: [
          {
            name: 'models/gemini-2.5-pro',
            displayName: 'Gemini 2.5 Pro',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-2.5-pro-preview-05-06',
            displayName: 'Gemini 2.5 Pro Preview',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-2.5-flash',
            displayName: 'Gemini 2.5 Flash',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-2.0-flash',
            displayName: 'Gemini 2.0 Flash',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-2.5-flash-lite',
            displayName: 'Gemini 2.5 Flash-Lite',
            supportedGenerationMethods: ['generateContent'],
          },
          // Excluded variants:
          {
            name: 'models/gemini-2.5-flash-preview-tts',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-2.0-flash-preview-image-generation',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-2.5-flash-native-audio',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-2.0-flash-thinking-exp',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/text-embedding-004',
            supportedGenerationMethods: ['embedContent'],
          },
          {
            name: 'models/gemini-embedding-exp',
            supportedGenerationMethods: ['generateContent'],
          },
        ],
      }),
    );

    const initialConfig: AiConfig = {
      key: 'singleton',
      geminiApiKey: TEST_KEY,
      priorityMode: 'pro_first',
      cachedModels: [],
      modelsCachedAt: null,
    };

    const { models: proFirst, updatedConfig } = await ensureFreshModels(
      initialConfig,
      '2026-12-03T00:00:00.000Z',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0]!;
    expect(String(calledUrl)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
    );
    expect(String(calledUrl)).not.toContain(TEST_KEY);
    expect((calledInit?.headers as Record<string, string>)['x-goog-api-key']).toBe(
      TEST_KEY,
    );

    expect(proFirst.map((m) => m.name)).toEqual([
      'models/gemini-2.5-pro',
      'models/gemini-2.5-pro-preview-05-06',
      'models/gemini-2.5-flash',
      'models/gemini-2.0-flash',
      'models/gemini-2.5-flash-lite',
    ]);

    const flashFirst = rankModels(proFirst, 'flash_first');
    expect(flashFirst.map((m) => m.name)).toEqual([
      'models/gemini-2.5-flash',
      'models/gemini-2.0-flash',
      'models/gemini-2.5-pro',
      'models/gemini-2.5-pro-preview-05-06',
      'models/gemini-2.5-flash-lite',
    ]);

    // Within 24h -> uses cache without calling fetch
    const cachedRes = await ensureFreshModels(
      updatedConfig,
      '2026-12-03T12:00:00.000Z',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cachedRes.models).toHaveLength(5);
  });

  it('falls back on 429 and 404 with Chinese notices, and stops immediately on 401', async () => {
    const models: DiscoveredModel[] = [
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
      {
        name: 'models/gemini-2.0-flash',
        displayName: 'Gemini 2.0 Flash',
        tier: 'flash',
        version: 2.0,
        isStable: true,
      },
    ];

    const config: AiConfig = {
      key: 'singleton',
      geminiApiKey: TEST_KEY,
      priorityMode: 'pro_first',
      cachedModels: models,
      modelsCachedAt: '2026-12-03T00:00:00.000Z',
    };

    // Case A: Pro returns 429 -> falls back to 2.5 Flash with CUJ 5 Chinese notice
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ error: 'quota' }, 429))
      .mockResolvedValueOnce(
        jsonResponse({
          candidates: [
            {
              content: {
                parts: [
                  { text: 'internal reasoning', thought: true },
                  { text: '建議減少晚餐醬料鈉含量。' },
                ],
              },
            },
          ],
        }),
      );

    const res429 = await generateDietAnalysis(config, '測試報告');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0]![0])).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent',
    );
    expect(String(fetchSpy.mock.calls[0]![0])).not.toContain('key=');
    expect(res429).toEqual({
      text: '建議減少晚餐醬料鈉含量。',
      model: 'gemini-2.5-flash',
      notice: 'Pro 模型免費額度已滿，已自動改用 Flash 模型完成分析',
    });

    // Case B: First model returns 404 -> falls back with HTTP 404 Chinese notice
    fetchSpy.mockReset();
    fetchSpy
      .mockResolvedValueOnce(jsonResponse({ error: 'not found' }, 404))
      .mockResolvedValueOnce(
        jsonResponse({
          candidates: [{ content: { parts: [{ text: '404 降級成功內容' }] } }],
        }),
      );

    const res404 = await generateDietAnalysis(config, '測試報告');
    expect(res404.text).toBe('404 降級成功內容');
    expect(res404.notice).toContain('HTTP 404');

    // Case C: 401 unauthorized -> immediately stops after 1st call
    fetchSpy.mockReset();
    fetchSpy.mockResolvedValueOnce(jsonResponse({ error: 'unauthorized' }, 401));
    await expect(generateDietAnalysis(config, '測試報告')).rejects.toThrow(/金鑰/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('estimates food macros with Flash using maxOutputTokens 1024, skips thought parts, and normalizes kcalOverride 0 -> null', async () => {
    const config: AiConfig = {
      key: 'singleton',
      geminiApiKey: TEST_KEY,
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
      modelsCachedAt: '2026-12-03T00:00:00.000Z',
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        candidates: [
          {
            content: {
              parts: [
                { text: 'Thinking about chicken macros...', thought: true },
                {
                  text: '{"p": 23.4, "f": 2.1, "c": 1.5, "na": 380, "kcalOverride": 0}',
                },
              ],
            },
          },
        ],
      }),
    );

    const macros = await estimateFoodMacrosWithFlash(config, {
      foodName: '舒肥雞胸（椒麻）',
      weightBasis: 'packaged',
      unit: '100g',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [reqUrl, reqInit] = fetchSpy.mock.calls[0]!;
    // Must pin to Flash even when priorityMode is pro_first
    expect(String(reqUrl)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    );
    expect(String(reqUrl)).not.toContain('key=');
    expect((reqInit?.headers as Record<string, string>)['x-goog-api-key']).toBe(
      TEST_KEY,
    );

    const sentBody = JSON.parse(String(reqInit?.body)) as {
      generationConfig: Record<string, unknown>;
      thinkingConfig?: unknown;
    };
    expect(sentBody.generationConfig).toEqual({
      responseMimeType: 'application/json',
      temperature: 0.1,
      maxOutputTokens: 1024,
    });
    expect(sentBody.thinkingConfig).toBeUndefined();

    expect(macros).toEqual({
      p: 23.4,
      f: 2.1,
      c: 1.5,
      na: 380,
      kcalOverride: null,
    });

    // Also verify discoverAvailableModels direct call rejects empty key
    await expect(discoverAvailableModels('   ')).rejects.toThrow(/API Key/);
  });
});
