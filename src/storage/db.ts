import {
  reassignScheduleOnActivityDelete,
  resolveDailyTargets,
  shouldRecalculateOnSettingsChange,
} from '../domain/calculations';
import { getIsoWeekday } from '../domain/dateAndParsers';
import {
  createDefaultProfile,
  DEFAULT_ACTIVITIES,
  DEFAULT_WEEKLY_SCHEDULE,
  SEED_FOODS,
} from '../domain/seedData';
import type {
  Activity,
  AiConfig,
  BusinessStoresData,
  DailyLog,
  FoodItem,
  MealTemplate,
  ProfileSettings,
  WeeklyScheduleEntry,
} from '../domain/types';

export const DB_NAME = 'recompos_v3';
export const DB_VERSION = 1;

const BUSINESS_STORE_NAMES = [
  'profile_settings',
  'activities',
  'weekly_schedule',
  'foods',
  'meal_templates',
  'daily_logs',
] as const;

let cachedFactory: IDBFactory | null = null;
let cachedDbPromise: Promise<IDBDatabase> | null = null;

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
    tx.onerror = () =>
      reject(tx.error ?? new Error('IndexedDB transaction failed.'));
  });
}

function createDefaultAiConfig(): AiConfig {
  return {
    key: 'singleton',
    geminiApiKey: '',
    priorityMode: 'pro_first',
    cachedModels: [],
    modelsCachedAt: null,
  };
}

export function openRecompDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('目前瀏覽器環境不支援 IndexedDB。'));
  }

  if (cachedDbPromise && cachedFactory === indexedDB) {
    return cachedDbPromise;
  }

  cachedFactory = indexedDB;
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('profile_settings')) {
        db.createObjectStore('profile_settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('activities')) {
        db.createObjectStore('activities', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('weekly_schedule')) {
        db.createObjectStore('weekly_schedule', { keyPath: 'weekday' });
      }
      if (!db.objectStoreNames.contains('foods')) {
        db.createObjectStore('foods', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meal_templates')) {
        db.createObjectStore('meal_templates', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('daily_logs')) {
        db.createObjectStore('daily_logs', { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains('ai_config')) {
        db.createObjectStore('ai_config', { keyPath: 'key' });
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        if (cachedFactory === indexedDB) {
          cachedDbPromise = null;
        }
      };
      db.onclose = () => {
        if (cachedFactory === indexedDB) {
          cachedDbPromise = null;
        }
      };
      resolve(db);
    };

    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error ?? new Error('無法開啟本機 IndexedDB 資料庫。'));
    };

    req.onblocked = () => {
      cachedDbPromise = null;
      reject(new Error('IndexedDB 連線遭到其他分頁阻塞，請關閉其他分頁後重試。'));
    };
  });

  return cachedDbPromise;
}

function markDirtyInTx(tx: IDBTransaction, nowIso: string): void {
  const profileStore = tx.objectStore('profile_settings');
  const getReq = profileStore.get('singleton');
  getReq.onsuccess = () => {
    const existing = getReq.result as ProfileSettings | undefined;
    if (existing) {
      profileStore.put({
        ...existing,
        hasUnsavedChangesSinceBackup: true,
        updatedAt: nowIso,
      } satisfies ProfileSettings);
    }
  };
}

export async function ensureSeeded(
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const db = await openRecompDb();
  const tx = db.transaction(
    ['profile_settings', 'activities', 'weekly_schedule', 'foods', 'ai_config'],
    'readwrite',
  );

  const profileStore = tx.objectStore('profile_settings');
  const activityStore = tx.objectStore('activities');
  const scheduleStore = tx.objectStore('weekly_schedule');
  const foodStore = tx.objectStore('foods');
  const aiStore = tx.objectStore('ai_config');

  const profReq = profileStore.get('singleton');
  profReq.onsuccess = () => {
    const existingProfile = profReq.result as ProfileSettings | undefined;
    if (!existingProfile) {
      profileStore.put(createDefaultProfile(nowIso));
      for (const act of DEFAULT_ACTIVITIES) {
        activityStore.put({ ...act });
      }
      for (const entry of DEFAULT_WEEKLY_SCHEDULE) {
        scheduleStore.put({ ...entry });
      }
      for (const food of SEED_FOODS) {
        foodStore.put({ ...food });
      }
    }
  };

  const aiReq = aiStore.get('singleton');
  aiReq.onsuccess = () => {
    const existingAi = aiReq.result as AiConfig | undefined;
    if (!existingAi) {
      aiStore.put(createDefaultAiConfig());
    }
  };

  await transactionDone(tx);
}

