import { isValidLocalDateString } from './dateAndParsers';
import {
  FOOD_CATEGORIES,
  FOOD_UNITS,
  MEAL_SLOTS,
  type Activity,
  type ActivitySnapshot,
  type BackupCounts,
  type BackupEnvelopeV1,
  type BusinessStoresData,
  type DailyLog,
  type DailyTargetSnapshot,
  type FoodCategory,
  type FoodItem,
  type FoodUnit,
  type GoalDirection,
  type IsoWeekday,
  type LoggedMealItem,
  type MealSlotId,
  type MealTemplate,
  type ProfileSettings,
  type SingleDayOverride,
  type WeeklyScheduleEntry,
  type WeightBasis,
} from './types';

export type BackupValidationResult =
  | {
      ok: true;
      envelope: BackupEnvelopeV1;
      summary: BackupCounts;
    }
  | {
      ok: false;
      error: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isGoalDirection(value: unknown): value is GoalDirection {
  return value === 'bulk' || value === 'recomp' || value === 'maintain' || value === 'cut';
}

function isFoodCategory(value: unknown): value is FoodCategory {
  return typeof value === 'string' && (FOOD_CATEGORIES as readonly string[]).includes(value);
}

function isFoodUnit(value: unknown): value is FoodUnit {
  return typeof value === 'string' && (FOOD_UNITS as readonly string[]).includes(value);
}

function isWeightBasisOrNull(value: unknown): value is WeightBasis | null {
  return (
    value === null ||
    value === 'raw' ||
    value === 'cooked' ||
    value === 'dry' ||
    value === 'packaged'
  );
}

function validateProfileSettings(raw: unknown): ProfileSettings | string {
  if (!isRecord(raw)) {
    return '備份檔缺少個人設定（profile_settings）。';
  }
  if (raw.key !== 'singleton') {
    return '個人設定主鍵（profile_settings.key）必須為 singleton。';
  }
  if (raw.sex !== 'male' && raw.sex !== 'female') {
    return '個人設定性別欄位（sex）格式錯誤。';
  }
  if (!isFiniteNumber(raw.age) || raw.age <= 0 || raw.age > 120) {
    return '個人設定年齡欄位（age）超出有效範圍。';
  }
  if (!isFiniteNumber(raw.heightCm) || raw.heightCm <= 0 || raw.heightCm > 260) {
    return '個人設定身高欄位（heightCm）超出有效範圍。';
  }
  if (!isFiniteNumber(raw.weightKg) || raw.weightKg <= 0 || raw.weightKg > 400) {
    return '個人設定體重欄位（weightKg）超出有效範圍。';
  }
  if (raw.smmKg !== null && (!isFiniteNumber(raw.smmKg) || raw.smmKg < 0)) {
    return '骨骼肌重（smmKg）必須為 null 或非負數。';
  }
  if (!isFiniteNumber(raw.pbfPercent) || raw.pbfPercent < 0 || raw.pbfPercent >= 100) {
    return '體脂率（pbfPercent）超出有效範圍（0～100）。';
  }
  if (
    raw.targetPbfPercent !== null &&
    (!isFiniteNumber(raw.targetPbfPercent) ||
      raw.targetPbfPercent < 0 ||
      raw.targetPbfPercent >= 100)
  ) {
    return '目標體脂率（targetPbfPercent）必須為 null 或 0～100 數值。';
  }
  if (!isGoalDirection(raw.goalDirection)) {
    return '目標方向（goalDirection）格式錯誤。';
  }
  if (typeof raw.useManualMacroOverride !== 'boolean') {
    return '手動基準開關（useManualMacroOverride）格式錯誤。';
  }
  if (
    !isNonNegativeNumber(raw.manualBaseP) ||
    !isNonNegativeNumber(raw.manualBaseF) ||
    !isNonNegativeNumber(raw.manualBaseC)
  ) {
    return '手動基準營養素（manualBaseP/F/C）必須為非負數。';
  }
  if (!isNonNegativeNumber(raw.dailyStepGoal)) {
    return '每日步數目標（dailyStepGoal）必須為非負數。';
  }
  if (
    !isFiniteNumber(raw.stepEatBackRatio) ||
    raw.stepEatBackRatio < 0 ||
    raw.stepEatBackRatio > 1
  ) {
    return '超額步數回補比例（stepEatBackRatio）必須介於 0.0 至 1.0。';
  }
  if (
    !isFiniteNumber(raw.seedInitializedVersion) ||
    typeof raw.lastBackupAt !== 'string' ||
    typeof raw.hasUnsavedChangesSinceBackup !== 'boolean' ||
    typeof raw.updatedAt !== 'string'
  ) {
    return '個人設定中繼欄位（seedInitializedVersion / lastBackupAt / updatedAt）格式錯誤。';
  }

  return {
    key: 'singleton',
    sex: raw.sex,
    age: raw.age,
    heightCm: raw.heightCm,
    weightKg: raw.weightKg,
    smmKg: raw.smmKg,
    pbfPercent: raw.pbfPercent,
    targetPbfPercent: raw.targetPbfPercent,
    goalDirection: raw.goalDirection,
    useManualMacroOverride: raw.useManualMacroOverride,
    manualBaseP: raw.manualBaseP,
    manualBaseF: raw.manualBaseF,
    manualBaseC: raw.manualBaseC,
    dailyStepGoal: raw.dailyStepGoal,
    stepEatBackRatio: raw.stepEatBackRatio,
    seedInitializedVersion: raw.seedInitializedVersion,
    lastBackupAt: raw.lastBackupAt,
    hasUnsavedChangesSinceBackup: raw.hasUnsavedChangesSinceBackup,
    updatedAt: raw.updatedAt,
  };
}

function validateActivities(raw: unknown): Activity[] | string {
  if (!Array.isArray(raw) || raw.length === 0) {
    return '備份檔活動清單（activities）不可為空。';
  }

  const seenIds = new Set<string>();
  const result: Activity[] = [];

  for (const item of raw) {
    if (!isRecord(item)) {
      return '活動項目結構錯誤。';
    }
    if (
      typeof item.id !== 'string' ||
      item.id.trim().length === 0 ||
      typeof item.icon !== 'string' ||
      typeof item.name !== 'string' ||
      item.name.trim().length === 0 ||
      !isFiniteNumber(item.cDelta) ||
      item.cDelta < -300 ||
      item.cDelta > 500 ||
      !isFiniteNumber(item.naLimit) ||
      item.naLimit < 500 ||
      item.naLimit > 10000 ||
      typeof item.isDefault !== 'boolean' ||
      !isFiniteNumber(item.sortOrder)
    ) {
      return '活動項目欄位格式錯誤（鈉上限 naLimit 須介於 500～10000，碳水調整 cDelta 須介於 -300～+500）。';
    }
    if (seenIds.has(item.id)) {
      return `活動清單包含重複 ID：${item.id}`;
    }
    seenIds.add(item.id);
    result.push({
      id: item.id,
      icon: item.icon,
      name: item.name,
      cDelta: item.cDelta,
      naLimit: item.naLimit,
      isDefault: item.isDefault,
      sortOrder: item.sortOrder,
    });
  }

  if (!seenIds.has('rest')) {
    return '活動清單缺少保底「休息日（rest）」項目。';
  }

  return result;
}

function validateWeeklySchedule(
  raw: unknown,
  validActivityIds: ReadonlySet<string>,
): WeeklyScheduleEntry[] | string {
  if (!Array.isArray(raw) || raw.length !== 7) {
    return '週課表（weekly_schedule）必須完整涵蓋週一至週日共 7 筆。';
  }

  const seenWeekdays = new Set<number>();
  const result: WeeklyScheduleEntry[] = [];

  for (const item of raw) {
    if (!isRecord(item)) {
      return '週課表項目結構錯誤。';
    }
    const weekday = item.weekday;
    if (
      typeof weekday !== 'number' ||
      !Number.isInteger(weekday) ||
      weekday < 1 ||
      weekday > 7 ||
      typeof item.activityId !== 'string' ||
      typeof item.trainingNote !== 'string' ||
      item.trainingNote.length > 60
    ) {
      return '週課表欄位格式錯誤（星期須為 1～7，備註上限 60 字）。';
    }
    if (!validActivityIds.has(item.activityId)) {
      return `週課表星期 ${weekday} 參照了不存在的活動 ID：${item.activityId}`;
    }
    if (seenWeekdays.has(weekday)) {
      return `週課表包含重複星期：${weekday}`;
    }
    seenWeekdays.add(weekday);
    result.push({
      weekday: weekday as IsoWeekday,
      activityId: item.activityId,
      trainingNote: item.trainingNote,
    });
  }

  return result;
}

function validateFoods(raw: unknown): FoodItem[] | string {
  if (!Array.isArray(raw)) {
    return '食材清單（foods）格式錯誤。';
  }

  const seenIds = new Set<string>();
  const result: FoodItem[] = [];

  for (const item of raw) {
    if (!isRecord(item)) {
      return '食材項目結構錯誤。';
    }
    if (
      typeof item.id !== 'string' ||
      item.id.trim().length === 0 ||
      !isFoodCategory(item.category) ||
      typeof item.name !== 'string' ||
      item.name.trim().length === 0 ||
      !isFoodUnit(item.unit) ||
      !isWeightBasisOrNull(item.weightBasis) ||
      !isNonNegativeNumber(item.p) ||
      !isNonNegativeNumber(item.f) ||
      !isNonNegativeNumber(item.c) ||
      !isNonNegativeNumber(item.na) ||
      (item.kcalOverride !== null && !isNonNegativeNumber(item.kcalOverride)) ||
      typeof item.isSeed !== 'boolean' ||
      typeof item.updatedAt !== 'string'
    ) {
      return '食材項目欄位格式錯誤。';
    }
    if (seenIds.has(item.id)) {
      return `食材清單包含重複 ID：${item.id}`;
    }
    seenIds.add(item.id);
    result.push({
      id: item.id,
      category: item.category,
      name: item.name,
      unit: item.unit,
      weightBasis: item.weightBasis,
      p: item.p,
      f: item.f,
      c: item.c,
      na: item.na,
      kcalOverride: item.kcalOverride,
      isSeed: item.isSeed,
      updatedAt: item.updatedAt,
    });
  }

  return result;
}

function validateLoggedMealItem(raw: unknown): LoggedMealItem | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.entryId !== 'string' ||
    raw.entryId.length === 0 ||
    typeof raw.foodId !== 'string' ||
    raw.foodId.length === 0 ||
    typeof raw.nameSnapshot !== 'string' ||
    !isFoodCategory(raw.categorySnapshot) ||
    !isFoodUnit(raw.unitSnapshot) ||
    !isNonNegativeNumber(raw.pPerUnit) ||
    !isNonNegativeNumber(raw.fPerUnit) ||
    !isNonNegativeNumber(raw.cPerUnit) ||
    !isNonNegativeNumber(raw.naPerUnit) ||
    (raw.kcalOverridePerUnit !== null && !isNonNegativeNumber(raw.kcalOverridePerUnit)) ||
    !isNonNegativeNumber(raw.multiplier)
  ) {
    return null;
  }

  return {
    entryId: raw.entryId,
    foodId: raw.foodId,
    nameSnapshot: raw.nameSnapshot,
    categorySnapshot: raw.categorySnapshot,
    unitSnapshot: raw.unitSnapshot,
    pPerUnit: raw.pPerUnit,
    fPerUnit: raw.fPerUnit,
    cPerUnit: raw.cPerUnit,
    naPerUnit: raw.naPerUnit,
    kcalOverridePerUnit: raw.kcalOverridePerUnit,
    multiplier: raw.multiplier,
  };
}

