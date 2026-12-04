import { GOAL_LABELS, GOAL_MULTIPLIERS } from './seedData';
import type {
  Activity,
  DailyLog,
  DailyTargetSnapshot,
  FoodCategory,
  FoodItem,
  FoodUnit,
  LoggedMealItem,
  MealSlotId,
  ProfileSettings,
  SingleDayOverride,
  WeeklyScheduleEntry,
} from './types';

export function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatOneDecimal(value: number): string {
  return roundTo(value, 1).toFixed(1);
}

export function computeLbmAndBmr(
  profile: Pick<ProfileSettings, 'weightKg' | 'pbfPercent'>,
): { rawLbm: number; lbm: number; bmr: number } {
  const rawLbm = profile.weightKg * (1 - profile.pbfPercent / 100);
  const lbm = roundTo(rawLbm, 1);
  const bmr = roundTo(370 + 21.6 * rawLbm, 0);
  return { rawLbm, lbm, bmr };
}

export function computeBaseMacros(
  profile: Pick<
    ProfileSettings,
    | 'weightKg'
    | 'goalDirection'
    | 'useManualMacroOverride'
    | 'manualBaseP'
    | 'manualBaseF'
    | 'manualBaseC'
  >,
): { baseP: number; baseF: number; baseC: number } {
  if (profile.useManualMacroOverride) {
    return {
      baseP: Math.max(0, roundTo(profile.manualBaseP, 0)),
      baseF: Math.max(0, roundTo(profile.manualBaseF, 0)),
      baseC: Math.max(0, roundTo(profile.manualBaseC, 0)),
    };
  }

  const mult = GOAL_MULTIPLIERS[profile.goalDirection];
  return {
    baseP: Math.max(0, roundTo(profile.weightKg * mult.p, 0)),
    baseF: Math.max(0, roundTo(profile.weightKg * mult.f, 0)),
    baseC: Math.max(0, roundTo(profile.weightKg * mult.c, 0)),
  };
}

export function computeStepMetrics(
  steps: number,
  weightKg: number,
  dailyStepGoal: number,
  stepEatBackRatio: number,
): {
  excessSteps: number;
  stepKcalTotal: number;
  stepEatBackKcal: number;
  stepEatBackC: number;
} {
  const safeSteps = Math.max(0, roundTo(steps, 0));
  const safeGoal = Math.max(0, roundTo(dailyStepGoal, 0));
  const safeRatio = Math.min(1, Math.max(0, stepEatBackRatio));

  const stepKcalTotal = roundTo(safeSteps * weightKg * 0.0005, 0);
  const excessSteps = Math.max(0, safeSteps - safeGoal);
  const stepEatBackKcal = roundTo(excessSteps * weightKg * 0.0005 * safeRatio, 0);
  const stepEatBackC = roundTo(stepEatBackKcal / 4, 0);

  return {
    excessSteps,
    stepKcalTotal,
    stepEatBackKcal,
    stepEatBackC,
  };
}

export function resolveDailyTargets(
  profile: Pick<
    ProfileSettings,
    | 'weightKg'
    | 'pbfPercent'
    | 'goalDirection'
    | 'useManualMacroOverride'
    | 'manualBaseP'
    | 'manualBaseF'
    | 'manualBaseC'
    | 'dailyStepGoal'
    | 'stepEatBackRatio'
  >,
  activity: Pick<Activity, 'name' | 'cDelta' | 'naLimit'>,
  steps: number,
  singleDayOverride: SingleDayOverride | null,
): DailyTargetSnapshot {
  const { bmr } = computeLbmAndBmr(profile);
  const { baseP, baseF, baseC } = computeBaseMacros(profile);
  const { stepKcalTotal, stepEatBackKcal, stepEatBackC } = computeStepMetrics(
    steps,
    profile.weightKg,
    profile.dailyStepGoal,
    profile.stepEatBackRatio,
  );

  if (singleDayOverride?.enabled) {
    const targetP = Math.max(0, roundTo(singleDayOverride.targetP, 0));
    const targetF = Math.max(0, roundTo(singleDayOverride.targetF, 0));
    const targetC = Math.max(0, roundTo(singleDayOverride.targetC, 0));
    const targetNa = Math.max(500, roundTo(singleDayOverride.targetNa, 0));
    const targetKcal = roundTo(targetP * 4 + targetF * 9 + targetC * 4, 0);

    return {
      weightKg: profile.weightKg,
      pbfPercent: profile.pbfPercent,
      bmr,
      goalDirection: profile.goalDirection,
      useManualMacroOverride: profile.useManualMacroOverride,
      baseP,
      baseF,
      baseC,
      dailyStepGoal: profile.dailyStepGoal,
      stepEatBackRatio: profile.stepEatBackRatio,
      stepKcalTotal,
      stepEatBackKcal,
      stepEatBackC,
      targetP,
      targetF,
      targetC,
      targetNa,
      targetKcal,
      sourceLabel: '單日手動鎖定中',
    };
  }

  const cDelta = roundTo(activity.cDelta, 0);
  const targetP = baseP;
  const targetF = baseF;
  const targetC = Math.max(0, roundTo(baseC + cDelta + stepEatBackC, 0));
  const targetNa = Math.max(500, roundTo(activity.naLimit, 0));
  const targetKcal = roundTo(targetP * 4 + targetF * 9 + targetC * 4, 0);

  const baseName = profile.useManualMacroOverride
    ? '手動基準'
    : GOAL_LABELS[profile.goalDirection];
  const signedDelta = cDelta >= 0 ? `+${cDelta}` : `${cDelta}`;
  const stepSuffix = stepEatBackC > 0 ? ` + 超額步數(+${stepEatBackC}C)` : '';
  const sourceLabel = `${baseName} + ${activity.name}(${signedDelta}C)${stepSuffix}`;

  return {
    weightKg: profile.weightKg,
    pbfPercent: profile.pbfPercent,
    bmr,
    goalDirection: profile.goalDirection,
    useManualMacroOverride: profile.useManualMacroOverride,
    baseP,
    baseF,
    baseC,
    dailyStepGoal: profile.dailyStepGoal,
    stepEatBackRatio: profile.stepEatBackRatio,
    stepKcalTotal,
    stepEatBackKcal,
    stepEatBackC,
    targetP,
    targetF,
    targetC,
    targetNa,
    targetKcal,
    sourceLabel,
  };
}

