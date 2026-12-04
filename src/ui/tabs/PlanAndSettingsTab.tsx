import { useEffect, useMemo, useRef, useState } from 'react';
import { discoverAvailableModels, rankModels } from '../../ai/geminiClient';
import {
  buildBackupEnvelope,
  validateBackupPayload,
} from '../../domain/backupValidator';
import {
  computeBaseMacros,
  computeLbmAndBmr,
  formatOneDecimal,
  roundTo,
} from '../../domain/calculations';
import { GOAL_LABELS } from '../../domain/seedData';
import type {
  Activity,
  AiConfig,
  AiPriorityMode,
  BackupCounts,
  BusinessStoresData,
  GoalDirection,
  IsoWeekday,
  ProfileSettings,
  WeeklyScheduleEntry,
} from '../../domain/types';
import { getDiagnosticReport } from '../../storage/diagnostics';

export interface PlanAndSettingsTabProps {
  localToday: string;
  profile: ProfileSettings;
  activities: Activity[];
  weeklySchedule: WeeklyScheduleEntry[];
  aiConfig: AiConfig;
  isOnline: boolean;
  onSaveProfileAndRecalculate: (nextProfile: ProfileSettings) => Promise<void>;
  onSaveActivityAndRecalculate: (activity: Activity) => Promise<void>;
  onDeleteActivityAndRecalculate: (activityId: string) => Promise<void>;
  onSaveScheduleEntryAndRecalculate: (entry: WeeklyScheduleEntry) => Promise<void>;
  onSaveAiConfig: (config: AiConfig) => Promise<void>;
  onExportBackupData: () => Promise<BusinessStoresData>;
  onMarkBackupCompleted: () => Promise<void>;
  onImportBackupAtomically: (data: BusinessStoresData) => Promise<void>;
  onResetSeedFoods: () => Promise<void>;
  onCheckForUpdate: () => Promise<void>;
  onShowToast: (message: string) => void;
}

const WEEKDAY_LABELS: Record<IsoWeekday, string> = {
  1: '週一',
  2: '週二',
  3: '週三',
  4: '週四',
  5: '週五',
  6: '週六',
  7: '週日',
};

const GOAL_DIRECTIONS: readonly GoalDirection[] = [
  'bulk',
  'recomp',
  'maintain',
  'cut',
] as const;

const STEP_RATIO_PRESETS = [0, 50, 75, 100] as const;

