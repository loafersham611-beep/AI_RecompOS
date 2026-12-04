import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildOverridePrefill,
  cloneMealsWithNewEntryIds,
  computeItemNutrition,
  computeStepMetrics,
  createDailyLogSnapshot,
  createEmptyMeals,
  createLoggedMealItemFromFood,
  flattenLogMeals,
  formatEquivalentAmount,
  formatOneDecimal,
  getDefaultMultiplierAndStep,
  normalizeMultiplier,
  resolveDailyTargets,
  sumMealsNutrition,
} from '../../domain/calculations';
import {
  getIsoWeekday,
  parseStepCountFromClipboard,
  shiftLocalDate,
} from '../../domain/dateAndParsers';
import {
  FOOD_CATEGORIES,
  MEAL_SLOTS,
  type Activity,
  type DailyLog,
  type FoodCategory,
  type FoodItem,
  type LoggedMealItem,
  type MealSlotId,
  type MealTemplate,
  type ProfileSettings,
  type SingleDayOverride,
  type WeeklyScheduleEntry,
} from '../../domain/types';

export interface TodayLogTabProps {
  selectedDate: string;
  localToday: string;
  profile: ProfileSettings;
  activities: Activity[];
  weeklySchedule: WeeklyScheduleEntry[];
  foods: FoodItem[];
  templates: MealTemplate[];
  currentLog: DailyLog | null;
  previousDayLog: DailyLog | null;
  onSelectDate: (date: string) => void;
  onSaveDailyLog: (log: DailyLog) => Promise<void>;
  onSaveTemplate: (template: MealTemplate) => Promise<void>;
  onDeleteTemplate: (templateId: string) => Promise<void>;
  onShowToast: (message: string) => void;
}

interface DrawerState {
  slotId: MealSlotId;
  editingEntry: LoggedMealItem | null;
}