export function buildOverridePrefill(
  snapshot: Pick<DailyTargetSnapshot, 'targetP' | 'targetF' | 'targetC' | 'targetNa'>,
): { targetP: number; targetF: number; targetC: number; targetNa: number } {
  return {
    targetP: snapshot.targetP,
    targetF: snapshot.targetF,
    targetC: snapshot.targetC,
    targetNa: snapshot.targetNa,
  };
}

export function normalizeMultiplier(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, roundTo(value, 3));
}

export function getDefaultMultiplierAndStep(
  category: FoodCategory,
): { defaultMultiplier: number; step: number } {
  if (category === '調味醬料' || category === '辛香乾料') {
    return { defaultMultiplier: 0.05, step: 0.01 };
  }
  return { defaultMultiplier: 1.0, step: 0.25 };
}

export function formatEquivalentAmount(multiplier: number, unit: FoodUnit): string {
  const safeMult = normalizeMultiplier(multiplier);
  if (unit === '100g') {
    return `= ${roundTo(safeMult * 100, 1)}g`;
  }
  if (unit === '100ml') {
    return `= ${roundTo(safeMult * 100, 1)}ml`;
  }
  return `= ${safeMult}份`;
}

export interface ItemNutritionBreakdown {
  rawP: number;
  rawF: number;
  rawC: number;
  rawNa: number;
  macroKcal: number;
  rawKcal: number;
  rawNonMacroKcal: number;
  displayP: number;
  displayF: number;
  displayC: number;
  displayNa: number;
  displayKcal: number;
  displayNonMacroKcal: number;
}

export function computeItemNutrition(
  item: Pick<
    LoggedMealItem,
    'pPerUnit' | 'fPerUnit' | 'cPerUnit' | 'naPerUnit' | 'kcalOverridePerUnit' | 'multiplier'
  >,
): ItemNutritionBreakdown {
  const mult = normalizeMultiplier(item.multiplier);
  const rawP = item.pPerUnit * mult;
  const rawF = item.fPerUnit * mult;
  const rawC = item.cPerUnit * mult;
  const rawNa = item.naPerUnit * mult;
  const macroKcal = rawP * 4 + rawF * 9 + rawC * 4;
  const rawKcal =
    item.kcalOverridePerUnit !== null ? item.kcalOverridePerUnit * mult : macroKcal;
  const rawNonMacroKcal = Math.max(0, rawKcal - macroKcal);

  return {
    rawP,
    rawF,
    rawC,
    rawNa,
    macroKcal,
    rawKcal,
    rawNonMacroKcal,
    displayP: roundTo(rawP, 1),
    displayF: roundTo(rawF, 1),
    displayC: roundTo(rawC, 1),
    displayNa: roundTo(rawNa, 0),
    displayKcal: roundTo(rawKcal, 0),
    displayNonMacroKcal: roundTo(rawNonMacroKcal, 0),
  };
}