function makeActivityId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `act_${crypto.randomUUID()}`;
  }
  return `act_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('讀取檔案失敗。'));
    reader.readAsText(file, 'utf-8');
  });
}

export function PlanAndSettingsTab({
  localToday,
  profile,
  activities,
  weeklySchedule,
  aiConfig,
  isOnline,
  onSaveProfileAndRecalculate,
  onSaveActivityAndRecalculate,
  onDeleteActivityAndRecalculate,
  onSaveScheduleEntryAndRecalculate,
  onSaveAiConfig,
  onExportBackupData,
  onMarkBackupCompleted,
  onImportBackupAtomically,
  onResetSeedFoods,
  onCheckForUpdate,
  onShowToast,
}: PlanAndSettingsTabProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Profile form state
  const [sex, setSex] = useState<'male' | 'female'>(profile.sex);
  const [ageText, setAgeText] = useState<string>(String(profile.age));
  const [heightText, setHeightText] = useState<string>(String(profile.heightCm));
  const [weightText, setWeightText] = useState<string>(String(profile.weightKg));
  const [smmText, setSmmText] = useState<string>(
    profile.smmKg !== null ? String(profile.smmKg) : '',
  );
  const [pbfText, setPbfText] = useState<string>(String(profile.pbfPercent));
  const [targetPbfText, setTargetPbfText] = useState<string>(
    profile.targetPbfPercent !== null ? String(profile.targetPbfPercent) : '',
  );
  const [goalDirection, setGoalDirection] = useState<GoalDirection>(
    profile.goalDirection,
  );
  const [useManualBase, setUseManualBase] = useState<boolean>(
    profile.useManualMacroOverride,
  );
  const [manualPText, setManualPText] = useState<string>(
    String(profile.manualBaseP),
  );
  const [manualFText, setManualFText] = useState<string>(
    String(profile.manualBaseF),
  );
  const [manualCText, setManualCText] = useState<string>(
    String(profile.manualBaseC),
  );
  const [stepGoalText, setStepGoalText] = useState<string>(
    String(profile.dailyStepGoal),
  );
  const [stepRatioPctText, setStepRatioPctText] = useState<string>(
    String(Math.round(profile.stepEatBackRatio * 100)),
  );
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    setSex(profile.sex);
    setAgeText(String(profile.age));
    setHeightText(String(profile.heightCm));
    setWeightText(String(profile.weightKg));
    setSmmText(profile.smmKg !== null ? String(profile.smmKg) : '');
    setPbfText(String(profile.pbfPercent));
    setTargetPbfText(
      profile.targetPbfPercent !== null ? String(profile.targetPbfPercent) : '',
    );
    setGoalDirection(profile.goalDirection);
    setUseManualBase(profile.useManualMacroOverride);
    setManualPText(String(profile.manualBaseP));
    setManualFText(String(profile.manualBaseF));
    setManualCText(String(profile.manualBaseC));
    setStepGoalText(String(profile.dailyStepGoal));
    setStepRatioPctText(String(Math.round(profile.stepEatBackRatio * 100)));
  }, [profile]);

  // Activity editor state
  const [editingActivity, setEditingActivity] = useState<Activity | null>(null);
  const [actFormOpen, setActFormOpen] = useState<boolean>(false);
  const [actIcon, setActIcon] = useState<string>('🏃');
  const [actName, setActName] = useState<string>('');
  const [actCDelta, setActCDelta] = useState<string>('0');
  const [actNaLimit, setActNaLimit] = useState<string>('2000');
  const [actError, setActError] = useState<string | null>(null);
  const [deletingAct, setDeletingAct] = useState<Activity | null>(null);

  // Weekly schedule note local state
  const [scheduleNotes, setScheduleNotes] = useState<Record<number, string>>(() =>
    Object.fromEntries(weeklySchedule.map((s) => [s.weekday, s.trainingNote])),
  );

  useEffect(() => {
    setScheduleNotes(
      Object.fromEntries(weeklySchedule.map((s) => [s.weekday, s.trainingNote])),
    );
  }, [weeklySchedule]);

  // AI config state
  const [apiKeyInput, setApiKeyInput] = useState<string>(aiConfig.geminiApiKey);
  const [showKey, setShowKey] = useState<boolean>(false);
  const [priorityMode, setPriorityMode] = useState<AiPriorityMode>(
    aiConfig.priorityMode,
  );
  const [isDiscoveringModels, setIsDiscoveringModels] = useState<boolean>(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);

  useEffect(() => {
    setApiKeyInput(aiConfig.geminiApiKey);
    setPriorityMode(aiConfig.priorityMode);
  }, [aiConfig]);

  // Backup / Reset modals
  const [backupError, setBackupError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    data: BusinessStoresData;
    summary: BackupCounts;
  } | null>(null);
  const [confirmResetSeeds, setConfirmResetSeeds] = useState<boolean>(false);

  const liveMetrics = useMemo(() => {
    const w = Number(weightText);
    const pbf = Number(pbfText);
    const validW = Number.isFinite(w) && w > 0 ? w : profile.weightKg;
    const validPbf =
      Number.isFinite(pbf) && pbf >= 0 && pbf < 100 ? pbf : profile.pbfPercent;

    const { lbm, bmr } = computeLbmAndBmr({
      weightKg: validW,
      pbfPercent: validPbf,
    });
    const base = computeBaseMacros({
      weightKg: validW,
      goalDirection,
      useManualMacroOverride: useManualBase,
      manualBaseP: Number(manualPText) || 0,
      manualBaseF: Number(manualFText) || 0,
      manualBaseC: Number(manualCText) || 0,
    });
    return { lbm, bmr, ...base };
  }, [
    weightText,
    pbfText,
    profile.weightKg,
    profile.pbfPercent,
    goalDirection,
    useManualBase,
    manualPText,
    manualFText,
    manualCText,
  ]);

  const handleSaveProfileForm = async () => {
    setProfileError(null);
    const age = Number(ageText);
    const heightCm = Number(heightText);
    const weightKg = Number(weightText);
    const pbfPercent = Number(pbfText);
    const dailyStepGoal = Number(stepGoalText);
    const ratioPct = Number(stepRatioPctText);

    if (!Number.isFinite(age) || age <= 0 || age > 120) {
      setProfileError('請輸入有效的年齡（1～120）。');
      return;
    }
    if (!Number.isFinite(heightCm) || heightCm <= 0 || heightCm > 260) {
      setProfileError('請輸入有效的身高（cm）。');
      return;
    }
    if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 400) {
      setProfileError('請輸入有效的體重（kg）。');
      return;
    }
    if (!Number.isFinite(pbfPercent) || pbfPercent < 0 || pbfPercent >= 100) {
      setProfileError('請輸入有效的體脂率（0～99.9%）。');
      return;
    }
    if (!Number.isFinite(dailyStepGoal) || dailyStepGoal < 0) {
      setProfileError('每日步數目標不得為負數。');
      return;
    }
    if (!Number.isFinite(ratioPct) || ratioPct < 0 || ratioPct > 100) {
      setProfileError('超額步數回補比例必須介於 0% 至 100%。');
      return;
    }

    let smmKg: number | null = null;
    if (smmText.trim() !== '') {
      const parsedSmm = Number(smmText);
      if (!Number.isFinite(parsedSmm) || parsedSmm < 0) {
        setProfileError('骨骼肌重（SMM）須為非負數或留空。');
        return;
      }
      smmKg = roundTo(parsedSmm, 1);
    }

    let targetPbfPercent: number | null = null;
    if (targetPbfText.trim() !== '') {
      const parsedTpbf = Number(targetPbfText);
      if (!Number.isFinite(parsedTpbf) || parsedTpbf < 0 || parsedTpbf >= 100) {
        setProfileError('目標體脂率須介於 0～99.9% 或留空。');
        return;
      }
      targetPbfPercent = roundTo(parsedTpbf, 1);
    }

    const manualBaseP = Math.max(0, roundTo(Number(manualPText) || 0, 0));
    const manualBaseF = Math.max(0, roundTo(Number(manualFText) || 0, 0));
    const manualBaseC = Math.max(0, roundTo(Number(manualCText) || 0, 0));

    const nextProfile: ProfileSettings = {
      ...profile,
      sex,
      age: roundTo(age, 0),
      heightCm: roundTo(heightCm, 1),
      weightKg: roundTo(weightKg, 1),
      smmKg,
      pbfPercent: roundTo(pbfPercent, 1),
      targetPbfPercent,
      goalDirection,
      useManualMacroOverride: useManualBase,
      manualBaseP,
      manualBaseF,
      manualBaseC,
      dailyStepGoal: roundTo(dailyStepGoal, 0),
      stepEatBackRatio: roundTo(ratioPct / 100, 2),
      updatedAt: new Date().toISOString(),
    };

    await onSaveProfileAndRecalculate(nextProfile);
    onShowToast('已儲存個人指標與目標設定');
  };

  // Activity handlers
  const openNewActivityForm = () => {
    setEditingActivity(null);
    setActIcon('⚡');
    setActName('');
    setActCDelta('0');
    setActNaLimit('2000');
    setActError(null);
    setActFormOpen(true);
  };

  const openEditActivityForm = (act: Activity) => {
    setEditingActivity(act);
    setActIcon(act.icon);
    setActName(act.name);
    setActCDelta(String(act.cDelta));
    setActNaLimit(String(act.naLimit));
    setActError(null);
    setActFormOpen(true);
  };

  const handleSaveActivityForm = async () => {
    setActError(null);
    const cleanName = actName.trim();
    if (!cleanName) {
      setActError('請輸入活動名稱。');
      return;
    }
    const cDelta = Number(actCDelta);
    const naLimit = Number(actNaLimit);
    if (!Number.isFinite(cDelta) || cDelta < -300 || cDelta > 500) {
      setActError('碳水調整量 ΔC 必須介於 -300g 至 +500g。');
      return;
    }
    if (!Number.isFinite(naLimit) || naLimit < 500 || naLimit > 10000) {
      setActError('活動鈉上限不得低於 500mg（上限 10000mg）。');
      return;
    }

    const record: Activity = {
      id: editingActivity ? editingActivity.id : makeActivityId(),
      icon: actIcon.trim() || '🏃',
      name: cleanName,
      cDelta: Math.round(cDelta),
      naLimit: Math.round(naLimit),
      isDefault: editingActivity ? editingActivity.isDefault : false,
      sortOrder: editingActivity ? editingActivity.sortOrder : activities.length,
    };

    await onSaveActivityAndRecalculate(record);
    setActFormOpen(false);
    onShowToast(`已儲存活動「${cleanName}」`);
  };

  // AI settings handlers
  const handleSaveAiSettings = async () => {
    const trimmed = apiKeyInput.trim();
    const keyChanged = trimmed !== aiConfig.geminiApiKey;
    const nextConfig: AiConfig = {
      key: 'singleton',
      geminiApiKey: trimmed,
      priorityMode,
      cachedModels: keyChanged ? [] : aiConfig.cachedModels,
      modelsCachedAt: keyChanged ? null : aiConfig.modelsCachedAt,
    };
    await onSaveAiConfig(nextConfig);
    setAiMessage('已儲存 Gemini AI 設定。');
    onShowToast('已儲存 AI 設定');
  };

  const handleDiscoverModels = async () => {
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setAiMessage('請先輸入 Gemini API Key 再偵測模型。');
      return;
    }
    setIsDiscoveringModels(true);
    setAiMessage(null);
    try {
      const models = await discoverAvailableModels(trimmed);
      const ranked = rankModels(models, priorityMode);
      await onSaveAiConfig({
        key: 'singleton',
        geminiApiKey: trimmed,
        priorityMode,
        cachedModels: ranked,
        modelsCachedAt: new Date().toISOString(),
      });
      setAiMessage(
        `已偵測到 ${ranked.length} 個可用文字模型（優先首位：${ranked[0]?.displayName ?? ranked[0]?.name}）。`,
      );
      onShowToast(`成功偵測 ${ranked.length} 個可用模型`);
    } catch (err) {
      setAiMessage(
        err instanceof Error ? err.message : '模型探索失敗，請檢查網路與金鑰。',
      );
    } finally {
      setIsDiscoveringModels(false);
    }
  };

  // Backup export & import handlers (§7)
  const handleExportBackup = async () => {
    setBackupError(null);
    try {
      const stores = await onExportBackupData();
      const envelope = buildBackupEnvelope(stores);
      const jsonText = JSON.stringify(envelope, null, 2);
      const fileName = `meal-log-backup-${localToday}.json`;
      const file = new File([jsonText], fileName, {
        type: 'application/json',
      });

      const canUseShareSheet =
        typeof navigator.canShare === 'function' &&
        typeof navigator.share === 'function' &&
        navigator.canShare({ files: [file] });

      if (canUseShareSheet) {
        try {
          await navigator.share({
            files: [file],
            title: '每日餐單記錄 3.0 備份檔',
          });
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return;
          }
          throw err;
        }
      } else {
        const blob = new Blob([jsonText], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }

      await onMarkBackupCompleted();
      onShowToast('已完成完整備份檔匯出');
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : '匯出備份檔時發生錯誤。',
      );
    }
  };

  const handleImportFileSelected = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    setBackupError(null);
    try {
      const text = await readFileAsText(file);
      const result = validateBackupPayload(text);
      if (!result.ok) {
        setBackupError(result.error);
        return;
      }
      setPendingImport({
        data: result.envelope.data,
        summary: result.summary,
      });
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : '讀取備份檔案失敗。',
      );
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleClearCacheAndReload = async () => {
    if (!isOnline) {
      return;
    }
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
      window.location.reload();
    } catch {
      onShowToast('清除快取失敗，請手動重新整理頁面');
    }
  };

  const handleCopyDiagnostics = async () => {
    const report = getDiagnosticReport();
    try {
      await navigator.clipboard.writeText(report);
      onShowToast('已複製最近 50 筆診斷紀錄');
    } catch {
      onShowToast('剪貼簿複製失敗');
    }
  };

  const sortedCachedModels = useMemo(
    () => rankModels(aiConfig.cachedModels, priorityMode),
    [aiConfig.cachedModels, priorityMode],
  );

  return (
    <>
      {/* 1–3. Personal Profile, InBody, Goal Direction & Step Eat-Back */}
      <section className="card" aria-label="個人基本資料與目標設定">
        <h2 className="card-title" style={{ marginBottom: 10 }}>
          個人指標、InBody 與步數碳水回補
        </h2>

        <div
          className="banner banner-info"
          style={{ borderRadius: 8, marginBottom: 12 }}
        >
          <span>
            除脂體重 <strong>LBM = {formatOneDecimal(liveMetrics.lbm)} kg</strong>｜
            基礎代謝 <strong>BMR = {liveMetrics.bmr} kcal</strong>
          </span>
        </div>

        <div className="grid-2">
          <label className="field-label">
            生理性別
            <select
              aria-label="生理性別"
              value={sex}
              onChange={(e) => setSex(e.target.value as 'male' | 'female')}
            >
              <option value="male">男性</option>
              <option value="female">女性</option>
            </select>
          </label>
          <label className="field-label">
            年齡
            <input
              type="text"
              inputMode="numeric"
              aria-label="年齡"
              value={ageText}
              onChange={(e) => setAgeText(e.target.value)}
            />
          </label>
          <label className="field-label">
            身高 (cm)
            <input
              type="text"
              inputMode="decimal"
              aria-label="身高"
              value={heightText}
              onChange={(e) => setHeightText(e.target.value)}
            />
          </label>
          <label className="field-label">
            體重 (kg)
            <input
              type="text"
              inputMode="decimal"
              aria-label="體重"
              value={weightText}
              onChange={(e) => setWeightText(e.target.value)}
            />
          </label>
          <label className="field-label">
            體脂率 PBF (%)
            <input
              type="text"
              inputMode="decimal"
              aria-label="體脂率"
              value={pbfText}
              onChange={(e) => setPbfText(e.target.value)}
            />
          </label>
          <label className="field-label">
            骨骼肌重 SMM (kg，選填)
            <input
              type="text"
              inputMode="decimal"
              aria-label="骨骼肌重"
              placeholder="選填"
              value={smmText}
              onChange={(e) => setSmmText(e.target.value)}
            />
          </label>
          <label className="field-label">
            目標體脂率 (% ，選填)
            <input
              type="text"
              inputMode="decimal"
              aria-label="目標體脂率"
              placeholder="選填"
              value={targetPbfText}
              onChange={(e) => setTargetPbfText(e.target.value)}
            />
          </label>
          <label className="field-label">
            體態目標方向
            <select
              aria-label="體態目標方向"
              value={goalDirection}
              onChange={(e) => setGoalDirection(e.target.value as GoalDirection)}
            >
              {GOAL_DIRECTIONS.map((dir) => (
                <option key={dir} value={dir}>
                  {GOAL_LABELS[dir]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="checkbox-row" style={{ marginTop: 10 }}>
          <input
            type="checkbox"
            checked={useManualBase}
            onChange={(e) => setUseManualBase(e.target.checked)}
          />
          啟用全域手動基準克數（取代體重倍率）
        </label>

        {useManualBase && (
          <div className="grid-3" style={{ marginTop: 6 }}>
            <label className="field-label">
              手動 P (g)
              <input
                type="text"
                inputMode="numeric"
                aria-label="全域手動蛋白質"
                value={manualPText}
                onChange={(e) => setManualPText(e.target.value)}
              />
            </label>
            <label className="field-label">
              手動 F (g)
              <input
                type="text"
                inputMode="numeric"
                aria-label="全域手動脂肪"
                value={manualFText}
                onChange={(e) => setManualFText(e.target.value)}
              />
            </label>
            <label className="field-label">
              手動 C (g)
              <input
                type="text"
                inputMode="numeric"
                aria-label="全域手動碳水"
                value={manualCText}
                onChange={(e) => setManualCText(e.target.value)}
              />
            </label>
          </div>
        )}

        <div className="muted-text" style={{ marginTop: 6 }}>
          目前基準營養素：P = {liveMetrics.baseP}g / F = {liveMetrics.baseF}g / C ={' '}
          {liveMetrics.baseC}g
        </div>

        <div className="grid-2" style={{ marginTop: 12 }}>
          <label className="field-label">
            每日步數門檻
            <input
              type="text"
              inputMode="numeric"
              aria-label="每日步數門檻"
              value={stepGoalText}
              onChange={(e) => setStepGoalText(e.target.value)}
            />
          </label>
          <label className="field-label">
            超額步數回補比例 (%)
            <input
              type="text"
              inputMode="numeric"
              aria-label="超額步數回補比例"
              value={stepRatioPctText}
              onChange={(e) => setStepRatioPctText(e.target.value)}
            />
          </label>
        </div>

        <div className="chip-row" style={{ marginTop: 8 }}>
          {STEP_RATIO_PRESETS.map((pct) => (
            <button
              key={pct}
              type="button"
              className={`chip${Number(stepRatioPctText) === pct ? ' active' : ''}`}
              onClick={() => setStepRatioPctText(String(pct))}
            >
              回補 {pct}%
            </button>
          ))}
        </div>

        {profileError && <div className="error-text">{profileError}</div>}

        <button
          type="button"
          className="btn-primary"
          style={{ width: '100%', marginTop: 12 }}
          onClick={() => void handleSaveProfileForm()}
        >
          儲存個人設定
        </button>
      </section>

      {/* 4A. Custom Activities CRUD */}
      <section className="card" aria-label="自訂活動管理">
        <div className="card-title-row">
          <h2 className="card-title">訓練與活動類型管理</h2>
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={openNewActivityForm}
          >
            + 新增活動
          </button>
        </div>
        <div className="meal-item-list">
          {activities.map((act) => (
            <div key={act.id} className="meal-item-row">
              <div className="meal-item-header">
                <span>
                  {act.icon} <strong>{act.name}</strong>{' '}
                  <span className="muted-text">
                    （ΔC {act.cDelta >= 0 ? `+${act.cDelta}` : act.cDelta}g｜鈉上限{' '}
                    {act.naLimit}mg）
                  </span>
                </span>
                <div className="row-gap">
                  <button
                    type="button"
                    className="btn-sm"
                    onClick={() => openEditActivityForm(act)}
                  >
                    編輯
                  </button>
                  <button
                    type="button"
                    className="btn-danger btn-sm"
                    disabled={act.id === 'rest'}
                    onClick={() => setDeletingAct(act)}
                  >
                    刪除
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4B. Weekly Schedule */}
      <section className="card" aria-label="每週固定課表">
        <h2 className="card-title" style={{ marginBottom: 8 }}>
          週一至週日固定課表
        </h2>
        <div className="meal-item-list">
          {weeklySchedule.map((entry) => (
            <div key={entry.weekday} className="meal-item-row">
              <div className="grid-2" style={{ alignItems: 'center' }}>
                <label className="field-label">
                  {WEEKDAY_LABELS[entry.weekday]}
                  <select
                    aria-label={`${WEEKDAY_LABELS[entry.weekday]}活動`}
                    value={entry.activityId}
                    onChange={(e) =>
                      void onSaveScheduleEntryAndRecalculate({
                        weekday: entry.weekday,
                        activityId: e.target.value,
                        trainingNote: scheduleNotes[entry.weekday] ?? '',
                      })
                    }
                  >
                    {activities.map((act) => (
                      <option key={act.id} value={act.id}>
                        {act.icon} {act.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  課表備註
                  <input
                    type="text"
                    maxLength={60}
                    placeholder="選填備註"
                    value={scheduleNotes[entry.weekday] ?? ''}
                    onChange={(e) =>
                      setScheduleNotes((prev) => ({
                        ...prev,
                        [entry.weekday]: e.target.value,
                      }))
                    }
                    onBlur={() => {
                      const nextNote = (scheduleNotes[entry.weekday] ?? '').slice(
                        0,
                        60,
                      );
                      if (nextNote !== entry.trainingNote) {
                        void onSaveScheduleEntryAndRecalculate({
                          weekday: entry.weekday,
                          activityId: entry.activityId,
                          trainingNote: nextNote,
                        });
                      }
                    }}
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Cloud Gemini API Settings & Setup Guide */}
      <section className="card" aria-label="雲端 Gemini API 設定">
        <h2 className="card-title" style={{ marginBottom: 8 }}>
          雲端 Gemini AI 設定（本機保存，不含於備份檔）
        </h2>

        <label className="field-label">
          Google AI Studio API Key
          <div className="row-gap">
            <input
              type={showKey ? 'text' : 'password'}
              aria-label="Gemini API Key"
              placeholder="貼上 AIza 開頭的金鑰（免金鑰可留空）"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
            <button
              type="button"
              className="btn-sm"
              style={{ whiteSpace: 'nowrap' }}
              onClick={() => setShowKey((v) => !v)}
            >
              {showKey ? '隱藏' : '顯示'}
            </button>
          </div>
        </label>

        <label className="field-label" style={{ marginTop: 10 }}>
          模型優先順序模式
          <select
            aria-label="模型優先模式"
            value={priorityMode}
            onChange={(e) => setPriorityMode(e.target.value as AiPriorityMode)}
          >
            <option value="pro_first">Pro 優先模式（分析深入，429 自動降級 Flash）</option>
            <option value="flash_first">Flash 優先模式（速度快、省免費額度）</option>
          </select>
        </label>

        <div className="grid-2" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleSaveAiSettings()}
          >
            儲存 AI 設定
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={!isOnline || isDiscoveringModels}
            onClick={() => void handleDiscoverModels()}
          >
            {isDiscoveringModels ? '偵測中…' : '一鍵偵測可用模型'}
          </button>
        </div>

        {aiMessage && (
          <div className="muted-text" style={{ marginTop: 8 }}>
            {aiMessage}
          </div>
        )}

        {sortedCachedModels.length > 0 && (
          <div className="muted-text" style={{ marginTop: 6 }}>
            已快取模型：{sortedCachedModels.map((m) => m.displayName).join('、')}
          </div>
        )}

        <details style={{ marginTop: 12, fontSize: 14 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            查看免金鑰使用方式與 API Key 申請教學
          </summary>
          <div className="muted-text" style={{ marginTop: 8 }}>
            <p style={{ margin: '0 0 6px' }}>
              <strong>方案 A（免申請金鑰）：</strong>於「報告與 AI」分頁點擊「方式
              1：一鍵複製精簡報告」，直接打開手機上的 Gemini App 貼入既有教練對話即可。
            </p>
            <p style={{ margin: 0 }}>
              <strong>方案 B（App 內一鍵分析與 AI 估算食材）：</strong>前往 Google AI
              Studio（aistudio.google.com）登入 Google 帳號 → 點選 Get API key → 建立免費或付費專案金鑰後貼入上方欄位並儲存。金鑰只存在這支手機本機，匯出備份檔時自動排除。
            </p>
          </div>
        </details>
      </section>

      {/* 6. Backup & Restore */}
      <section className="card" aria-label="資料備份與還原">
        <h2 className="card-title" style={{ marginBottom: 6 }}>
          手機本機備份與還原
        </h2>
        <div className="muted-text" style={{ marginBottom: 10 }}>
          上次備份時間：{profile.lastBackupAt.slice(0, 10)}｜狀態：
          {profile.hasUnsavedChangesSinceBackup
            ? '有尚未備份的新變更'
            : '與最新備份同步'}
        </div>

        <div className="grid-2">
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleExportBackup()}
          >
            匯出完整備份檔
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            匯入備份檔 (.json)
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          aria-label="匯入備份檔案選擇器"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={(e) => void handleImportFileSelected(e.target.files?.[0])}
        />

        <button
          type="button"
          className="btn-danger"
          style={{ width: '100%', marginTop: 10 }}
          onClick={() => setConfirmResetSeeds(true)}
        >
          還原預設 78 項食材
        </button>

        {backupError && <div className="error-text">{backupError}</div>}
      </section>

      {/* 7. System Maintenance & Diagnostics */}
      <section className="card" aria-label="系統維護與錯誤診斷">
        <div className="card-title-row">
          <h2 className="card-title">系統維護與診斷</h2>
          <span className="muted-text">版本 v3.0.0</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => void onCheckForUpdate()}
          >
            檢查新版本更新
          </button>
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => void handleClearCacheAndReload()}
          >
            清除快取並重新載入（保留飲食資料庫）
          </button>
          {!isOnline && (
            <div className="muted-text">
              目前離線，需連上網路後才能執行「檢查新版本」與「清除快取並重新載入」。
            </div>
          )}
          <button type="button" onClick={() => void handleCopyDiagnostics()}>
            複製最近 50 筆錯誤紀錄
          </button>
        </div>
      </section>

      {/* Activity Add / Edit Modal */}
      {actFormOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="新增或編輯活動">
          <div className="modal-dialog">
            <h3 className="card-title" style={{ marginBottom: 10 }}>
              {editingActivity ? `編輯活動：${editingActivity.name}` : '新增自訂活動'}
            </h3>
            <div className="grid-2">
              <label className="field-label">
                圖示 Emoji
                <input
                  type="text"
                  aria-label="活動圖示"
                  value={actIcon}
                  onChange={(e) => setActIcon(e.target.value)}
                />
              </label>
              <label className="field-label">
                活動名稱
                <input
                  type="text"
                  aria-label="活動名稱"
                  value={actName}
                  onChange={(e) => setActName(e.target.value)}
                />
              </label>
              <label className="field-label">
                碳水調整 ΔC (-300..+500)
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="活動碳水調整"
                  value={actCDelta}
                  onChange={(e) => setActCDelta(e.target.value)}
                />
              </label>
              <label className="field-label">
                鈉上限 Na (&gt;= 500mg)
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="活動鈉上限"
                  value={actNaLimit}
                  onChange={(e) => setActNaLimit(e.target.value)}
                />
              </label>
            </div>
            {actError && <div className="error-text">{actError}</div>}
            <div className="grid-2" style={{ marginTop: 14 }}>
              <button type="button" onClick={() => setActFormOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void handleSaveActivityForm()}
              >
                儲存活動
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Activity Delete Confirmation Modal */}
      {deletingAct && (
        <div className="modal-backdrop" role="alertdialog" aria-modal="true" aria-label="確認刪除活動">
          <div className="modal-dialog">
            <h3 className="card-title" style={{ marginBottom: 8 }}>
              確認刪除活動「{deletingAct.name}」？
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: 14 }}>
              刪除後，引用此活動的星期課表與今日之後未鎖定的紀錄將自動改派為「休息日」，過去歷史紀錄保持不變。
            </p>
            <div className="grid-2">
              <button type="button" onClick={() => setDeletingAct(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  const target = deletingAct;
                  setDeletingAct(null);
                  void onDeleteActivityAndRecalculate(target.id).then(() =>
                    onShowToast(`已刪除活動「${target.name}」`),
                  );
                }}
              >
                確認刪除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Confirmation Modal */}
      {pendingImport && (
        <div className="modal-backdrop" role="alertdialog" aria-modal="true" aria-label="確認匯入備份檔">
          <div className="modal-dialog">
            <h3 className="card-title" style={{ marginBottom: 8 }}>
              確認還原此備份檔？
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 14 }}>
              檔案驗證通過，摘要：共 <strong>{pendingImport.summary.dailyLogs}</strong>{' '}
              天飲食紀錄、<strong>{pendingImport.summary.foods}</strong> 項食材、
              <strong>{pendingImport.summary.activities}</strong> 項活動、
              <strong>{pendingImport.summary.templates}</strong> 組範本。
            </p>
            <p className="muted-text" style={{ margin: '0 0 16px' }}>
              確認後將以單一交易完整覆寫目前手機上的紀錄（本機 API Key 設定不受影響）。
            </p>
            <div className="grid-2">
              <button type="button" onClick={() => setPendingImport(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  const payload = pendingImport.data;
                  setPendingImport(null);
                  void onImportBackupAtomically(payload).then(() =>
                    onShowToast('已完成備份還原'),
                  );
                }}
              >
                確認匯入還原
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset 78 Seed Foods Confirmation Modal */}
      {confirmResetSeeds && (
        <div className="modal-backdrop" role="alertdialog" aria-modal="true" aria-label="確認還原預設食材">
          <div className="modal-dialog">
            <h3 className="card-title" style={{ marginBottom: 8 }}>
              確認還原預設 78 項食材？
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: 14 }}>
              將把內建 78 項預設食材恢復為出廠營養素與分類設定，您自行新增的自訂食材將完整保留。
            </p>
            <div className="grid-2">
              <button type="button" onClick={() => setConfirmResetSeeds(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  setConfirmResetSeeds(false);
                  void onResetSeedFoods().then(() =>
                    onShowToast('已還原預設 78 項食材'),
                  );
                }}
              >
                確認還原
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