function validateMealsMap(raw: unknown): Record<MealSlotId, LoggedMealItem[]> | null {
  if (!isRecord(raw)) {
    return null;
  }
  const result = {} as Record<MealSlotId, LoggedMealItem[]>;
  for (const slot of MEAL_SLOTS) {
    const slotArr = raw[slot.id];
    if (!Array.isArray(slotArr)) {
      return null;
    }
    const items: LoggedMealItem[] = [];
    for (const rawItem of slotArr) {
      const validated = validateLoggedMealItem(rawItem);
      if (!validated) {
        return null;
      }
      items.push(validated);
    }
    result[slot.id] = items;
  }
  return result;
}

function validateMealTemplates(raw: unknown): MealTemplate[] | string {
  if (!Array.isArray(raw)) {
    return '餐單範本清單（meal_templates）格式錯誤。';
  }
  const seenIds = new Set<string>();
  const result: MealTemplate[] = [];

  for (const item of raw) {
    if (!isRecord(item)) {
      return '餐單範本結構錯誤。';
    }
    const slots = validateMealsMap(item.slots);
    if (
      typeof item.id !== 'string' ||
      item.id.trim().length === 0 ||
      typeof item.name !== 'string' ||
      item.name.trim().length === 0 ||
      !slots ||
      typeof item.createdAt !== 'string' ||
      typeof item.updatedAt !== 'string'
    ) {
      return '餐單範本欄位格式錯誤。';
    }
    if (seenIds.has(item.id)) {
      return `餐單範本包含重複 ID：${item.id}`;
    }
    seenIds.add(item.id);
    result.push({
      id: item.id,
      name: item.name,
      slots,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }

  return result;
}

function validateTargetSnapshot(raw: unknown): DailyTargetSnapshot | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    !isFiniteNumber(raw.weightKg) ||
    raw.weightKg <= 0 ||
    !isNonNegativeNumber(raw.pbfPercent) ||
    !isNonNegativeNumber(raw.bmr) ||
    !isGoalDirection(raw.goalDirection) ||
    typeof raw.useManualMacroOverride !== 'boolean' ||
    !isNonNegativeNumber(raw.baseP) ||
    !isNonNegativeNumber(raw.baseF) ||
    !isNonNegativeNumber(raw.baseC) ||
    !isNonNegativeNumber(raw.dailyStepGoal) ||
    !isFiniteNumber(raw.stepEatBackRatio) ||
    raw.stepEatBackRatio < 0 ||
    raw.stepEatBackRatio > 1 ||
    !isNonNegativeNumber(raw.stepKcalTotal) ||
    !isNonNegativeNumber(raw.stepEatBackKcal) ||
    !isNonNegativeNumber(raw.stepEatBackC) ||
    !isNonNegativeNumber(raw.targetP) ||
    !isNonNegativeNumber(raw.targetF) ||
    !isNonNegativeNumber(raw.targetC) ||
    !isFiniteNumber(raw.targetNa) ||
    raw.targetNa < 500 ||
    !isNonNegativeNumber(raw.targetKcal) ||
    typeof raw.sourceLabel !== 'string'
  ) {
    return null;
  }

  return {
    weightKg: raw.weightKg,
    pbfPercent: raw.pbfPercent,
    bmr: raw.bmr,
    goalDirection: raw.goalDirection,
    useManualMacroOverride: raw.useManualMacroOverride,
    baseP: raw.baseP,
    baseF: raw.baseF,
    baseC: raw.baseC,
    dailyStepGoal: raw.dailyStepGoal,
    stepEatBackRatio: raw.stepEatBackRatio,
    stepKcalTotal: raw.stepKcalTotal,
    stepEatBackKcal: raw.stepEatBackKcal,
    stepEatBackC: raw.stepEatBackC,
    targetP: raw.targetP,
    targetF: raw.targetF,
    targetC: raw.targetC,
    targetNa: raw.targetNa,
    targetKcal: raw.targetKcal,
    sourceLabel: raw.sourceLabel,
  };
}