interface PendingConfirmAction {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

function makeEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `entry_${crypto.randomUUID()}`;
  }
  return `entry_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeTemplateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tpl_${crypto.randomUUID()}`;
  }
  return `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function TodayLogTab({
  selectedDate,
  localToday,
  profile,
  activities,
  weeklySchedule,
  foods,
  templates,
  currentLog,
  previousDayLog,
  onSelectDate,
  onSaveDailyLog,
  onSaveTemplate,
  onDeleteTemplate,
  onShowToast,
}: TodayLogTabProps) {
  const stepInputRef = useRef<HTMLInputElement | null>(null);

  const previewLog = useMemo<DailyLog>(() => {
    if (currentLog) {
      return currentLog;
    }
    const weekday = getIsoWeekday(selectedDate);
    const sched = weeklySchedule.find((s) => s.weekday === weekday);
    const fallbackRest =
      activities.find((a) => a.id === 'rest') ?? activities[0]!;
    const matchedAct =
      activities.find((a) => a.id === sched?.activityId) ?? fallbackRest;
    return createDailyLogSnapshot(
      selectedDate,
      profile,
      matchedAct,
      sched?.trainingNote ?? '',
    );
  }, [currentLog, selectedDate, weeklySchedule, activities, profile]);

  const [stepsInput, setStepsInput] = useState<string>(String(previewLog.steps));
  const [noteInput, setNoteInput] = useState<string>(previewLog.trainingNote);

  useEffect(() => {
    setStepsInput(String(previewLog.steps));
    setNoteInput(previewLog.trainingNote);
  }, [previewLog.date, previewLog.steps, previewLog.trainingNote]);

  // Meal item drawer state
  const [drawer, setDrawer] = useState<DrawerState | null>(null);
  const [drawerCategory, setDrawerCategory] = useState<FoodCategory | '全部'>('全部');
  const [drawerQuery, setDrawerQuery] = useState<string>('');
  const [selectedFoodId, setSelectedFoodId] = useState<string>('');
  const [multiplierText, setMultiplierText] = useState<string>('1');

  // Single-day override modal state
  const [overrideModalOpen, setOverrideModalOpen] = useState<boolean>(false);
  const [overrideP, setOverrideP] = useState<string>('0');
  const [overrideF, setOverrideF] = useState<string>('0');
  const [overrideC, setOverrideC] = useState<string>('0');
  const [overrideNa, setOverrideNa] = useState<string>('2000');
  const [overrideError, setOverrideError] = useState<string | null>(null);

  // Template modal state
  const [templateModalOpen, setTemplateModalOpen] = useState<boolean>(false);
  const [newTemplateName, setNewTemplateName] = useState<string>('');

  // Secondary confirmation modal state
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmAction | null>(null);

  const profileBasisForDate = useMemo(() => {
    if (currentLog && selectedDate < localToday) {
      const snap = currentLog.targetSnapshot;
      return {
        weightKg: snap.weightKg,
        pbfPercent: snap.pbfPercent,
        goalDirection: snap.goalDirection,
        useManualMacroOverride: snap.useManualMacroOverride,
        manualBaseP: snap.baseP,
        manualBaseF: snap.baseF,
        manualBaseC: snap.baseC,
        dailyStepGoal: snap.dailyStepGoal,
        stepEatBackRatio: snap.stepEatBackRatio,
      };
    }
    return profile;
  }, [currentLog, selectedDate, localToday, profile]);

  const allLoggedItems = useMemo(
    () => flattenLogMeals(previewLog.meals),
    [previewLog.meals],
  );
  const hasAnyMeals = allLoggedItems.length > 0;
  const dayNutrition = useMemo(
    () => sumMealsNutrition(allLoggedItems),
    [allLoggedItems],
  );

  const stepMetrics = useMemo(
    () =>
      computeStepMetrics(
        previewLog.steps,
        profileBasisForDate.weightKg,
        profileBasisForDate.dailyStepGoal,
        profileBasisForDate.stepEatBackRatio,
      ),
    [previewLog.steps, profileBasisForDate],
  );

  const isHistoricalDeletedActivity =
    currentLog !== null &&
    !activities.some((act) => act.id === currentLog.activityId);

  const persistUpdatedLog = async (patch: {
    activityId?: string;
    activitySnapshot?: DailyLog['activitySnapshot'];
    trainingNote?: string;
    steps?: number;
    singleDayOverride?: SingleDayOverride | null;
    meals?: DailyLog['meals'];
  }) => {
    const nextActivitySnapshot =
      patch.activitySnapshot ?? previewLog.activitySnapshot;
    const nextSteps = patch.steps ?? previewLog.steps;
    const nextOverride =
      patch.singleDayOverride !== undefined
        ? patch.singleDayOverride
        : previewLog.singleDayOverride;

    const nextTargetSnapshot = resolveDailyTargets(
      profileBasisForDate,
      nextActivitySnapshot,
      nextSteps,
      nextOverride,
    );

    const nextLog: DailyLog = {
      ...previewLog,
      activityId: patch.activityId ?? previewLog.activityId,
      activitySnapshot: nextActivitySnapshot,
      trainingNote: patch.trainingNote ?? previewLog.trainingNote,
      steps: nextSteps,
      singleDayOverride: nextOverride,
      targetSnapshot: nextTargetSnapshot,
      meals: patch.meals ?? previewLog.meals,
      updatedAt: new Date().toISOString(),
    };

    await onSaveDailyLog(nextLog);
  };

  const handleActivityChange = async (nextId: string) => {
    const chosen = activities.find((a) => a.id === nextId);
    if (!chosen) {
      return;
    }
    await persistUpdatedLog({
      activityId: chosen.id,
      activitySnapshot: {
        name: chosen.name,
        icon: chosen.icon,
        cDelta: chosen.cDelta,
        naLimit: chosen.naLimit,
      },
    });
  };

  const handleNoteCommit = async () => {
    const trimmed = noteInput.slice(0, 60);
    if (trimmed === previewLog.trainingNote && currentLog === null) {
      return;
    }
    if (trimmed !== previewLog.trainingNote) {
      await persistUpdatedLog({ trainingNote: trimmed });
    }
  };

  const commitStepsValue = async (nextSteps: number) => {
    const clamped = Math.max(0, Math.min(150000, Math.round(nextSteps)));
    setStepsInput(String(clamped));
    await persistUpdatedLog({ steps: clamped });
  };

  const handleStepsInputChange = async (rawVal: string) => {
    setStepsInput(rawVal);
    if (rawVal.trim() === '') {
      return;
    }
    const parsed = Number(rawVal);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 150000) {
      await persistUpdatedLog({ steps: Math.round(parsed) });
    }
  };

  const handlePasteSteps = async () => {
    try {
      const clipText = await navigator.clipboard.readText();
      const parsed = parseStepCountFromClipboard(clipText);
      if (parsed === null) {
        stepInputRef.current?.focus();
        onShowToast('剪貼簿未偵測到有效步數，請手動輸入');
        return;
      }
      await commitStepsValue(parsed);
      onShowToast(`已貼上 ${parsed} 步`);
    } catch {
      stepInputRef.current?.focus();
      onShowToast('無法讀取剪貼簿權限，請手動輸入步數');
    }
  };

  const openOverrideEditor = () => {
    const prefill = buildOverridePrefill(previewLog.targetSnapshot);
    setOverrideP(String(prefill.targetP));
    setOverrideF(String(prefill.targetF));
    setOverrideC(String(prefill.targetC));
    setOverrideNa(String(prefill.targetNa));
    setOverrideError(null);
    setOverrideModalOpen(true);
  };

  const handleSaveOverride = async () => {
    const p = Number(overrideP);
    const f = Number(overrideF);
    const c = Number(overrideC);
    const na = Number(overrideNa);
    if (
      !Number.isFinite(p) ||
      p < 0 ||
      !Number.isFinite(f) ||
      f < 0 ||
      !Number.isFinite(c) ||
      c < 0
    ) {
      setOverrideError('三大營養素目標須為 0 以上的有效數值。');
      return;
    }
    if (!Number.isFinite(na) || na < 500) {
      setOverrideError('單日鈉上限不得低於 500mg。');
      return;
    }

    await persistUpdatedLog({
      singleDayOverride: {
        enabled: true,
        targetP: Math.round(p),
        targetF: Math.round(f),
        targetC: Math.round(c),
        targetNa: Math.round(na),
      },
    });
    setOverrideModalOpen(false);
    onShowToast('已開啟單日手動目標鎖定');
  };

  const handleUnlockOverride = async () => {
    await persistUpdatedLog({ singleDayOverride: null });
    setOverrideModalOpen(false);
    onShowToast('已解除單日目標鎖定');
  };

  // Meal item drawer helpers
  const openAddMealDrawer = (slotId: MealSlotId) => {
    setDrawer({ slotId, editingEntry: null });
    setDrawerCategory('全部');
    setDrawerQuery('');
    const initialFood = foods[0];
    if (initialFood) {
      setSelectedFoodId(initialFood.id);
      const { defaultMultiplier } = getDefaultMultiplierAndStep(
        initialFood.category,
      );
      setMultiplierText(String(defaultMultiplier));
    } else {
      setSelectedFoodId('');
      setMultiplierText('1');
    }
  };

  const openEditMealDrawer = (slotId: MealSlotId, entry: LoggedMealItem) => {
    setDrawer({ slotId, editingEntry: entry });
    setDrawerCategory(entry.categorySnapshot);
    setDrawerQuery('');
    setSelectedFoodId(entry.foodId);
    setMultiplierText(String(entry.multiplier));
  };

  const filteredDrawerFoods = useMemo(() => {
    const keyword = drawerQuery.trim().toLowerCase();
    return foods.filter((food) => {
      if (drawerCategory !== '全部' && food.category !== drawerCategory) {
        return false;
      }
      if (keyword && !food.name.toLowerCase().includes(keyword)) {
        return false;
      }
      return true;
    });
  }, [foods, drawerCategory, drawerQuery]);

  const activeDrawerFood = useMemo<FoodItem | null>(() => {
    if (!drawer) {
      return null;
    }
    const found = foods.find((f) => f.id === selectedFoodId);
    if (found) {
      return found;
    }
    if (drawer.editingEntry) {
      const e = drawer.editingEntry;
      return {
        id: e.foodId,
        category: e.categorySnapshot,
        name: e.nameSnapshot,
        unit: e.unitSnapshot,
        weightBasis: null,
        p: e.pPerUnit,
        f: e.fPerUnit,
        c: e.cPerUnit,
        na: e.naPerUnit,
        kcalOverride: e.kcalOverridePerUnit,
        isSeed: false,
        updatedAt: '',
      };
    }
    return null;
  }, [drawer, foods, selectedFoodId]);

  const handleSelectFoodInDrawer = (food: FoodItem) => {
    setSelectedFoodId(food.id);
    const { defaultMultiplier } = getDefaultMultiplierAndStep(food.category);
    setMultiplierText(String(defaultMultiplier));
  };

  const drawerStepperInfo = useMemo(() => {
    const category = activeDrawerFood?.category ?? '主食';
    return getDefaultMultiplierAndStep(category);
  }, [activeDrawerFood]);

  const currentNormalizedMultiplier = useMemo(() => {
    const parsed = Number(multiplierText);
    return normalizeMultiplier(parsed);
  }, [multiplierText]);

  const adjustDrawerMultiplier = (delta: number) => {
    const base = Number.isFinite(Number(multiplierText))
      ? Number(multiplierText)
      : drawerStepperInfo.defaultMultiplier;
    const next = normalizeMultiplier(base + delta);
    setMultiplierText(String(next));
  };

  const handleSaveDrawerItem = async () => {
    if (!drawer || !activeDrawerFood) {
      return;
    }
    if (currentNormalizedMultiplier <= 0) {
      onShowToast('份量倍率必須大於 0');
      return;
    }

    const nextMeals: DailyLog['meals'] = {
      breakfast: [...previewLog.meals.breakfast],
      lunch: [...previewLog.meals.lunch],
      snack: [...previewLog.meals.snack],
      dinner: [...previewLog.meals.dinner],
      supplement: [...previewLog.meals.supplement],
    };

    const slotList = nextMeals[drawer.slotId];
    if (drawer.editingEntry) {
      const idx = slotList.findIndex(
        (it) => it.entryId === drawer.editingEntry!.entryId,
      );
      const updatedItem: LoggedMealItem =
        activeDrawerFood.id === drawer.editingEntry.foodId &&
        !foods.some((f) => f.id === activeDrawerFood.id)
          ? {
              ...drawer.editingEntry,
              multiplier: currentNormalizedMultiplier,
            }
          : createLoggedMealItemFromFood(
              activeDrawerFood,
              currentNormalizedMultiplier,
              drawer.editingEntry.entryId,
            );
      if (idx >= 0) {
        slotList[idx] = updatedItem;
      } else {
        slotList.push(updatedItem);
      }
    } else {
      slotList.push(
        createLoggedMealItemFromFood(
          activeDrawerFood,
          currentNormalizedMultiplier,
          makeEntryId(),
        ),
      );
    }

    await persistUpdatedLog({ meals: nextMeals });
    setDrawer(null);
  };

  const handleDeleteMealItem = async (slotId: MealSlotId, entryId: string) => {
    const nextMeals: DailyLog['meals'] = {
      ...previewLog.meals,
      [slotId]: previewLog.meals[slotId].filter((it) => it.entryId !== entryId),
    };
    await persistUpdatedLog({ meals: nextMeals });
  };

  // Batch meal operations
  const handleCopyPreviousDay = async () => {
    if (!previousDayLog || flattenLogMeals(previousDayLog.meals).length === 0) {
      onShowToast('前一日尚無餐點紀錄可複製');
      return;
    }

    const applyCopy = async () => {
      const cloned = cloneMealsWithNewEntryIds(previousDayLog.meals, makeEntryId);
      await persistUpdatedLog({ meals: cloned });
      onShowToast('已複製前一日 5 餐內容');
    };

    if (hasAnyMeals) {
      setPendingConfirm({
        title: '確認覆蓋當日餐單？',
        description:
          '目前選取日期已有餐點紀錄，複製前一日餐單將取代當日 5 個餐次（當日步數與活動保持不變）。',
        confirmLabel: '確認複製覆蓋',
        onConfirm: applyCopy,
      });
      return;
    }

    await applyCopy();
  };

  const handleClearTodayMeals = () => {
    if (!hasAnyMeals) {
      onShowToast('當日尚無餐點紀錄');
      return;
    }
    setPendingConfirm({
      title: '確認清空當日餐單？',
      description: '將清空目前選取日期的 5 個餐次內容，當日步數與活動設定將保留。',
      confirmLabel: '確認清空',
      onConfirm: async () => {
        await persistUpdatedLog({ meals: createEmptyMeals() });
        onShowToast('已清空當日餐單');
      },
    });
  };

  const handleSaveCurrentAsTemplate = async () => {
    const cleanName = newTemplateName.trim();
    if (!cleanName) {
      onShowToast('請輸入範本名稱');
      return;
    }
    if (!hasAnyMeals) {
      onShowToast('當日尚無餐點可儲存為範本');
      return;
    }
    const nowIso = new Date().toISOString();
    await onSaveTemplate({
      id: makeTemplateId(),
      name: cleanName,
      slots: cloneMealsWithNewEntryIds(previewLog.meals, makeEntryId),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setNewTemplateName('');
    onShowToast(`已儲存範本「${cleanName}」`);
  };

  const handleLoadTemplate = async (tpl: MealTemplate) => {
    const applyTemplate = async () => {
      const cloned = cloneMealsWithNewEntryIds(tpl.slots, makeEntryId);
      await persistUpdatedLog({ meals: cloned });
      setTemplateModalOpen(false);
      onShowToast(`已套用範本「${tpl.name}」`);
    };

    if (hasAnyMeals) {
      setTemplateModalOpen(false);
      setPendingConfirm({
        title: `確認套用範本「${tpl.name}」？`,
        description:
          '目前選取日期已有餐點紀錄，載入範本將取代當日 5 個餐次（當日步數與活動保持不變）。',
        confirmLabel: '確認載入範本',
        onConfirm: applyTemplate,
      });
      return;
    }

    await applyTemplate();
  };

  const targets = previewLog.targetSnapshot;
  const remainingKcal = targets.targetKcal - dayNutrition.kcal;

  const renderProgress = (
    label: string,
    current: number,
    target: number,
    unit: string,
  ) => {
    const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
    const isOver = target > 0 && current > target;
    return (
      <div className="progress-row">
        <div className="progress-label-line">
          <span>{label}</span>
          <span>
            <strong>{current}</strong> / {target}
            {unit}
          </span>
        </div>
        <div className="progress-track">
          <div
            className={`progress-fill${isOver ? ' over' : ''}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <>
      {/* 1. Date switcher */}
      <section className="card" aria-label="日期切換">
        <div className="date-nav-bar">
          <button
            type="button"
            className="btn-sm"
            onClick={() => onSelectDate(shiftLocalDate(selectedDate, -1))}
          >
            ◀ 前一日
          </button>
          <input
            type="date"
            aria-label="選取紀錄日期"
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) {
                onSelectDate(e.target.value);
              }
            }}
          />
          <button
            type="button"
            className="btn-sm"
            onClick={() => onSelectDate(shiftLocalDate(selectedDate, 1))}
          >
            後一日 ▶
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => onSelectDate(localToday)}
          >
            回今日
          </button>
        </div>
      </section>

      {/* 2. Target & intake summary card */}
      <section className="card" aria-label="當日營養摘要">
        <div className="card-title-row">
          <h2 className="card-title">當日目標與攝取進度</h2>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={openOverrideEditor}
          >
            {previewLog.singleDayOverride?.enabled
              ? '編輯單日鎖定'
              : '單日手動目標覆寫'}
          </button>
        </div>
        <div className="source-badge">{targets.sourceLabel}</div>
        <div>
          總攝取 <strong>{dayNutrition.kcal}</strong> / 目標{' '}
          <strong>{targets.targetKcal}</strong> kcal（
          {remainingKcal >= 0
            ? `剩餘 ${remainingKcal} kcal`
            : `超標 ${Math.abs(remainingKcal)} kcal`}
          ）
        </div>
        {dayNutrition.nonMacroKcal > 0 && (
          <div className="alcohol-note">
            （含酒精/標示差額 {dayNutrition.nonMacroKcal} kcal）
          </div>
        )}
        {renderProgress('蛋白質 P', dayNutrition.totalP, targets.targetP, 'g')}
        {renderProgress('脂肪 F', dayNutrition.totalF, targets.targetF, 'g')}
        {renderProgress('碳水 C', dayNutrition.totalC, targets.targetC, 'g')}
        {renderProgress('鈉 Na', dayNutrition.na, targets.targetNa, 'mg')}
      </section>

      {/* 3. Daily activity & training note */}
      <section className="card" aria-label="當日活動與備註">
        <div className="grid-2">
          <label className="field-label">
            當日活動
            <select
              aria-label="當日活動"
              value={previewLog.activityId}
              onChange={(e) => void handleActivityChange(e.target.value)}
            >
              {isHistoricalDeletedActivity && (
                <option value={previewLog.activityId} disabled>
                  {previewLog.activitySnapshot.icon}{' '}
                  {previewLog.activitySnapshot.name}（已刪除）
                </option>
              )}
              {activities.map((act) => (
                <option key={act.id} value={act.id}>
                  {act.icon} {act.name}（{act.cDelta >= 0 ? `+${act.cDelta}` : act.cDelta}
                  C / Na {act.naLimit}）
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            訓練備註
            <input
              type="text"
              maxLength={60}
              placeholder="例如：深蹲、胸背"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              onBlur={() => void handleNoteCommit()}
            />
          </label>
        </div>
      </section>

      {/* 4. Garmin Steps Card */}
      <section className="card" aria-label="Garmin 步數紀錄">
        <div className="card-title-row">
          <h2 className="card-title">Garmin 步數與超額碳水回補</h2>
          <span className="muted-text">
            門檻 {profileBasisForDate.dailyStepGoal} 步｜回補{' '}
            {Math.round(profileBasisForDate.stepEatBackRatio * 100)}%
          </span>
        </div>
        <div className="row-wrap">
          <div style={{ flex: '1 1 140px' }}>
            <input
              ref={stepInputRef}
              type="text"
              inputMode="numeric"
              aria-label="今日步數"
              placeholder="輸入步數"
              value={stepsInput}
              onChange={(e) => void handleStepsInputChange(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn-sm"
            onClick={() => void commitStepsValue(previewLog.steps + 500)}
          >
            +500
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={() => void commitStepsValue(previewLog.steps + 1000)}
          >
            +1000
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => void handlePasteSteps()}
          >
            貼上步數
          </button>
        </div>
        <div className="muted-text" style={{ marginTop: 8 }}>
          總步數消耗 {stepMetrics.stepKcalTotal} kcal｜超額{' '}
          {stepMetrics.excessSteps} 步回補 +{stepMetrics.stepEatBackKcal} kcal（+
          {stepMetrics.stepEatBackC}g 碳水）
        </div>
      </section>

      {/* 5. Five fixed meal slot cards */}
      {MEAL_SLOTS.map((slot) => {
        const items = previewLog.meals[slot.id];
        const slotTotals = sumMealsNutrition(items);
        return (
          <section key={slot.id} className="card" aria-label={slot.label}>
            <div className="card-title-row">
              <div>
                <h3 className="card-title">{slot.label}</h3>
                <span className="muted-text">
                  {slotTotals.kcal} kcal｜P {formatOneDecimal(slotTotals.slotP)}g /
                  F {formatOneDecimal(slotTotals.slotF)}g / C{' '}
                  {formatOneDecimal(slotTotals.slotC)}g / Na {slotTotals.na}mg
                </span>
              </div>
              <button
                type="button"
                className="btn-primary btn-sm"
                aria-label={`新增${slot.label}餐點`}
                onClick={() => openAddMealDrawer(slot.id)}
              >
                + 新增餐點
              </button>
            </div>

            {items.length > 0 && (
              <div className="meal-item-list">
                {items.map((item) => {
                  const nut = computeItemNutrition(item);
                  const eqText = formatEquivalentAmount(
                    item.multiplier,
                    item.unitSnapshot,
                  );
                  return (
                    <div key={item.entryId} className="meal-item-row">
                      <div className="meal-item-header">
                        <span>
                          <strong>{item.nameSnapshot}</strong>{' '}
                          <span>
                            {item.multiplier} ({eqText})
                          </span>
                        </span>
                        <div className="row-gap">
                          <button
                            type="button"
                            className="btn-sm"
                            onClick={() => openEditMealDrawer(slot.id, item)}
                          >
                            編輯
                          </button>
                          <button
                            type="button"
                            className="btn-danger btn-sm"
                            onClick={() =>
                              void handleDeleteMealItem(slot.id, item.entryId)
                            }
                          >
                            刪除
                          </button>
                        </div>
                      </div>
                      <div className="muted-text">
                        P {formatOneDecimal(nut.displayP)}g / F{' '}
                        {formatOneDecimal(nut.displayF)}g / C{' '}
                        {formatOneDecimal(nut.displayC)}g / Na {nut.displayNa}mg /{' '}
                        {nut.displayKcal} kcal
                        {nut.displayNonMacroKcal > 0
                          ? `（含酒精差額熱量 ${nut.displayNonMacroKcal} kcal）`
                          : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}

      {/* Bottom Batch Actions */}
      <section className="card" aria-label="餐單批次操作">
        <div className="grid-3">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void handleCopyPreviousDay()}
          >
            複製前一日餐單
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setTemplateModalOpen(true)}
          >
            餐單範本
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={handleClearTodayMeals}
          >
            清空當日餐單
          </button>
        </div>
      </section>

      {/* Meal Item Add / Edit Bottom Drawer */}
      {drawer && (
        <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="選取餐點與份量">
          <div className="drawer-sheet">
            <div className="card-title-row">
              <h3 className="card-title">
                {drawer.editingEntry ? '編輯餐點份量' : '新增餐點'}（
                {MEAL_SLOTS.find((s) => s.id === drawer.slotId)?.label}）
              </h3>
              <button
                type="button"
                className="btn-sm"
                onClick={() => setDrawer(null)}
              >
                關閉
              </button>
            </div>

            <div className="chip-row" style={{ marginBottom: 8 }}>
              <button
                type="button"
                className={`chip${drawerCategory === '全部' ? ' active' : ''}`}
                onClick={() => setDrawerCategory('全部')}
              >
                全部
              </button>
              {FOOD_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`chip${drawerCategory === cat ? ' active' : ''}`}
                  onClick={() => setDrawerCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            <input
              type="search"
              placeholder="搜尋食材名稱..."
              value={drawerQuery}
              onChange={(e) => setDrawerQuery(e.target.value)}
            />

            <div className="food-picker-list">
              {filteredDrawerFoods.map((food) => (
                <button
                  key={food.id}
                  type="button"
                  className={`food-picker-item${
                    selectedFoodId === food.id ? ' selected' : ''
                  }`}
                  onClick={() => handleSelectFoodInDrawer(food)}
                >
                  <span>
                    {food.name}{' '}
                    <span className="muted-text">
                      （{food.category}・{food.unit}）
                    </span>
                  </span>
                  <span className="muted-text">
                    {food.kcalOverride !== null
                      ? `${food.kcalOverride} kcal`
                      : `${Math.round(food.p * 4 + food.f * 9 + food.c * 4)} kcal`}
                  </span>
                </button>
              ))}
              {filteredDrawerFoods.length === 0 && (
                <div className="muted-text" style={{ padding: 12 }}>
                  找不到符合條件的食材
                </div>
              )}
            </div>

            {activeDrawerFood && (
              <div style={{ marginTop: 10 }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>
                  已選：{activeDrawerFood.name}（每 {activeDrawerFood.unit}）｜換算{' '}
                  {currentNormalizedMultiplier} (
                  {formatEquivalentAmount(
                    currentNormalizedMultiplier,
                    activeDrawerFood.unit,
                  )}
                  )
                </div>

                <div className="stepper-row">
                  <button
                    type="button"
                    aria-label={`減少倍率 ${drawerStepperInfo.step}`}
                    onClick={() => adjustDrawerMultiplier(-drawerStepperInfo.step)}
                  >
                    -{drawerStepperInfo.step}
                  </button>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="份量倍率"
                    value={multiplierText}
                    onChange={(e) => setMultiplierText(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={`增加倍率 ${drawerStepperInfo.step}`}
                    onClick={() => adjustDrawerMultiplier(drawerStepperInfo.step)}
                  >
                    +{drawerStepperInfo.step}
                  </button>
                </div>

                {(() => {
                  const previewNut = computeItemNutrition(
                    createLoggedMealItemFromFood(
                      activeDrawerFood,
                      currentNormalizedMultiplier,
                      'preview',
                    ),
                  );
                  return (
                    <div className="muted-text" style={{ margin: '8px 0 12px' }}>
                      預覽：P {formatOneDecimal(previewNut.displayP)}g / F{' '}
                      {formatOneDecimal(previewNut.displayF)}g / C{' '}
                      {formatOneDecimal(previewNut.displayC)}g / Na{' '}
                      {previewNut.displayNa}mg / {previewNut.displayKcal} kcal
                    </div>
                  );
                })()}

                <div className="grid-2">
                  <button type="button" onClick={() => setDrawer(null)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => void handleSaveDrawerItem()}
                  >
                    {drawer.editingEntry ? '儲存修改' : '加入餐單'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Single-day Manual Target Override Modal */}
      {overrideModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="單日手動目標覆寫設定">
          <div className="modal-dialog">
            <h3 className="card-title" style={{ marginBottom: 10 }}>
              單日手動目標鎖定（{selectedDate}）
            </h3>
            <div className="grid-2">
              <label className="field-label">
                目標蛋白質 P (g)
                <input
                  type="number"
                  aria-label="單日目標蛋白質"
                  value={overrideP}
                  onChange={(e) => setOverrideP(e.target.value)}
                />
              </label>
              <label className="field-label">
                目標脂肪 F (g)
                <input
                  type="number"
                  aria-label="單日目標脂肪"
                  value={overrideF}
                  onChange={(e) => setOverrideF(e.target.value)}
                />
              </label>
              <label className="field-label">
                目標碳水 C (g)
                <input
                  type="number"
                  aria-label="單日目標碳水"
                  value={overrideC}
                  onChange={(e) => setOverrideC(e.target.value)}
                />
              </label>
              <label className="field-label">
                單日鈉上限 Na (mg)
                <input
                  type="number"
                  aria-label="單日目標鈉上限"
                  value={overrideNa}
                  onChange={(e) => setOverrideNa(e.target.value)}
                />
              </label>
            </div>
            {overrideError && <div className="error-text">{overrideError}</div>}
            <div className="row-wrap" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
              {previewLog.singleDayOverride?.enabled && (
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => void handleUnlockOverride()}
                >
                  解除鎖定
                </button>
              )}
              <button type="button" onClick={() => setOverrideModalOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void handleSaveOverride()}
              >
                儲存單日目標
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Meal Templates Modal */}
      {templateModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="餐單範本管理">
          <div className="modal-dialog">
            <div className="card-title-row">
              <h3 className="card-title">餐單範本管理</h3>
              <button
                type="button"
                className="btn-sm"
                onClick={() => setTemplateModalOpen(false)}
              >
                關閉
              </button>
            </div>

            <div className="row-gap" style={{ marginBottom: 12 }}>
              <input
                type="text"
                placeholder="輸入新範本名稱（如：平日備餐）"
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary"
                style={{ whiteSpace: 'nowrap' }}
                disabled={!hasAnyMeals}
                onClick={() => void handleSaveCurrentAsTemplate()}
              >
                儲存範本
              </button>
            </div>

            {templates.length === 0 ? (
              <div className="muted-text">目前尚無已儲存的餐單範本。</div>
            ) : (
              <div className="meal-item-list">
                {templates.map((tpl) => (
                  <div key={tpl.id} className="meal-item-row">
                    <div className="meal-item-header">
                      <strong>{tpl.name}</strong>
                      <div className="row-gap">
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => void handleLoadTemplate(tpl)}
                        >
                          載入範本
                        </button>
                        <button
                          type="button"
                          className="btn-danger btn-sm"
                          onClick={() => void onDeleteTemplate(tpl.id)}
                        >
                          刪除
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Secondary Confirmation Modal */}
      {pendingConfirm && (
        <div className="modal-backdrop" role="alertdialog" aria-modal="true" aria-label={pendingConfirm.title}>
          <div className="modal-dialog">
            <h3 className="card-title" style={{ marginBottom: 8 }}>
              {pendingConfirm.title}
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: 14 }}>
              {pendingConfirm.description}
            </p>
            <div className="grid-2">
              <button type="button" onClick={() => setPendingConfirm(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  const action = pendingConfirm.onConfirm;
                  setPendingConfirm(null);
                  void action();
                }}
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