export async function resetDefaultSeedFoods(
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const db = await openRecompDb();
  const tx = db.transaction(['foods', 'profile_settings'], 'readwrite');
  const foodStore = tx.objectStore('foods');

  for (const seed of SEED_FOODS) {
    foodStore.put({
      ...seed,
      updatedAt: nowIso,
    });
  }

  markDirtyInTx(tx, nowIso);
  await transactionDone(tx);
}

export async function getProfile(): Promise<ProfileSettings> {
  const db = await openRecompDb();
  const tx = db.transaction('profile_settings', 'readonly');
  const existing = (await requestToPromise(
    tx.objectStore('profile_settings').get('singleton'),
  )) as ProfileSettings | undefined;

  if (existing) {
    return existing;
  }

  const nowIso = new Date().toISOString();
  await ensureSeeded(nowIso);
  const seededTx = db.transaction('profile_settings', 'readonly');
  const seeded = (await requestToPromise(
    seededTx.objectStore('profile_settings').get('singleton'),
  )) as ProfileSettings | undefined;
  return seeded ?? createDefaultProfile(nowIso);
}

export async function saveProfile(
  profile: ProfileSettings,
  nowIso: string = new Date().toISOString(),
): Promise<ProfileSettings> {
  const db = await openRecompDb();
  const tx = db.transaction('profile_settings', 'readwrite');
  const updated: ProfileSettings = {
    ...profile,
    key: 'singleton',
    hasUnsavedChangesSinceBackup: true,
    updatedAt: nowIso,
  };
  tx.objectStore('profile_settings').put(updated);
  await transactionDone(tx);
  return updated;
}

export async function listActivities(): Promise<Activity[]> {
  const db = await openRecompDb();
  const tx = db.transaction('activities', 'readonly');
  const all = (await requestToPromise(
    tx.objectStore('activities').getAll(),
  )) as Activity[];
  return all.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}

export async function saveActivity(
  activity: Activity,
  nowIso: string = new Date().toISOString(),
): Promise<Activity> {
  if (!Number.isFinite(activity.naLimit) || activity.naLimit < 500 || activity.naLimit > 10000) {
    throw new Error('活動鈉上限（naLimit）必須介於 500mg 至 10000mg。');
  }
  if (!Number.isFinite(activity.cDelta) || activity.cDelta < -300 || activity.cDelta > 500) {
    throw new Error('活動碳水調整量（cDelta）必須介於 -300g 至 +500g。');
  }

  const db = await openRecompDb();
  const tx = db.transaction(['activities', 'profile_settings'], 'readwrite');
  const clean: Activity = {
    ...activity,
    cDelta: Math.round(activity.cDelta),
    naLimit: Math.round(activity.naLimit),
  };
  tx.objectStore('activities').put(clean);
  markDirtyInTx(tx, nowIso);
  await transactionDone(tx);
  return clean;
}

export async function deleteActivity(
  activityId: string,
  localToday: string,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  if (activityId === 'rest') {
    throw new Error('保底活動「休息日 (rest)」不可刪除。');
  }

  const db = await openRecompDb();
  const tx = db.transaction(
    ['activities', 'weekly_schedule', 'daily_logs', 'profile_settings'],
    'readwrite',
  );

  const activityStore = tx.objectStore('activities');
  const scheduleStore = tx.objectStore('weekly_schedule');
  const logStore = tx.objectStore('daily_logs');
  const profileStore = tx.objectStore('profile_settings');

  let restActivity: Activity | undefined;
  let profile: ProfileSettings | undefined;
  let scheduleEntries: WeeklyScheduleEntry[] = [];
  let fromTodayLogs: DailyLog[] = [];
  let pendingReads = 4;

  const applyMutationsWhenReady = () => {
    pendingReads -= 1;
    if (pendingReads > 0) {
      return;
    }

    const fallbackRest: Activity = restActivity ?? {
      id: 'rest',
      icon: '🛌',
      name: '休息日',
      cDelta: -50,
      naLimit: 1500,
      isDefault: true,
      sortOrder: 2,
    };

    activityStore.delete(activityId);

    const reassignedSchedule = reassignScheduleOnActivityDelete(
      scheduleEntries,
      activityId,
    );
    for (const entry of reassignedSchedule) {
      scheduleStore.put(entry);
    }

    if (profile) {
      for (const log of fromTodayLogs) {
        if (
          shouldRecalculateOnSettingsChange(log, localToday) &&
          log.activityId === activityId
        ) {
          const nextSnapshot = resolveDailyTargets(
            profile,
            fallbackRest,
            log.steps,
            log.singleDayOverride,
          );
          logStore.put({
            ...log,
            activityId: 'rest',
            activitySnapshot: {
              name: fallbackRest.name,
              icon: fallbackRest.icon,
              cDelta: fallbackRest.cDelta,
              naLimit: fallbackRest.naLimit,
            },
            targetSnapshot: nextSnapshot,
            updatedAt: nowIso,
          } satisfies DailyLog);
        }
      }

      profileStore.put({
        ...profile,
        hasUnsavedChangesSinceBackup: true,
        updatedAt: nowIso,
      } satisfies ProfileSettings);
    }
  };

  const restReq = activityStore.get('rest');
  restReq.onsuccess = () => {
    restActivity = restReq.result as Activity | undefined;
    applyMutationsWhenReady();
  };

  const profReq = profileStore.get('singleton');
  profReq.onsuccess = () => {
    profile = profReq.result as ProfileSettings | undefined;
    applyMutationsWhenReady();
  };

  const schedReq = scheduleStore.getAll();
  schedReq.onsuccess = () => {
    scheduleEntries = (schedReq.result as WeeklyScheduleEntry[]) ?? [];
    applyMutationsWhenReady();
  };

  const logsReq = logStore.getAll(IDBKeyRange.lowerBound(localToday));
  logsReq.onsuccess = () => {
    fromTodayLogs = (logsReq.result as DailyLog[]) ?? [];
    applyMutationsWhenReady();
  };

  await transactionDone(tx);
}

