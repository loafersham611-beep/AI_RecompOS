import { describe, expect, it } from 'vitest';
import {
  buildBackupEnvelope,
  validateBackupPayload,
} from '../src/domain/backupValidator';
import {
  buildOverridePrefill,
  cloneMealsWithNewEntryIds,
  computeBaseMacros,
  computeItemNutrition,
  computeLbmAndBmr,
  computeStepMetrics,
  createDailyLogSnapshot,
  createEmptyMeals,
  createLoggedMealItemFromFood,
  flattenLogMeals,
  formatEquivalentAmount,
  formatOneDecimal,
  getDefaultMultiplierAndStep,
  normalizeMultiplier,
  reassignScheduleOnActivityDelete,
  resolveDailyTargets,
  roundTo,
  shouldRecalculateOnSettingsChange,
  sumMealsNutrition,
} from '../src/domain/calculations';
import {
  getIsoWeekday,
  getLocalDateString,
  getTrailingDateRange,
  isValidLocalDateString,
  parseStepCountFromClipboard,
  redactSecrets,
  shiftLocalDate,
} from '../src/domain/dateAndParsers';
import {
  buildConciseReport,
  buildGeminiCoachingPrompt,
} from '../src/domain/reportBuilder';
import {
  createDefaultProfile,
  DEFAULT_ACTIVITIES,
  DEFAULT_WEEKLY_SCHEDULE,
  SEED_FOODS,
} from '../src/domain/seedData';
import {
  FOOD_CATEGORIES,
  type BusinessStoresData,
  type DailyLog,
  type FoodCategory,
} from '../src/domain/types';
import {
  appendDiagnosticLog,
  clearDiagnosticLogs,
  DIAGNOSTIC_STORAGE_KEY,
  getDiagnosticLogs,
  getDiagnosticReport,
  reloadDiagnosticLogsFromStorage,
} from '../src/storage/diagnostics';

describe('1. Seed foods, default activities & weekly schedule', () => {
  it('loads exactly 78 seed foods with 7 balanced categories and alcohol kcalOverrides', () => {
    expect(SEED_FOODS).toHaveLength(78);

    const counts: Record<FoodCategory, number> = {
      主食: 0,
      蛋豆魚肉: 0,
      蔬果堅果: 0,
      超商與補給: 0,
      飲品與酒類: 0,
      調味醬料: 0,
      辛香乾料: 0,
    };

    for (const food of SEED_FOODS) {
      counts[food.category] += 1;
      expect(food.weightBasis).toBeNull();
      expect(food.isSeed).toBe(true);
      expect(food.kcalOverride === null || typeof food.kcalOverride === 'number').toBe(true);
    }

    expect(FOOD_CATEGORIES).toHaveLength(7);
    expect(counts).toEqual({
      主食: 11,
      蛋豆魚肉: 11,
      蔬果堅果: 23,
      超商與補給: 6,
      飲品與酒類: 6,
      調味醬料: 11,
      辛香乾料: 10,
    });

    const byId = new Map(SEED_FOODS.map((f) => [f.id, f]));
    expect(byId.get('飲品_紅酒')?.kcalOverride).toBe(85);
    expect(byId.get('飲品_啤酒')?.kcalOverride).toBe(43);
    expect(byId.get('飲品_清酒')?.kcalOverride).toBe(109);
    expect(byId.get('飲品_0醣啤酒')?.kcalOverride).toBe(29);
    expect(byId.get('調味_料酒(花鵰)')?.kcalOverride).toBeNull();
    expect(byId.get('主食_毛豆')?.category).toBe('蛋豆魚肉');
    expect(byId.get('蔬果_蔥')?.category).toBe('辛香乾料');
    expect(byId.get('食品_海南雞飯糰')?.category).toBe('超商與補給');

    const overriddenCount = SEED_FOODS.filter((f) => f.kcalOverride !== null).length;
    expect(overriddenCount).toBe(4);
  });

  it('defines default activities and Mon-Sun weekly schedule per spec §3', () => {
    expect(DEFAULT_ACTIVITIES.map((a) => a.id)).toEqual([
      'weight',
      'cardio',
      'rest',
      'soccer',
    ]);
    expect(DEFAULT_WEEKLY_SCHEDULE).toEqual([
      { weekday: 1, activityId: 'weight', trainingNote: '' },
      { weekday: 2, activityId: 'weight', trainingNote: '' },
      { weekday: 3, activityId: 'cardio', trainingNote: '' },
      { weekday: 4, activityId: 'weight', trainingNote: '' },
      { weekday: 5, activityId: 'weight', trainingNote: '' },
      { weekday: 6, activityId: 'soccer', trainingNote: '' },
      { weekday: 7, activityId: 'rest', trainingNote: '' },
    ]);
  });
});

