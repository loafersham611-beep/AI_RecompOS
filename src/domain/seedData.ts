import rawSeeds from '../../egm_handoff/seed_foods_78.json';
import type {
  Activity,
  FoodCategory,
  FoodItem,
  FoodUnit,
  GoalDirection,
  ProfileSettings,
  WeeklyScheduleEntry,
} from './types';

interface RawSeedFood {
  id: string;
  category: string;
  name: string;
  unit: string;
  p: number;
  f: number;
  c: number;
  na: number;
  kcal: number;
}

const SEED_CATEGORY_BY_ID: Record<string, FoodCategory> = {
  // 主食 (11)
  主食_馬鈴薯: '主食',
  主食_玉米: '主食',
  主食_地瓜: '主食',
  主食_糙米飯: '主食',
  主食_白飯: '主食',
  主食_熟義大利麵: '主食',
  主食_出前一丁: '主食',
  主食_手工拉麵: '主食',
  主食_韓國烏龍泡麵: '主食',
  主食_乾義大利麵: '主食',
  主食_白吐司: '主食',

  // 蛋豆魚肉 (11)
  肉_雞胸: '蛋豆魚肉',
  肉_雞腿: '蛋豆魚肉',
  肉_豬里肌: '蛋豆魚肉',
  肉_鮭魚: '蛋豆魚肉',
  肉_牛排: '蛋豆魚肉',
  肉_蛋: '蛋豆魚肉',
  肉_生魚片: '蛋豆魚肉',
  肉_生鮭魚: '蛋豆魚肉',
  肉_豆腐: '蛋豆魚肉',
  肉_炒蛋: '蛋豆魚肉',
  主食_毛豆: '蛋豆魚肉',

  // 蔬果堅果 (23)
  蔬果_藍莓: '蔬果堅果',
  蔬果_香蕉: '蔬果堅果',
  蔬果_蘋果: '蔬果堅果',
  蔬果_合桃: '蔬果堅果',
  蔬果_黃豆芽: '蔬果堅果',
  蔬果_花耶菜: '蔬果堅果',
  蔬果_菠菜: '蔬果堅果',
  蔬果_空心菜: '蔬果堅果',
  蔬果_地瓜葉: '蔬果堅果',
  蔬果_節瓜: '蔬果堅果',
  蔬果_蕃茄: '蔬果堅果',
  蔬果_小黃瓜: '蔬果堅果',
  蔬果_香菇: '蔬果堅果',
  蔬果_杏包菇: '蔬果堅果',
  蔬果_鴻喜菇: '蔬果堅果',
  蔬果_泡菜: '蔬果堅果',
  蔬果_小白菜: '蔬果堅果',
  蔬果_蔓越苺: '蔬果堅果',
  '蔬果_海帶芽(乾)': '蔬果堅果',
  蔬果_油菜: '蔬果堅果',
  蔬果_金針菇: '蔬果堅果',
  蔬果_青江菜: '蔬果堅果',
  蔬果_高麗菜: '蔬果堅果',

  // 超商與補給 (6)
  主食_飯糰: '超商與補給',
  食品_海南雞飯糰: '超商與補給',
  肉_魚肉棒: '超商與補給',
  飲品_乳清: '超商與補給',
  飲品_能量凝膠: '超商與補給',
  飲品_希臘優格: '超商與補給',

  // 飲品與酒類 (6)
  飲品_豆漿: '飲品與酒類',
  飲品_咖啡: '飲品與酒類',
  飲品_紅酒: '飲品與酒類',
  飲品_啤酒: '飲品與酒類',
  飲品_清酒: '飲品與酒類',
  飲品_0醣啤酒: '飲品與酒類',

  // 調味醬料 (11)
  調味_油: '調味醬料',
  '調味_料酒(花鵰)': '調味醬料',
  調味_鹽: '調味醬料',
  調味_糖: '調味醬料',
  調味_味精: '調味醬料',
  調味_豆瓣醬: '調味醬料',
  調味_豆豉: '調味醬料',
  調味_醬油: '調味醬料',
  調味_老抽: '調味醬料',
  調味_蕃茄醬: '調味醬料',
  調味_醋: '調味醬料',

  // 辛香乾料 (10)
  蔬果_蔥: '辛香乾料',
  蔬果_薑: '辛香乾料',
  蔬果_蒜: '辛香乾料',
  蔬果_辣椒: '辛香乾料',
  乾香料_黑胡椒: '辛香乾料',
  乾香料_白胡椒: '辛香乾料',
  乾香料_花椒: '辛香乾料',
  乾香料_薑黃粉: '辛香乾料',
  乾香料_辣椒粉: '辛香乾料',
  乾香料_咖喱粉: '辛香乾料',
};

