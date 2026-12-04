import { useCallback, useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { getLocalDateString, shiftLocalDate } from '../domain/dateAndParsers';
import type {
  Activity,
  AiAnalysisResult,
  AiConfig,
  BusinessStoresData,
  DailyLog,
  FoodItem,
  MealTemplate,
  ProfileSettings,
  WeeklyScheduleEntry,
} from '../domain/types';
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
} from '../storage/db';
import { appendDiagnosticLog } from '../storage/diagnostics';
import { FoodDatabaseTab } from './tabs/FoodDatabaseTab';
import { PlanAndSettingsTab } from './tabs/PlanAndSettingsTab';
import { ReportAndAiTab } from './tabs/ReportAndAiTab';
import { TodayLogTab } from './tabs/TodayLogTab';

type ActiveTabId = 'today' | 'foods' | 'report' | 'settings';

const LAST_AI_ANALYSIS_KEY = 'dml3_last_ai_analysis';
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

function detectIosNonStandalone(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const navStandalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const mediaStandalone =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(display-mode: standalone)').matches
      : false;
  return isIos && !(navStandalone || mediaStandalone);
}

function readCachedAiAnalysis(): AiAnalysisResult | null {
  try {
    if (typeof localStorage === 'undefined') {
      return null;
    }
    const raw = localStorage.getItem(LAST_AI_ANALYSIS_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<AiAnalysisResult>;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof parsed.endDate === 'string' &&
      (parsed.rangeDays === 1 || parsed.rangeDays === 3 || parsed.rangeDays === 7) &&
      typeof parsed.model === 'string' &&
      typeof parsed.text === 'string' &&
      (parsed.notice === null || typeof parsed.notice === 'string') &&
      typeof parsed.createdAt === 'string'
    ) {
      return parsed as AiAnalysisResult;
    }
    return null;
  } catch {
    return null;
  }
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTabId>('today');
  const [isReady, setIsReady] = useState<boolean>(false);
  const [initError, setInitError] = useState<string | null>(null);

  const [localToday] = useState<string>(() => getLocalDateString());
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    getLocalDateString(),
  );

  const [profile, setProfile] = useState<ProfileSettings | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [weeklySchedule, setWeeklySchedule] = useState<WeeklyScheduleEntry[]>([]);
  const [foods, setFoods] = useState<FoodItem[]>([]);
  const [templates, setTemplates] = useState<MealTemplate[]>([]);
  const [aiConfig, setAiConfig] = useState<AiConfig>({
    key: 'singleton',
    geminiApiKey: '',
    priorityMode: 'pro_first',
    cachedModels: [],
    modelsCachedAt: null,
  });

  const [currentLog, setCurrentLog] = useState<DailyLog | null>(null);
  const [logsIn7DayWindow, setLogsIn7DayWindow] = useState<
    Record<string, DailyLog | undefined>
  >({});

  const [lastAiAnalysis, setLastAiAnalysis] = useState<AiAnalysisResult | null>(
    () => readCachedAiAnalysis(),
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [showIosInstallBanner, setShowIosInstallBanner] = useState<boolean>(() =>
    detectIosNonStandalone(),
  );

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const swRegistrationRef = useRef<ServiceWorkerRegistration | undefined>(
    undefined,
  );
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      swRegistrationRef.current = registration;
    },
    onRegisterError(error) {
      appendDiagnosticLog(
        'sw.register',
        error instanceof Error ? error.message : String(error),
      );
    },
  });

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const refreshDateWindow = useCallback(async (targetDate: string) => {
    const windowStart = shiftLocalDate(targetDate, -6);
    const [dayLog, rangeLogs] = await Promise.all([
      getDailyLog(targetDate),
      getDailyLogsInRange(windowStart, targetDate),
    ]);
    setCurrentLog(dayLog);
    const map: Record<string, DailyLog | undefined> = {};
    for (const log of rangeLogs) {
      map[log.date] = log;
    }
    setLogsIn7DayWindow(map);
  }, []);

  const reloadAllState = useCallback(
    async (targetDate: string) => {
      const [prof, acts, sched, foodList, tplList, aiCfg] = await Promise.all([
        getProfile(),
        listActivities(),
        getWeeklySchedule(),
        listFoods(),
        listTemplates(),
        getAiConfig(),
      ]);
      setProfile(prof);
      setActivities(acts);
      setWeeklySchedule(sched);
      setFoods(foodList);
      setTemplates(tplList);
      setAiConfig(aiCfg);
      await refreshDateWindow(targetDate);
    },
    [refreshDateWindow],
  );

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        await openRecompDb();
        await ensureSeeded();
        try {
          await navigator.storage?.persist?.();
        } catch {
          // Storage persistence API is optional across browsers.
        }
        if (!cancelled) {
          await reloadAllState(selectedDate);
          setIsReady(true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '初始化資料庫失敗';
        appendDiagnosticLog('app.init', msg);
        if (!cancelled) {
          setInitError(msg);
        }
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelectDate = useCallback(
    (nextDate: string) => {
      setSelectedDate(nextDate);
      void refreshDateWindow(nextDate);
    },
    [refreshDateWindow],
  );

  const handleSaveDailyLog = useCallback(
    async (log: DailyLog) => {
      await saveDailyLog(log);
      const updatedProfile = await getProfile();
      setProfile(updatedProfile);
      await refreshDateWindow(selectedDate);
    },
    [refreshDateWindow, selectedDate],
  );

  const handleSaveTemplate = useCallback(async (tpl: MealTemplate) => {
    await saveTemplate(tpl);
    const [tpls, prof] = await Promise.all([listTemplates(), getProfile()]);
    setTemplates(tpls);
    setProfile(prof);
  }, []);

  const handleDeleteTemplate = useCallback(async (tplId: string) => {
    await deleteTemplate(tplId);
    const [tpls, prof] = await Promise.all([listTemplates(), getProfile()]);
    setTemplates(tpls);
    setProfile(prof);
  }, []);

  const handleSaveFood = useCallback(async (food: FoodItem) => {
    await saveFood(food);
    const [foodList, prof] = await Promise.all([listFoods(), getProfile()]);
    setFoods(foodList);
    setProfile(prof);
  }, []);

  const handleDeleteFood = useCallback(async (foodId: string) => {
    await deleteFood(foodId);
    const [foodList, prof] = await Promise.all([listFoods(), getProfile()]);
    setFoods(foodList);
    setProfile(prof);
  }, []);

  const handleSaveAiConfig = useCallback(async (nextAi: AiConfig) => {
    const saved = await saveAiConfig(nextAi);
    setAiConfig(saved);
  }, []);

  const handleSaveLastAiAnalysis = useCallback((result: AiAnalysisResult) => {
    setLastAiAnalysis(result);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LAST_AI_ANALYSIS_KEY, JSON.stringify(result));
      }
    } catch {
      // Ignore storage quota errors for ephemeral AI output cache.
    }
  }, []);

  const handleSaveProfileAndRecalculate = useCallback(
    async (nextProfile: ProfileSettings) => {
      const savedProf = await saveProfile(nextProfile);
      await recalculateLogsFromDate(
        localToday,
        savedProf,
        activities,
        weeklySchedule,
      );
      setProfile(savedProf);
      await refreshDateWindow(selectedDate);
    },
    [activities, localToday, refreshDateWindow, selectedDate, weeklySchedule],
  );

  const handleSaveActivityAndRecalculate = useCallback(
    async (activity: Activity) => {
      await saveActivity(activity);
      const [nextActs, nextProf] = await Promise.all([
        listActivities(),
        getProfile(),
      ]);
      await recalculateLogsFromDate(
        localToday,
        nextProf,
        nextActs,
        weeklySchedule,
      );
      setActivities(nextActs);
      setProfile(nextProf);
      await refreshDateWindow(selectedDate);
    },
    [localToday, refreshDateWindow, selectedDate, weeklySchedule],
  );

  const handleDeleteActivityAndRecalculate = useCallback(
    async (activityId: string) => {
      await deleteActivity(activityId, localToday);
      await reloadAllState(selectedDate);
    },
    [localToday, reloadAllState, selectedDate],
  );

  const handleSaveScheduleEntryAndRecalculate = useCallback(
    async (entry: WeeklyScheduleEntry) => {
      await saveWeeklyScheduleEntry(entry);
      const [nextSchedule, nextProf] = await Promise.all([
        getWeeklySchedule(),
        getProfile(),
      ]);
      await recalculateLogsFromDate(
        localToday,
        nextProf,
        activities,
        nextSchedule,
        { updatedScheduleWeekday: entry.weekday },
      );
      setWeeklySchedule(nextSchedule);
      setProfile(nextProf);
      await refreshDateWindow(selectedDate);
    },
    [activities, localToday, refreshDateWindow, selectedDate],
  );

  const handleMarkBackupCompleted = useCallback(async () => {
    const updatedProf = await markBackupCompleted();
    setProfile(updatedProf);
  }, []);

  const handleImportBackupAtomically = useCallback(
    async (data: BusinessStoresData) => {
      await importBackupAtomically(data);
      await reloadAllState(selectedDate);
    },
    [reloadAllState, selectedDate],
  );

  const handleResetSeedFoods = useCallback(async () => {
    await resetDefaultSeedFoods();
    const [foodList, prof] = await Promise.all([listFoods(), getProfile()]);
    setFoods(foodList);
    setProfile(prof);
  }, []);

  const handleCheckForUpdate = useCallback(async () => {
    try {
      if (swRegistrationRef.current) {
        await swRegistrationRef.current.update();
        showToast('已向伺服器檢查最新版本');
      } else {
        showToast('目前已是最新版本');
      }
    } catch {
      showToast('檢查更新失敗，請稍後再試');
    }
  }, [showToast]);

  const showBackupBanner =
    profile !== null &&
    profile.hasUnsavedChangesSinceBackup &&
    Number.isFinite(Date.parse(profile.lastBackupAt)) &&
    Date.now() - Date.parse(profile.lastBackupAt) >= FOURTEEN_DAYS_MS;

  const previousDayLog =
    logsIn7DayWindow[shiftLocalDate(selectedDate, -1)] ?? null;

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>每日餐單記錄 3.0</h1>
        <span className="header-badge">{isOnline ? '連線中' : '離線模式'}</span>
      </header>

      {/* iOS Non-Standalone Home Screen Warning Banner */}
      {showIosInstallBanner && (
        <div className="banner banner-warning" role="region" aria-label="iOS 主畫面安裝提示">
          <span>
            請先點選分享 → 加入主畫面，再從桌面圖示開啟輸入資料，以免儲存空間隔離
          </span>
          <button
            type="button"
            className="btn-sm"
            onClick={() => setShowIosInstallBanner(false)}
          >
            知道了
          </button>
        </div>
      )}

      {/* 14-Day Unsaved Backup Reminder Banner */}
      {showBackupBanner && (
        <div className="banner banner-warning" role="region" aria-label="備份提醒">
          <span>距離上次備份已超過 14 天，請匯出備份檔保存紀錄。</span>
          <button
            type="button"
            className="btn-sm"
            onClick={() => setActiveTab('settings')}
          >
            前往備份
          </button>
        </div>
      )}

      {/* Controlled PWA Service Worker Update Prompt */}
      {needRefresh && (
        <div className="banner banner-info" role="region" aria-label="版本更新提示">
          <span>發現新版本，點擊套用更新</span>
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => void updateServiceWorker(true)}
          >
            套用更新
          </button>
        </div>
      )}

      <main className="app-main">
        {initError ? (
          <section className="card">
            <h2 className="card-title">本機資料庫初始化失敗</h2>
            <p className="error-text">{initError}</p>
          </section>
        ) : !isReady || !profile ? (
          <section className="loading-card" aria-live="polite">
            載入中…
          </section>
        ) : (
          <>
            {activeTab === 'today' && (
              <TodayLogTab
                selectedDate={selectedDate}
                localToday={localToday}
                profile={profile}
                activities={activities}
                weeklySchedule={weeklySchedule}
                foods={foods}
                templates={templates}
                currentLog={currentLog}
                previousDayLog={previousDayLog}
                onSelectDate={handleSelectDate}
                onSaveDailyLog={handleSaveDailyLog}
                onSaveTemplate={handleSaveTemplate}
                onDeleteTemplate={handleDeleteTemplate}
                onShowToast={showToast}
              />
            )}

            {activeTab === 'foods' && (
              <FoodDatabaseTab
                foods={foods}
                aiConfig={aiConfig}
                isOnline={isOnline}
                onSaveFood={handleSaveFood}
                onDeleteFood={handleDeleteFood}
                onSaveAiConfig={handleSaveAiConfig}
                onShowToast={showToast}
              />
            )}

            {activeTab === 'report' && (
              <ReportAndAiTab
                selectedDate={selectedDate}
                localToday={localToday}
                profile={profile}
                logsIn7DayWindow={logsIn7DayWindow}
                aiConfig={aiConfig}
                lastAiAnalysis={lastAiAnalysis}
                isOnline={isOnline}
                onSelectDate={handleSelectDate}
                onSaveAiConfig={handleSaveAiConfig}
                onSaveLastAiAnalysis={handleSaveLastAiAnalysis}
                onShowToast={showToast}
              />
            )}

            {activeTab === 'settings' && (
              <PlanAndSettingsTab
                localToday={localToday}
                profile={profile}
                activities={activities}
                weeklySchedule={weeklySchedule}
                aiConfig={aiConfig}
                isOnline={isOnline}
                onSaveProfileAndRecalculate={handleSaveProfileAndRecalculate}
                onSaveActivityAndRecalculate={handleSaveActivityAndRecalculate}
                onDeleteActivityAndRecalculate={handleDeleteActivityAndRecalculate}
                onSaveScheduleEntryAndRecalculate={
                  handleSaveScheduleEntryAndRecalculate
                }
                onSaveAiConfig={handleSaveAiConfig}
                onExportBackupData={exportAllBusinessStores}
                onMarkBackupCompleted={handleMarkBackupCompleted}
                onImportBackupAtomically={handleImportBackupAtomically}
                onResetSeedFoods={handleResetSeedFoods}
                onCheckForUpdate={handleCheckForUpdate}
                onShowToast={showToast}
              />
            )}
          </>
        )}
      </main>

      {toastMessage && (
        <div className="toast" role="status" aria-live="polite">
          {toastMessage}
        </div>
      )}

      <nav className="bottom-nav" aria-label="主功能分頁導覽">
        <div className="bottom-nav-inner">
          <button
            type="button"
            className={`nav-tab${activeTab === 'today' ? ' active' : ''}`}
            onClick={() => setActiveTab('today')}
          >
            <span>📝</span>
            <span>今日記錄</span>
          </button>
          <button
            type="button"
            className={`nav-tab${activeTab === 'foods' ? ' active' : ''}`}
            onClick={() => setActiveTab('foods')}
          >
            <span>🥗</span>
            <span>食材庫</span>
          </button>
          <button
            type="button"
            className={`nav-tab${activeTab === 'report' ? ' active' : ''}`}
            onClick={() => setActiveTab('report')}
          >
            <span>📊</span>
            <span>報告與 AI</span>
          </button>
          <button
            type="button"
            className={`nav-tab${activeTab === 'settings' ? ' active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <span>⚙️</span>
            <span>計畫與設定</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default App;