describe('2. Body composition, base macros, step eat-back & 3-tier target priority', () => {
  it('computes LBM, Katch-McArdle BMR, and all 4 goal direction multipliers', () => {
    const profile = createDefaultProfile('2026-12-03T00:00:00.000Z');
    const { lbm, bmr } = computeLbmAndBmr(profile);
    expect(lbm).toBe(57.4);
    expect(bmr).toBe(1610);

    expect(computeBaseMacros({ ...profile, goalDirection: 'recomp' })).toEqual({
      baseP: 154,
      baseF: 46,
      baseC: 168,
    });
    expect(computeBaseMacros({ ...profile, goalDirection: 'bulk' })).toEqual({
      baseP: 140,
      baseF: 63,
      baseC: 224,
    });
    expect(computeBaseMacros({ ...profile, goalDirection: 'maintain' })).toEqual({
      baseP: 126,
      baseF: 56,
      baseC: 182,
    });
    expect(computeBaseMacros({ ...profile, goalDirection: 'cut' })).toEqual({
      baseP: 154,
      baseF: 42,
      baseC: 133,
    });
  });

  it('computes step eat-back only for steps exceeding dailyStepGoal and scales by ratio', () => {
    expect(computeStepMetrics(7500, 70, 8000, 1.0)).toEqual({
      excessSteps: 0,
      stepKcalTotal: 263,
      stepEatBackKcal: 0,
      stepEatBackC: 0,
    });

    // CUJ 3: 14,000 steps, 70kg, goal 8,000, ratio 100%
    expect(computeStepMetrics(14000, 70, 8000, 1.0)).toEqual({
      excessSteps: 6000,
      stepKcalTotal: 490,
      stepEatBackKcal: 210,
      stepEatBackC: 53,
    });

    // 50% ratio
    expect(computeStepMetrics(14000, 70, 8000, 0.5)).toEqual({
      excessSteps: 6000,
      stepKcalTotal: 490,
      stepEatBackKcal: 105,
      stepEatBackC: 26,
    });
  });

  it('resolves 3-tier daily targets, sourceLabel variants, and override prefill', () => {
    const profile = createDefaultProfile('2026-12-03T00:00:00.000Z');
    const weightAct = DEFAULT_ACTIVITIES.find((a) => a.id === 'weight')!;
    const restAct = DEFAULT_ACTIVITIES.find((a) => a.id === 'rest')!;

    // Tier 3 with excess steps (CUJ 3)
    const cuj3 = resolveDailyTargets(profile, weightAct, 14000, null);
    expect(cuj3.targetP).toBe(154);
    expect(cuj3.targetF).toBe(46);
    expect(cuj3.targetC).toBe(251);
    expect(cuj3.targetNa).toBe(2000);
    expect(cuj3.targetKcal).toBe(2034);
    expect(cuj3.sourceLabel).toBe('增肌減脂 + 重訓日(+30C) + 超額步數(+53C)');

    expect(buildOverridePrefill(cuj3)).toEqual({
      targetP: 154,
      targetF: 46,
      targetC: 251,
      targetNa: 2000,
    });

    // Tier 2 manual base macro override + negative cDelta + 0 step eat-back
    const manualSnap = resolveDailyTargets(
      {
        ...profile,
        useManualMacroOverride: true,
        manualBaseP: 160,
        manualBaseF: 50,
        manualBaseC: 150,
      },
      restAct,
      6000,
      null,
    );
    expect(manualSnap.targetC).toBe(100);
    expect(manualSnap.sourceLabel).toBe('手動基準 + 休息日(-50C)');

    // Tier 1 single-day override locks targets regardless of steps/activity and enforces >= 500 Na
    const locked = resolveDailyTargets(profile, weightAct, 20000, {
      enabled: true,
      targetP: 154,
      targetF: 46,
      targetC: 180,
      targetNa: 400,
    });
    expect(locked.targetC).toBe(180);
    expect(locked.targetNa).toBe(500);
    expect(locked.targetKcal).toBe(154 * 4 + 46 * 9 + 180 * 4);
    expect(locked.sourceLabel).toBe('單日手動鎖定中');
  });
});