export async function getWeeklySchedule(): Promise<WeeklyScheduleEntry[]> {
  const db = await openRecompDb();
  const tx = db.transaction('weekly_schedule', 'readonly');
  const all = (await requestToPromise(
    tx.objectStore('weekly_schedule').getAll(),
  )) as WeeklyScheduleEntry[];
  return all.sort((a, b) => a.weekday - b.weekday);
}

export async function saveWeeklyScheduleEntry(
  entry: WeeklyScheduleEntry,
  nowIso: string = new Date().toISOString(),
): Promise<WeeklyScheduleEntry> {
  if (entry.weekday < 1 || entry.weekday > 7) {
    throw new Error('星期欄位必須介於 1（週一）至 7（週日）。');
  }
  const clean: WeeklyScheduleEntry = {
    weekday: entry.weekday,
    activityId: entry.activityId,
    trainingNote: entry.trainingNote.slice(0, 60),
  };

  const db = await openRecompDb();
  const tx = db.transaction(['weekly_schedule', 'profile_settings'], 'readwrite');
  tx.objectStore('weekly_schedule').put(clean);
  markDirtyInTx(tx, nowIso);
  await transactionDone(tx);
  return clean;
}

export async function listFoods(): Promise<FoodItem[]> {
  const db = await openRecompDb();
  const tx = db.transaction('foods', 'readonly');
  const all = (await requestToPromise(tx.objectStore('foods').getAll())) as FoodItem[];
  return all;
}

export async function saveFood(
  food: FoodItem,
  nowIso: string = new Date().toISOString(),
): Promise<FoodItem> {
  const normalizedOverride =
    food.kcalOverride !== null && Number.isFinite(food.kcalOverride) && food.kcalOverride > 0
      ? food.kcalOverride
      : null;

  const clean: FoodItem = {
    ...food,
    kcalOverride: normalizedOverride,
    updatedAt: nowIso,
  };

  const db = await openRecompDb();
  const tx = db.transaction(['foods', 'profile_settings'], 'readwrite');
  tx.objectStore('foods').put(clean);
  markDirtyInTx(tx, nowIso);
  await transactionDone(tx);
  return clean;
}

export async function deleteFood(
  foodId: string,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const db = await openRecompDb();
  const tx = db.transaction(['foods', 'profile_settings'], 'readwrite');
  tx.objectStore('foods').delete(foodId);
  markDirtyInTx(tx, nowIso);
  await transactionDone(tx);
}