export interface SummedNutrition {
  rawP: number;
  rawF: number;
  rawC: number;
  rawNa: number;
  macroKcal: number;
  rawKcal: number;
  rawNonMacroKcal: number;
  slotP: number;
  slotF: number;
  slotC: number;
  totalP: number;
  totalF: number;
  totalC: number;
  na: number;
  kcal: number;
  nonMacroKcal: number;
}

export function sumMealsNutrition(
  items: readonly Pick<
    LoggedMealItem,
    'pPerUnit' | 'fPerUnit' | 'cPerUnit' | 'naPerUnit' | 'kcalOverridePerUnit' | 'multiplier'
  >[],
): SummedNutrition {
  let rawP = 0;
  let rawF = 0;
  let rawC = 0;
  let rawNa = 0;
  let macroKcal = 0;
  let rawKcal = 0;
  let rawNonMacroKcal = 0;

  for (const item of items) {
    const breakdown = computeItemNutrition(item);
    rawP += breakdown.rawP;
    rawF += breakdown.rawF;
    rawC += breakdown.rawC;
    rawNa += breakdown.rawNa;
    macroKcal += breakdown.macroKcal;
    rawKcal += breakdown.rawKcal;
    rawNonMacroKcal += breakdown.rawNonMacroKcal;
  }

  return {
    rawP,
    rawF,
    rawC,
    rawNa,
    macroKcal,
    rawKcal,
    rawNonMacroKcal,
    slotP: roundTo(rawP, 1),
    slotF: roundTo(rawF, 1),
    slotC: roundTo(rawC, 1),
    totalP: roundTo(rawP, 0),
    totalF: roundTo(rawF, 0),
    totalC: roundTo(rawC, 0),
    na: roundTo(rawNa, 0),
    kcal: roundTo(rawKcal, 0),
    nonMacroKcal: roundTo(rawNonMacroKcal, 0),
  };
}

export function createEmptyMeals(): Record<MealSlotId, LoggedMealItem[]> {
  return {
    breakfast: [],
    lunch: [],
    snack: [],
    dinner: [],
    supplement: [],
  };
}

export function flattenLogMeals(
  meals: Record<MealSlotId, LoggedMealItem[]>,
): LoggedMealItem[] {
  return [
    ...meals.breakfast,
    ...meals.lunch,
    ...meals.snack,
    ...meals.dinner,
    ...meals.supplement,
  ];
}

export function createLoggedMealItemFromFood(
  food: FoodItem,
  multiplier: number,
  entryId: string,
): LoggedMealItem {
  return {
    entryId,
    foodId: food.id,
    nameSnapshot: food.name,
    categorySnapshot: food.category,
    unitSnapshot: food.unit,
    pPerUnit: food.p,
    fPerUnit: food.f,
    cPerUnit: food.c,
    naPerUnit: food.na,
    kcalOverridePerUnit: food.kcalOverride,
    multiplier: normalizeMultiplier(multiplier),
  };
}

export function createDailyLogSnapshot(
  date: string,
  profile: ProfileSettings,
  activity: Activity,
  scheduleNote: string,
  nowIso: string = new Date().toISOString(),
): DailyLog {
  const targetSnapshot = resolveDailyTargets(profile, activity, 0, null);
  return {
    date,
    activityId: activity.id,
    activitySnapshot: {
      name: activity.name,
      icon: activity.icon,
      cDelta: activity.cDelta,
      naLimit: activity.naLimit,
    },
    trainingNote: scheduleNote,
    steps: 0,
    singleDayOverride: null,
    targetSnapshot,
    meals: createEmptyMeals(),
    updatedAt: nowIso,
  };
}

export function shouldRecalculateOnSettingsChange(
  log: Pick<DailyLog, 'date' | 'singleDayOverride'>,
  localToday: string,
): boolean {
  return log.date >= localToday && !log.singleDayOverride?.enabled;
}

export function reassignScheduleOnActivityDelete(
  schedule: readonly WeeklyScheduleEntry[],
  deletedActivityId: string,
): WeeklyScheduleEntry[] {
  return schedule.map((entry) =>
    entry.activityId === deletedActivityId
      ? { ...entry, activityId: 'rest' }
      : { ...entry },
  );
}

export function cloneMealsWithNewEntryIds(
  meals: Record<MealSlotId, LoggedMealItem[]>,
  idFactory: () => string,
): Record<MealSlotId, LoggedMealItem[]> {
  const cloneList = (items: readonly LoggedMealItem[]): LoggedMealItem[] =>
    items.map((item) => ({
      ...item,
      entryId: idFactory(),
    }));

  return {
    breakfast: cloneList(meals.breakfast),
    lunch: cloneList(meals.lunch),
    snack: cloneList(meals.snack),
    dinner: cloneList(meals.dinner),
    supplement: cloneList(meals.supplement),
  };
}