describe('3. IEEE-754 rounding, multipliers, category steppers & alcohol reconciliation', () => {
  it('handles IEEE-754 half-way cases and multiplier normalization cleanly', () => {
    expect(roundTo(-0, 0)).toBe(0);
    expect(formatOneDecimal(2.9 * 1.5)).toBe('4.4');
    expect(normalizeMultiplier(0.3 - 0.25)).toBe(0.05);
    expect(normalizeMultiplier(-1.2)).toBe(0);
    expect(normalizeMultiplier(Number.NaN)).toBe(0);

    expect(getDefaultMultiplierAndStep('調味醬料')).toEqual({
      defaultMultiplier: 0.05,
      step: 0.01,
    });
    expect(getDefaultMultiplierAndStep('辛香乾料')).toEqual({
      defaultMultiplier: 0.05,
      step: 0.01,
    });
    expect(getDefaultMultiplierAndStep('蛋豆魚肉')).toEqual({
      defaultMultiplier: 1.0,
      step: 0.25,
    });

    expect(formatEquivalentAmount(1.5, '100g')).toBe('= 150g');
    expect(formatEquivalentAmount(0.03, '100g')).toBe('= 3g');
    expect(formatEquivalentAmount(2.5, '100ml')).toBe('= 250ml');
    expect(formatEquivalentAmount(1.5, '顆/份')).toBe('= 1.5份');
  });

  it('reconciles CUJ 2 chicken breast, salt, and red wine kcalOverride accurately', () => {
    const chicken = SEED_FOODS.find((f) => f.id === '肉_雞胸')!;
    const salt = SEED_FOODS.find((f) => f.id === '調味_鹽')!;
    const wine = SEED_FOODS.find((f) => f.id === '飲品_紅酒')!;

    const chickenEntry = createLoggedMealItemFromFood(chicken, 1.5, 'e1');
    const saltEntry = createLoggedMealItemFromFood(salt, 0.03, 'e2');
    const wineEntry = createLoggedMealItemFromFood(wine, 1.5, 'e3');

    const chickenNut = computeItemNutrition(chickenEntry);
    expect(formatOneDecimal(chickenNut.displayP)).toBe('34.5');
    expect(formatOneDecimal(chickenNut.displayF)).toBe('4.4');
    expect(formatOneDecimal(chickenNut.displayC)).toBe('0.0');
    expect(chickenNut.displayNa).toBe(68);
    expect(chickenNut.displayKcal).toBe(177);

    const saltNut = computeItemNutrition(saltEntry);
    expect(saltNut.displayNa).toBe(1163);
    expect(saltNut.displayKcal).toBe(0);

    const wineNut = computeItemNutrition(wineEntry);
    expect(wineNut.displayKcal).toBe(128);
    expect(wineNut.displayNonMacroKcal).toBe(110);

    // Unrounded sum: 177.15 + 0 + 127.5 = 304.65 -> rounds to 305 kcal
    const dayTotals = sumMealsNutrition([chickenEntry, saltEntry, wineEntry]);
    expect(dayTotals.kcal).toBe(305);
    expect(dayTotals.nonMacroKcal).toBe(110);
  });
});

describe('4. Local calendar dates, clipboard step parser & secret redaction', () => {
  it('formats local dates without UTC drift and parses Garmin clipboard text', () => {
    const earlyMorningLocal = new Date(2026, 11, 2, 0, 30, 0);
    expect(getLocalDateString(earlyMorningLocal)).toBe('2026-12-02');
    expect(isValidLocalDateString('2026-02-29')).toBe(false);
    expect(isValidLocalDateString('not-a-date')).toBe(false);
    expect(() => shiftLocalDate('2026-02-30', 1)).toThrow();
    expect(() => shiftLocalDate('bad', 1)).toThrow();

    expect(shiftLocalDate('2026-12-01', -1)).toBe('2026-11-30');
    expect(getIsoWeekday('2026-12-06')).toBe(7); // Sunday
    expect(getIsoWeekday('2026-12-07')).toBe(1); // Monday
    expect(getTrailingDateRange('2026-12-03', 3)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);

    expect(parseStepCountFromClipboard('2026/12/02 8,432 步')).toBe(8432);
    expect(parseStepCountFromClipboard('8,432 步 21:35')).toBe(8432);
    expect(parseStepCountFromClipboard('12-02 21:35:10 Garmin 14,000')).toBe(14000);
    expect(parseStepCountFromClipboard('   ')).toBeNull();
    expect(parseStepCountFromClipboard('999999')).toBeNull();

    const leaked = 'Error with key AIzaSyD-1234567890abcdefghijk_XYZ in header';
    expect(redactSecrets(leaked)).toBe('Error with key [REDACTED_KEY] in header');
  });
});