function validateDailyLogs(raw: unknown): DailyLog[] | string {
  if (!Array.isArray(raw)) {
    return '每日紀錄（daily_logs）格式錯誤。';
  }
  const seenDates = new Set<string>();
  const result: DailyLog[] = [];

  for (const item of raw) {
    if (!isRecord(item)) {
      return '每日紀錄結構錯誤。';
    }
    if (typeof item.date !== 'string' || !isValidLocalDateString(item.date)) {
      return `每日紀錄包含無效的日期格式：${String(item.date)}`;
    }
    if (seenDates.has(item.date)) {
      return `每日紀錄包含重複日期：${item.date}`;
    }
    if (
      typeof item.activityId !== 'string' ||
      !isRecord(item.activitySnapshot) ||
      typeof item.activitySnapshot.name !== 'string' ||
      typeof item.activitySnapshot.icon !== 'string' ||
      !isFiniteNumber(item.activitySnapshot.cDelta) ||
      !isFiniteNumber(item.activitySnapshot.naLimit) ||
      item.activitySnapshot.naLimit < 500 ||
      typeof item.trainingNote !== 'string' ||
      !isNonNegativeNumber(item.steps) ||
      typeof item.updatedAt !== 'string'
    ) {
      return `日期 ${item.date} 的活動或步數欄位格式錯誤。`;
    }

    let singleDayOverride: SingleDayOverride | null = null;
    if (item.singleDayOverride !== null) {
      if (
        !isRecord(item.singleDayOverride) ||
        typeof item.singleDayOverride.enabled !== 'boolean' ||
        !isNonNegativeNumber(item.singleDayOverride.targetP) ||
        !isNonNegativeNumber(item.singleDayOverride.targetF) ||
        !isNonNegativeNumber(item.singleDayOverride.targetC) ||
        !isFiniteNumber(item.singleDayOverride.targetNa) ||
        item.singleDayOverride.targetNa < 500
      ) {
        return `日期 ${item.date} 的單日目標鎖定欄位格式錯誤。`;
      }
      singleDayOverride = {
        enabled: item.singleDayOverride.enabled,
        targetP: item.singleDayOverride.targetP,
        targetF: item.singleDayOverride.targetF,
        targetC: item.singleDayOverride.targetC,
        targetNa: item.singleDayOverride.targetNa,
      };
    }

    const targetSnapshot = validateTargetSnapshot(item.targetSnapshot);
    if (!targetSnapshot) {
      return `日期 ${item.date} 的目標快照（targetSnapshot）格式錯誤。`;
    }

    const meals = validateMealsMap(item.meals);
    if (!meals) {
      return `日期 ${item.date} 的餐次餐點明細格式錯誤。`;
    }

    const activitySnapshot: ActivitySnapshot = {
      name: item.activitySnapshot.name,
      icon: item.activitySnapshot.icon,
      cDelta: item.activitySnapshot.cDelta,
      naLimit: item.activitySnapshot.naLimit,
    };

    seenDates.add(item.date);
    result.push({
      date: item.date,
      activityId: item.activityId,
      activitySnapshot,
      trainingNote: item.trainingNote,
      steps: item.steps,
      singleDayOverride,
      targetSnapshot,
      meals,
      updatedAt: item.updatedAt,
    });
  }

  return result;
}