export async function listTemplates(): Promise<MealTemplate[]> {
  const db = await openRecompDb();
  const tx = db.transaction('meal_templates', 'readonly');
  const all = (await requestToPromise(
    tx.objectStore('meal_templates').getAll(),
  )) as MealTemplate[];
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveTemplate(
  template: MealTemplate,
  nowIso: string = new Date().toISOString(),
): Promise<MealTemplate> {
  const clean: MealTemplate = {
    ...template,
    updatedAt: nowIso,
  };
  const db = await openRecompDb();
  const tx = db.transaction(['meal_templates', 'profile_settings'], 'readwrite');
  tx.objectStore('meal_templates').put(clean);
  markDirtyInTx(tx, nowIso);
  await transactionDone(tx);
  return clean;
}

export async function deleteTemplate(
  templateId: string,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const db = await openRecompDb();
  const tx = db.transaction(['meal_templates', 'profile_settings'], 'readwrite');
  tx.objectStore('meal_templates').delete(templateId);
  markDirtyInTx(tx, nowIso);
  await transactionDone(tx);
}

export async function getDailyLog(date: string): Promise<DailyLog | null> {
  const db = await openRecompDb();
  const tx = db.transaction('daily_logs', 'readonly');
  const log = (await requestToPromise(
    tx.objectStore('daily_logs').get(date),
  )) as DailyLog | undefined;
  return log ?? null;
}

export async function getDailyLogsInRange(
  startDate: string,
  endDate: string,
): Promise<DailyLog[]> {
  const db = await openRecompDb();
  const tx = db.transaction('daily_logs', 'readonly');
  const range = IDBKeyRange.bound(startDate, endDate);
  const logs = (await requestToPromise(
    tx.objectStore('daily_logs').getAll(range),
  )) as DailyLog[];
  return logs.sort((a, b) => a.date.localeCompare(b.date));
}

export async function saveDailyLog(
  log: DailyLog,
  nowIso: string = new Date().toISOString(),
): Promise<DailyLog> {
  const updated: DailyLog = {
    ...log,
    updatedAt: nowIso,
  };
  const db = await openRecompDb();
  const tx = db.transaction(['daily_logs', 'profile_settings'], 'readwrite');
  tx.objectStore('daily_logs').put(updated);
  markDirtyInTx(tx, nowIso);
  await transactionDone(tx);
  return updated;
}

export async function recalculateLogsFromDate(
  localToday: string,
  profile: ProfileSettings,
  activities: readonly Activity[],
  schedule: readonly WeeklyScheduleEntry[],
  options?: { updatedScheduleWeekday?: number; nowIso?: string },
): Promise<void> {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const activityById = new Map(activities.map((a) => [a.id, a]));
  const scheduleByWeekday = new Map(schedule.map((s) => [s.weekday, s]));

  const db = await openRecompDb();
  const tx = db.transaction('daily_logs', 'readwrite');
  const logStore = tx.objectStore('daily_logs');
  const getReq = logStore.getAll(IDBKeyRange.lowerBound(localToday));

  getReq.onsuccess = () => {
    const candidateLogs = (getReq.result as DailyLog[]) ?? [];
    for (const log of candidateLogs) {
      if (!shouldRecalculateOnSettingsChange(log, localToday)) {
        continue;
      }

      const logWeekday = getIsoWeekday(log.date);
      if (
        options?.updatedScheduleWeekday !== undefined &&
        logWeekday !== options.updatedScheduleWeekday
      ) {
        continue;
      }

      let nextActivityId = log.activityId;
      if (options?.updatedScheduleWeekday === logWeekday) {
        const schedEntry = scheduleByWeekday.get(logWeekday);
        if (schedEntry) {
          nextActivityId = schedEntry.activityId;
        }
      }

      const liveActivity = activityById.get(nextActivityId);
      const nextActivitySnapshot = liveActivity
        ? {
            name: liveActivity.name,
            icon: liveActivity.icon,
            cDelta: liveActivity.cDelta,
            naLimit: liveActivity.naLimit,
          }
        : log.activitySnapshot;

      const nextTargetSnapshot = resolveDailyTargets(
        profile,
        nextActivitySnapshot,
        log.steps,
        log.singleDayOverride,
      );

      logStore.put({
        ...log,
        activityId: nextActivityId,
        activitySnapshot: nextActivitySnapshot,
        targetSnapshot: nextTargetSnapshot,
        updatedAt: nowIso,
      } satisfies DailyLog);
    }
  };

  await transactionDone(tx);
}

export async function getAiConfig(): Promise<AiConfig> {
  const db = await openRecompDb();
  const tx = db.transaction('ai_config', 'readonly');
  const existing = (await requestToPromise(
    tx.objectStore('ai_config').get('singleton'),
  )) as AiConfig | undefined;
  return existing ?? createDefaultAiConfig();
}

export async function saveAiConfig(config: AiConfig): Promise<AiConfig> {
  const db = await openRecompDb();
  const tx = db.transaction('ai_config', 'readwrite');
  const store = tx.objectStore('ai_config');
  const trimmedKey = config.geminiApiKey.trim();

  let savedConfig: AiConfig = {
    key: 'singleton',
    geminiApiKey: trimmedKey,
    priorityMode: config.priorityMode,
    cachedModels: config.cachedModels,
    modelsCachedAt: config.modelsCachedAt,
  };

  const getReq = store.get('singleton');
  getReq.onsuccess = () => {
    const existing = getReq.result as AiConfig | undefined;
    const keyChanged = existing !== undefined && existing.geminiApiKey !== trimmedKey;
    const hasStaleCacheFromPreviousKey =
      keyChanged && config.modelsCachedAt === existing.modelsCachedAt;
    savedConfig = {
      key: 'singleton',
      geminiApiKey: trimmedKey,
      priorityMode: config.priorityMode,
      cachedModels: hasStaleCacheFromPreviousKey ? [] : config.cachedModels,
      modelsCachedAt: hasStaleCacheFromPreviousKey ? null : config.modelsCachedAt,
    };
    store.put(savedConfig);
  };

  await transactionDone(tx);
  return savedConfig;
}

export async function exportAllBusinessStores(): Promise<BusinessStoresData> {
  const db = await openRecompDb();
  const tx = db.transaction([...BUSINESS_STORE_NAMES], 'readonly');

  const [profile, activities, weekly_schedule, foods, meal_templates, daily_logs] =
    await Promise.all([
      requestToPromise(tx.objectStore('profile_settings').get('singleton')) as Promise<
        ProfileSettings | undefined
      >,
      requestToPromise(tx.objectStore('activities').getAll()) as Promise<Activity[]>,
      requestToPromise(tx.objectStore('weekly_schedule').getAll()) as Promise<
        WeeklyScheduleEntry[]
      >,
      requestToPromise(tx.objectStore('foods').getAll()) as Promise<FoodItem[]>,
      requestToPromise(tx.objectStore('meal_templates').getAll()) as Promise<
        MealTemplate[]
      >,
      requestToPromise(tx.objectStore('daily_logs').getAll()) as Promise<DailyLog[]>,
    ]);

  if (!profile) {
    throw new Error('尚無個人設定資料可供匯出。');
  }

  return {
    profile_settings: profile,
    activities: activities.sort((a, b) => a.sortOrder - b.sortOrder),
    weekly_schedule: weekly_schedule.sort((a, b) => a.weekday - b.weekday),
    foods,
    meal_templates,
    daily_logs: daily_logs.sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export async function importBackupAtomically(
  validatedData: BusinessStoresData,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const db = await openRecompDb();
  const tx = db.transaction([...BUSINESS_STORE_NAMES], 'readwrite');
  const completion = transactionDone(tx);

  try {
    for (const storeName of BUSINESS_STORE_NAMES) {
      tx.objectStore(storeName).clear();
    }

    const restoredProfile: ProfileSettings = {
      ...validatedData.profile_settings,
      key: 'singleton',
      lastBackupAt: nowIso,
      hasUnsavedChangesSinceBackup: false,
      updatedAt: nowIso,
    };
    tx.objectStore('profile_settings').add(restoredProfile);

    const actStore = tx.objectStore('activities');
    for (const act of validatedData.activities) {
      actStore.add(act);
    }

    const schedStore = tx.objectStore('weekly_schedule');
    for (const entry of validatedData.weekly_schedule) {
      schedStore.add(entry);
    }

    const foodStore = tx.objectStore('foods');
    for (const food of validatedData.foods) {
      foodStore.add(food);
    }

    const tplStore = tx.objectStore('meal_templates');
    for (const tpl of validatedData.meal_templates) {
      tplStore.add(tpl);
    }

    const logStore = tx.objectStore('daily_logs');
    for (const log of validatedData.daily_logs) {
      logStore.add(log);
    }
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // Transaction may already be aborted.
    }
    await completion.catch(() => undefined);
    throw err;
  }

  await completion;
}

export async function markBackupCompleted(
  nowIso: string = new Date().toISOString(),
): Promise<ProfileSettings> {
  const db = await openRecompDb();
  const tx = db.transaction('profile_settings', 'readwrite');
  const store = tx.objectStore('profile_settings');

  let updated: ProfileSettings = createDefaultProfile(nowIso);
  const getReq = store.get('singleton');
  getReq.onsuccess = () => {
    const existing = getReq.result as ProfileSettings | undefined;
    const base = existing ?? createDefaultProfile(nowIso);
    updated = {
      ...base,
      lastBackupAt: nowIso,
      hasUnsavedChangesSinceBackup: false,
      updatedAt: nowIso,
    };
    store.put(updated);
  };

  await transactionDone(tx);
  return updated;
}