describe('5. Concise 1/3/7-day report builder & coaching prompt', () => {
  it('excludes blank days from denominator M, handles M=0, and formats 1-day & 7-day reports', () => {
    const profile = createDefaultProfile('2026-12-07T00:00:00.000Z');
    const weightAct = DEFAULT_ACTIVITIES[0]!;
    const chicken = SEED_FOODS.find((f) => f.id === '肉_雞胸')!;
    const wine = SEED_FOODS.find((f) => f.id === '飲品_紅酒')!;

    const emptyReport = buildConciseReport({
      endDate: '2026-12-07',
      rangeDays: 7,
      profile,
      logsByDate: {},
    });
    expect(emptyReport).toContain('區間內尚無餐點紀錄');

    const logsMap = new Map<string, DailyLog>();
    const dates = getTrailingDateRange('2026-12-07', 7);
    // Log meals on 5 days, leave 1 day missing and 1 day with steps only (no meals)
    for (let i = 0; i < 5; i += 1) {
      const d = dates[i]!;
      const log = createDailyLogSnapshot(d, profile, weightAct, '深蹲', '2026-12-07T00:00:00Z');
      log.steps = 10000;
      log.targetSnapshot = resolveDailyTargets(profile, weightAct, 10000, null);
      log.meals.lunch.push(createLoggedMealItemFromFood(chicken, 2.0, `e_${i}`));
      if (i === 0) {
        log.meals.dinner.push(createLoggedMealItemFromFood(wine, 1.0, `w_${i}`));
      }
      logsMap.set(d, log);
    }
    const stepOnlyDay = createDailyLogSnapshot(
      dates[5]!,
      profile,
      weightAct,
      '',
      '2026-12-07T00:00:00Z',
    );
    stepOnlyDay.steps = 5000;
    logsMap.set(dates[5]!, stepOnlyDay);

    const sevenDayReport = buildConciseReport({
      endDate: '2026-12-07',
      rangeDays: 7,
      profile,
      logsByDate: logsMap,
    });
    expect(sevenDayReport).toContain('已記錄 5 / 7 天');
    expect(sevenDayReport).toContain('未記錄餐點（不計入平均）');
    expect(sevenDayReport).toContain('含酒精/標示差額');

    const oneDayReport = buildConciseReport({
      endDate: dates[0]!,
      rangeDays: 1,
      profile: { ...profile, smmKg: 32.5, useManualMacroOverride: true },
      logsByDate: Object.fromEntries(logsMap),
    });
    expect(oneDayReport).toContain('早餐 09:00：無');
    expect(oneDayReport).toContain('雞胸 ×2');

    // Zero target edge case -> '—'
    const zeroTargetLog = createDailyLogSnapshot(
      '2026-12-07',
      profile,
      weightAct,
      '',
      '2026-12-07T00:00:00Z',
    );
    zeroTargetLog.targetSnapshot = {
      ...zeroTargetLog.targetSnapshot,
      targetP: 0,
      targetF: 0,
      targetC: 0,
      targetKcal: 0,
    };
    zeroTargetLog.meals.breakfast.push(createLoggedMealItemFromFood(chicken, 1, 'z1'));
    const dashReport = buildConciseReport({
      endDate: '2026-12-07',
      rangeDays: 1,
      profile,
      logsByDate: { '2026-12-07': zeroTargetLog },
    });
    expect(dashReport).toContain('熱量 —｜P —｜F —｜C —');

    const prompt = buildGeminiCoachingPrompt(oneDayReport);
    expect(prompt).toContain('運動營養教練');
    expect(prompt).toContain(oneDayReport);
  });
});