export function buildBackupEnvelope(
  stores: BusinessStoresData,
  nowIso: string = new Date().toISOString(),
): BackupEnvelopeV1 {
  return {
    app: 'daily-meal-log-3',
    schemaVersion: 1,
    exportedAt: nowIso,
    counts: {
      dailyLogs: stores.daily_logs.length,
      foods: stores.foods.length,
      activities: stores.activities.length,
      templates: stores.meal_templates.length,
    },
    data: stores,
  };
}

export function validateBackupPayload(rawText: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: '備份檔不是有效的 JSON 格式。' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: '備份檔頂層結構必須為 JSON 物件。' };
  }

  if (parsed.app !== 'daily-meal-log-3') {
    return {
      ok: false,
      error: '備份檔應用程式識別碼不符（須為 daily-meal-log-3）。',
    };
  }

  if (parsed.schemaVersion !== 1) {
    return {
      ok: false,
      error: '不支援的備份檔結構版本（目前僅支援 schemaVersion = 1）。',
    };
  }

  if (typeof parsed.exportedAt !== 'string' || parsed.exportedAt.trim().length === 0) {
    return { ok: false, error: '備份檔缺少匯出時間（exportedAt）。' };
  }

  if (!isRecord(parsed.data)) {
    return { ok: false, error: '備份檔缺少資料區塊（data）。' };
  }

  const profileOrErr = validateProfileSettings(parsed.data.profile_settings);
  if (typeof profileOrErr === 'string') {
    return { ok: false, error: profileOrErr };
  }

  const activitiesOrErr = validateActivities(parsed.data.activities);
  if (typeof activitiesOrErr === 'string') {
    return { ok: false, error: activitiesOrErr };
  }

  const activityIdSet = new Set(activitiesOrErr.map((act) => act.id));
  const scheduleOrErr = validateWeeklySchedule(
    parsed.data.weekly_schedule,
    activityIdSet,
  );
  if (typeof scheduleOrErr === 'string') {
    return { ok: false, error: scheduleOrErr };
  }

  const foodsOrErr = validateFoods(parsed.data.foods);
  if (typeof foodsOrErr === 'string') {
    return { ok: false, error: foodsOrErr };
  }

  const templatesOrErr = validateMealTemplates(parsed.data.meal_templates);
  if (typeof templatesOrErr === 'string') {
    return { ok: false, error: templatesOrErr };
  }

  const logsOrErr = validateDailyLogs(parsed.data.daily_logs);
  if (typeof logsOrErr === 'string') {
    return { ok: false, error: logsOrErr };
  }

  const summary: BackupCounts = {
    dailyLogs: logsOrErr.length,
    foods: foodsOrErr.length,
    activities: activitiesOrErr.length,
    templates: templatesOrErr.length,
  };

  const envelope: BackupEnvelopeV1 = {
    app: 'daily-meal-log-3',
    schemaVersion: 1,
    exportedAt: parsed.exportedAt,
    counts: summary,
    data: {
      profile_settings: profileOrErr,
      activities: activitiesOrErr,
      weekly_schedule: scheduleOrErr,
      foods: foodsOrErr,
      meal_templates: templatesOrErr,
      daily_logs: logsOrErr,
    },
  };

  return { ok: true, envelope, summary };
}
