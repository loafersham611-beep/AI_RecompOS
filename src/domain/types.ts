export type FoodCategory =
  | '主食'
  | '蛋豆魚肉'
  | '蔬果堅果'
  | '超商與補給'
  | '飲品與酒類'
  | '調味醬料'
  | '辛香乾料';

export const FOOD_CATEGORIES: readonly FoodCategory[] = [
  '主食',
  '蛋豆魚肉',
  '蔬果堅果',
  '超商與補給',
  '飲品與酒類',
  '調味醬料',
  '辛香乾料',
] as const;

export type FoodUnit = '100g' | '100ml' | '顆/份';

export const FOOD_UNITS: readonly FoodUnit[] = ['100g', '100ml', '顆/份'] as const;

export type WeightBasis = 'raw' | 'cooked' | 'dry' | 'packaged';

export type GoalDirection = 'bulk' | 'recomp' | 'maintain' | 'cut';

export type MealSlotId = 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'supplement';

export const MEAL_SLOTS: readonly { id: MealSlotId; label: string }[] = [
  { id: 'breakfast', label: '早餐 09:00' },
  { id: 'lunch', label: '午餐 12:00' },
  { id: 'snack', label: '下午茶 17:15' },
  { id: 'dinner', label: '晚餐 20:15' },
  { id: 'supplement', label: '補充' },
] as const;

export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface ProfileSettings {
  key: 'singleton';
  sex: 'male' | 'female';
  age: number;
  heightCm: number;
  weightKg: number;
  smmKg: number | null;
  pbfPercent: number;
  targetPbfPercent: number | null;
  goalDirection: GoalDirection;
  useManualMacroOverride: boolean;
  manualBaseP: number;
  manualBaseF: number;
  manualBaseC: number;
  dailyStepGoal: number;
  stepEatBackRatio: number;
  seedInitializedVersion: number;
  lastBackupAt: string;
  hasUnsavedChangesSinceBackup: boolean;
  updatedAt: string;
}

export interface Activity {
  id: string;
  icon: string;
  name: string;
  cDelta: number;
  naLimit: number;
  isDefault: boolean;
  sortOrder: number;
}

export interface ActivitySnapshot {
  name: string;
  icon: string;
  cDelta: number;
  naLimit: number;
}

export interface WeeklyScheduleEntry {
  weekday: IsoWeekday;
  activityId: string;
  trainingNote: string;
}

export interface FoodItem {
  id: string;
  category: FoodCategory;
  name: string;
  unit: FoodUnit;
  weightBasis: WeightBasis | null;
  p: number;
  f: number;
  c: number;
  na: number;
  kcalOverride: number | null;
  isSeed: boolean;
  updatedAt: string;
}

export interface LoggedMealItem {
  entryId: string;
  foodId: string;
  nameSnapshot: string;
  categorySnapshot: FoodCategory;
  unitSnapshot: FoodUnit;
  pPerUnit: number;
  fPerUnit: number;
  cPerUnit: number;
  naPerUnit: number;
  kcalOverridePerUnit: number | null;
  multiplier: number;
}

export interface SingleDayOverride {
  enabled: boolean;
  targetP: number;
  targetF: number;
  targetC: number;
  targetNa: number;
}

export interface DailyTargetSnapshot {
  weightKg: number;
  pbfPercent: number;
  bmr: number;
  goalDirection: GoalDirection;
  useManualMacroOverride: boolean;
  baseP: number;
  baseF: number;
  baseC: number;
  dailyStepGoal: number;
  stepEatBackRatio: number;
  stepKcalTotal: number;
  stepEatBackKcal: number;
  stepEatBackC: number;
  targetP: number;
  targetF: number;
  targetC: number;
  targetNa: number;
  targetKcal: number;
  sourceLabel: string;
}

export interface DailyLog {
  date: string;
  activityId: string;
  activitySnapshot: ActivitySnapshot;
  trainingNote: string;
  steps: number;
  singleDayOverride: SingleDayOverride | null;
  targetSnapshot: DailyTargetSnapshot;
  meals: Record<MealSlotId, LoggedMealItem[]>;
  updatedAt: string;
}

export interface MealTemplate {
  id: string;
  name: string;
  slots: Record<MealSlotId, LoggedMealItem[]>;
  createdAt: string;
  updatedAt: string;
}

export type ModelTier = 'pro' | 'flash' | 'flash-lite';

export type AiPriorityMode = 'pro_first' | 'flash_first';

export interface DiscoveredModel {
  name: string;
  displayName: string;
  tier: ModelTier;
  version: number;
  isStable: boolean;
}

export interface AiConfig {
  key: 'singleton';
  geminiApiKey: string;
  priorityMode: AiPriorityMode;
  cachedModels: DiscoveredModel[];
  modelsCachedAt: string | null;
}

export interface AiAnalysisResult {
  endDate: string;
  rangeDays: 1 | 3 | 7;
  model: string;
  text: string;
  notice: string | null;
  createdAt: string;
}

export interface DiagnosticLogEntry {
  timestamp: string;
  scope: string;
  message: string;
}

export interface BusinessStoresData {
  profile_settings: ProfileSettings;
  activities: Activity[];
  weekly_schedule: WeeklyScheduleEntry[];
  foods: FoodItem[];
  meal_templates: MealTemplate[];
  daily_logs: DailyLog[];
}

export interface BackupCounts {
  dailyLogs: number;
  foods: number;
  activities: number;
  templates: number;
}

export interface BackupEnvelopeV1 {
  app: 'daily-meal-log-3';
  schemaVersion: 1;
  exportedAt: string;
  counts: BackupCounts;
  data: BusinessStoresData;
}