describe('6. Backup envelope builder & validator', () => {
  function makeValidStores(): BusinessStoresData {
    const now = '2026-12-03T10:00:00.000Z';
    const profile = createDefaultProfile(now);
    const log = createDailyLogSnapshot(
      '2026-12-03',
      profile,
      DEFAULT_ACTIVITIES[0]!,
      '',
      now,
    );
    log.meals.breakfast.push(
      createLoggedMealItemFromFood(SEED_FOODS[0]!, 1, 'entry_1'),
    );
    return {
      profile_settings: profile,
      activities: DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
      weekly_schedule: DEFAULT_WEEKLY_SCHEDULE.map((w) => ({ ...w })),
      foods: SEED_FOODS.map((f) => ({ ...f })),
      meal_templates: [
        {
          id: 'tpl_1',
          name: '平日備餐',
          slots: {
            ...createEmptyMeals(),
            breakfast: [...log.meals.breakfast],
          },
          createdAt: now,
          updatedAt: now,
        },
      ],
      daily_logs: [log],
    };
  }

  it('validates a well-formed v1 backup and rejects invalid envelopes/constraints', () => {
    const stores = makeValidStores();
    const env = buildBackupEnvelope(stores, '2026-12-03T12:00:00.000Z');
    const okRes = validateBackupPayload(JSON.stringify(env));
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.summary).toEqual({
        dailyLogs: 1,
        foods: 78,
        activities: 4,
        templates: 1,
      });
    }

    expect(validateBackupPayload('{bad json').ok).toBe(false);
    expect(validateBackupPayload(JSON.stringify({ ...env, app: 'wrong-app' })).ok).toBe(
      false,
    );
    expect(validateBackupPayload(JSON.stringify({ ...env, schemaVersion: 2 })).ok).toBe(
      false,
    );

    // naLimit < 500 rejected
    const lowNa = structuredClone(env);
    lowNa.data.activities[0]!.naLimit = 300;
    expect(validateBackupPayload(JSON.stringify(lowNa)).ok).toBe(false);

    // Missing 'rest' activity rejected
    const noRest = structuredClone(env);
    noRest.data.activities = noRest.data.activities.filter((a) => a.id !== 'rest');
    noRest.data.weekly_schedule = noRest.data.weekly_schedule.map((w) => ({
      ...w,
      activityId: 'weight',
    }));
    expect(validateBackupPayload(JSON.stringify(noRest)).ok).toBe(false);

    // Weekly schedule referencing unknown activity rejected
    const badSchedule = structuredClone(env);
    badSchedule.data.weekly_schedule[2]!.activityId = 'act_missing';
    expect(validateBackupPayload(JSON.stringify(badSchedule)).ok).toBe(false);

    // Invalid date in daily_logs rejected
    const badDate = structuredClone(env);
    badDate.data.daily_logs[0]!.date = '2026/12/03';
    expect(validateBackupPayload(JSON.stringify(badDate)).ok).toBe(false);

    // Valid singleDayOverride, smmKg, targetPbfPercent, and all weightBasis values accepted
    const richEnv = buildBackupEnvelope(stores);
    richEnv.data.profile_settings.sex = 'female';
    richEnv.data.profile_settings.smmKg = 28.5;
    richEnv.data.profile_settings.targetPbfPercent = 16.0;
    richEnv.data.foods[0]!.weightBasis = 'raw';
    richEnv.data.foods[1]!.weightBasis = 'cooked';
    richEnv.data.foods[2]!.weightBasis = 'dry';
    richEnv.data.foods[3]!.weightBasis = 'packaged';
    richEnv.data.daily_logs[0]!.singleDayOverride = {
      enabled: true,
      targetP: 140,
      targetF: 45,
      targetC: 160,
      targetNa: 1800,
    };
    expect(validateBackupPayload(JSON.stringify(richEnv)).ok).toBe(true);

    // Exhaustive rejection cases across top-level, profile, activities, schedule, foods, templates, daily_logs
    expect(validateBackupPayload('[]').ok).toBe(false);
    expect(validateBackupPayload(JSON.stringify({ ...env, exportedAt: '' })).ok).toBe(
      false,
    );
    expect(validateBackupPayload(JSON.stringify({ ...env, data: null })).ok).toBe(false);

    const mutateAndReject = (mutator: (draft: typeof env) => void) => {
      const draft = structuredClone(env);
      mutator(draft);
      expect(validateBackupPayload(JSON.stringify(draft)).ok).toBe(false);
    };

    mutateAndReject((d) => {
      (d.data as unknown as Record<string, unknown>).profile_settings = null;
    });
    mutateAndReject((d) => {
      (d.data.profile_settings as unknown as Record<string, unknown>).key = 'other';
    });
    mutateAndReject((d) => {
      (d.data.profile_settings as unknown as Record<string, unknown>).sex = 'invalid';
    });
    mutateAndReject((d) => {
      d.data.profile_settings.age = 0;
    });
    mutateAndReject((d) => {
      d.data.profile_settings.heightCm = 300;
    });
    mutateAndReject((d) => {
      d.data.profile_settings.weightKg = -5;
    });
    mutateAndReject((d) => {
      d.data.profile_settings.smmKg = -1;
    });
    mutateAndReject((d) => {
      d.data.profile_settings.pbfPercent = 105;
    });
    mutateAndReject((d) => {
      d.data.profile_settings.targetPbfPercent = 100;
    });
    mutateAndReject((d) => {
      (d.data.profile_settings as unknown as Record<string, unknown>).goalDirection =
        'unknown';
    });
    mutateAndReject((d) => {
      (
        d.data.profile_settings as unknown as Record<string, unknown>
      ).useManualMacroOverride = 'yes';
    });
    mutateAndReject((d) => {
      d.data.profile_settings.manualBaseP = -1;
    });
    mutateAndReject((d) => {
      d.data.profile_settings.dailyStepGoal = -10;
    });
    mutateAndReject((d) => {
      d.data.profile_settings.stepEatBackRatio = 1.5;
    });
    mutateAndReject((d) => {
      (d.data.profile_settings as unknown as Record<string, unknown>).updatedAt = 123;
    });

    mutateAndReject((d) => {
      d.data.activities = [];
    });
    mutateAndReject((d) => {
      (d.data.activities as unknown[])[0] = null;
    });
    mutateAndReject((d) => {
      d.data.activities[0]!.id = d.data.activities[1]!.id;
    });

    mutateAndReject((d) => {
      d.data.weekly_schedule = d.data.weekly_schedule.slice(0, 6);
    });
    mutateAndReject((d) => {
      (d.data.weekly_schedule as unknown[])[0] = null;
    });
    mutateAndReject((d) => {
      d.data.weekly_schedule[0]!.trainingNote = 'x'.repeat(65);
    });
    mutateAndReject((d) => {
      d.data.weekly_schedule[1]!.weekday = 1;
    });

    mutateAndReject((d) => {
      (d.data as unknown as Record<string, unknown>).foods = 'not-array';
    });
    mutateAndReject((d) => {
      (d.data.foods as unknown[])[0] = null;
    });
    mutateAndReject((d) => {
      (d.data.foods[0] as unknown as Record<string, unknown>).kcalOverride = -5;
    });
    mutateAndReject((d) => {
      d.data.foods[1]!.id = d.data.foods[0]!.id;
    });

    mutateAndReject((d) => {
      (d.data as unknown as Record<string, unknown>).meal_templates = null;
    });
    mutateAndReject((d) => {
      (d.data.meal_templates as unknown[])[0] = null;
    });
    mutateAndReject((d) => {
      d.data.meal_templates[0]!.name = '   ';
    });
    mutateAndReject((d) => {
      (d.data.meal_templates[0] as unknown as Record<string, unknown>).slots = null;
    });
    mutateAndReject((d) => {
      (d.data.meal_templates[0]!.slots as unknown as Record<string, unknown>).breakfast =
        'bad';
    });
    mutateAndReject((d) => {
      (d.data.meal_templates[0]!.slots.breakfast as unknown[])[0] = null;
    });
    mutateAndReject((d) => {
      d.data.meal_templates[0]!.slots.breakfast[0]!.multiplier = -1;
    });
    mutateAndReject((d) => {
      d.data.meal_templates.push({ ...d.data.meal_templates[0]! });
    });

    mutateAndReject((d) => {
      (d.data as unknown as Record<string, unknown>).daily_logs = {};
    });
    mutateAndReject((d) => {
      (d.data.daily_logs as unknown[])[0] = null;
    });
    mutateAndReject((d) => {
      d.data.daily_logs.push({ ...d.data.daily_logs[0]! });
    });
    mutateAndReject((d) => {
      d.data.daily_logs[0]!.activitySnapshot.naLimit = 400;
    });
    mutateAndReject((d) => {
      d.data.daily_logs[0]!.singleDayOverride = {
        enabled: true,
        targetP: 100,
        targetF: 40,
        targetC: 120,
        targetNa: 300,
      };
    });
    mutateAndReject((d) => {
      (d.data.daily_logs[0] as unknown as Record<string, unknown>).targetSnapshot = null;
    });
    mutateAndReject((d) => {
      d.data.daily_logs[0]!.targetSnapshot.targetNa = 200;
    });
    mutateAndReject((d) => {
      (d.data.daily_logs[0] as unknown as Record<string, unknown>).meals = null;
    });
  });
});