const SEED_KCAL_OVERRIDE_BY_ID: Record<string, number> = {
  飲品_紅酒: 85,
  飲品_啤酒: 43,
  飲品_清酒: 109,
  飲品_0醣啤酒: 29,
};

const SEED_UPDATED_AT = '2026-01-01T00:00:00.000Z';

function isValidFoodUnit(unit: string): unit is FoodUnit {
  return unit === '100g' || unit === '100ml' || unit === '顆/份';
}

function buildSeedFoods(items: readonly RawSeedFood[]): FoodItem[] {
  const transformed: FoodItem[] = items.map((raw) => {
    const category = SEED_CATEGORY_BY_ID[raw.id];
    if (!category) {
      throw new Error(`Unmapped seed food id: ${raw.id}`);
    }
    if (!isValidFoodUnit(raw.unit)) {
      throw new Error(`Invalid seed food unit for ${raw.id}: ${raw.unit}`);
    }
    const override = SEED_KCAL_OVERRIDE_BY_ID[raw.id];
    return {
      id: raw.id,
      category,
      name: raw.name,
      unit: raw.unit,
      weightBasis: null,
      p: raw.p,
      f: raw.f,
      c: raw.c,
      na: raw.na,
      kcalOverride: typeof override === 'number' ? override : null,
      isSeed: true,
      updatedAt: SEED_UPDATED_AT,
    };
  });

  if (transformed.length !== 78) {
    throw new Error(`Expected exactly 78 seed foods, got ${transformed.length}`);
  }

  return transformed;
}

export const SEED_FOODS: FoodItem[] = buildSeedFoods(rawSeeds as RawSeedFood[]);

export const DEFAULT_ACTIVITIES: Activity[] = [
  {
    id: 'weight',
    icon: '🏋️',
    name: '重訓日',
    cDelta: 30,
    naLimit: 2000,
    isDefault: true,
    sortOrder: 0,
  },
  {
    id: 'cardio',
    icon: '🏃',
    name: '有氧日',
    cDelta: -40,
    naLimit: 1600,
    isDefault: true,
    sortOrder: 1,
  },
  {
    id: 'rest',
    icon: '🛌',
    name: '休息日',
    cDelta: -50,
    naLimit: 1500,
    isDefault: true,
    sortOrder: 2,
  },
  {
    id: 'soccer',
    icon: '⚽',
    name: '踢球日',
    cDelta: 60,
    naLimit: 2300,
    isDefault: true,
    sortOrder: 3,
  },
];

export const DEFAULT_WEEKLY_SCHEDULE: WeeklyScheduleEntry[] = [
  { weekday: 1, activityId: 'weight', trainingNote: '' },
  { weekday: 2, activityId: 'weight', trainingNote: '' },
  { weekday: 3, activityId: 'cardio', trainingNote: '' },
  { weekday: 4, activityId: 'weight', trainingNote: '' },
  { weekday: 5, activityId: 'weight', trainingNote: '' },
  { weekday: 6, activityId: 'soccer', trainingNote: '' },
  { weekday: 7, activityId: 'rest', trainingNote: '' },
];

export const GOAL_MULTIPLIERS: Record<GoalDirection, { p: number; f: number; c: number }> = {
  bulk: { p: 2.0, f: 0.9, c: 3.2 },
  recomp: { p: 2.2, f: 0.65, c: 2.4 },
  maintain: { p: 1.8, f: 0.8, c: 2.6 },
  cut: { p: 2.2, f: 0.6, c: 1.9 },
};

export const GOAL_LABELS: Record<GoalDirection, string> = {
  bulk: '增肌',
  recomp: '增肌減脂',
  maintain: '維持體態',
  cut: '減脂',
};

export function createDefaultProfile(nowIso: string): ProfileSettings {
  return {
    key: 'singleton',
    sex: 'male',
    age: 30,
    heightCm: 172,
    weightKg: 70.0,
    smmKg: null,
    pbfPercent: 18.0,
    targetPbfPercent: null,
    goalDirection: 'recomp',
    useManualMacroOverride: false,
    manualBaseP: 154,
    manualBaseF: 46,
    manualBaseC: 168,
    dailyStepGoal: 8000,
    stepEatBackRatio: 1.0,
    seedInitializedVersion: 1,
    lastBackupAt: nowIso,
    hasUnsavedChangesSinceBackup: false,
    updatedAt: nowIso,
  };
}