describe('7. Schedule reassignment, snapshot freeze predicates, meal cloning & diagnostics', () => {
  it('reassigns deleted activities to rest, checks recalculate predicates, and clones meal IDs', () => {
    const customSchedule = DEFAULT_WEEKLY_SCHEDULE.map((entry) =>
      entry.weekday === 3 ? { ...entry, activityId: 'act_custom' } : entry,
    );
    const reassigned = reassignScheduleOnActivityDelete(customSchedule, 'act_custom');
    expect(reassigned.find((e) => e.weekday === 3)?.activityId).toBe('rest');

    const profile = createDefaultProfile('2026-12-03T00:00:00Z');
    const pastLog = createDailyLogSnapshot(
      '2026-12-02',
      profile,
      DEFAULT_ACTIVITIES[0]!,
      '',
    );
    const todayLog = createDailyLogSnapshot(
      '2026-12-03',
      profile,
      DEFAULT_ACTIVITIES[0]!,
      '',
    );
    const lockedTodayLog: DailyLog = {
      ...todayLog,
      singleDayOverride: {
        enabled: true,
        targetP: 150,
        targetF: 50,
        targetC: 180,
        targetNa: 2000,
      },
    };

    expect(shouldRecalculateOnSettingsChange(pastLog, '2026-12-03')).toBe(false);
    expect(shouldRecalculateOnSettingsChange(todayLog, '2026-12-03')).toBe(true);
    expect(shouldRecalculateOnSettingsChange(lockedTodayLog, '2026-12-03')).toBe(false);

    todayLog.meals.breakfast.push(
      createLoggedMealItemFromFood(SEED_FOODS[0]!, 1, 'orig_1'),
    );
    let seq = 0;
    const cloned = cloneMealsWithNewEntryIds(todayLog.meals, () => {
      seq += 1;
      return `new_${seq}`;
    });
    expect(flattenLogMeals(cloned)[0]?.entryId).toBe('new_1');
    expect(flattenLogMeals(todayLog.meals)[0]?.entryId).toBe('orig_1');
  });

  it('stores up to 50 redacted diagnostic entries in memory + localStorage without IndexedDB', () => {
    clearDiagnosticLogs();
    expect(getDiagnosticReport()).toContain('目前尚無錯誤診斷紀錄');

    for (let i = 1; i <= 55; i += 1) {
      appendDiagnosticLog(
        'test',
        `Entry ${i} key=AIzaSyAbcdefghijklmnopqrstuvwxyz1234`,
        `2026-12-03T00:00:${String(i % 60).padStart(2, '0')}Z`,
      );
    }

    const logs = getDiagnosticLogs();
    expect(logs).toHaveLength(50);
    expect(logs[0]?.message).toContain('Entry 6');
    expect(logs[49]?.message).toContain('[REDACTED_KEY]');
    expect(logs[49]?.message).not.toContain('AIzaSy');

    const rawStored = localStorage.getItem(DIAGNOSTIC_STORAGE_KEY);
    expect(rawStored).toBeTruthy();
    expect(getDiagnosticReport()).toContain('[REDACTED_KEY]');
    reloadDiagnosticLogsFromStorage();
    expect(getDiagnosticLogs()).toHaveLength(50);

    // Fallback to in-memory buffer when localStorage throws
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem() {
          throw new Error('SecurityError');
        },
        setItem() {
          throw new Error('QuotaExceededError');
        },
        removeItem() {
          throw new Error('SecurityError');
        },
      },
      configurable: true,
      writable: true,
    });
    appendDiagnosticLog('fallback', 'Still works in memory');
    expect(getDiagnosticLogs()[49]?.message).toBe('Still works in memory');
    reloadDiagnosticLogsFromStorage();
    clearDiagnosticLogs();
    expect(getDiagnosticLogs()).toHaveLength(0);
  });
});
