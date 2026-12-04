import { useMemo, useState } from 'react';
import {
  ensureFreshModels,
  estimateFoodMacrosWithFlash,
} from '../../ai/geminiClient';
import { formatOneDecimal, roundTo } from '../../domain/calculations';
import {
  FOOD_CATEGORIES,
  FOOD_UNITS,
  type AiConfig,
  type FoodCategory,
  type FoodItem,
  type FoodUnit,
  type WeightBasis,
} from '../../domain/types';

export interface FoodDatabaseTabProps {
  foods: FoodItem[];
  aiConfig: AiConfig;
  isOnline: boolean;
  onSaveFood: (food: FoodItem) => Promise<void>;
  onDeleteFood: (foodId: string) => Promise<void>;
  onSaveAiConfig: (config: AiConfig) => Promise<void>;
  onShowToast: (message: string) => void;
}

const WEIGHT_BASIS_OPTIONS: readonly { value: WeightBasis; label: string }[] = [
  { value: 'raw', label: '生重' },
  { value: 'cooked', label: '熟重' },
  { value: 'dry', label: '乾重' },
  { value: 'packaged', label: '包裝標示' },
] as const;

function makeFoodId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `food_${crypto.randomUUID()}`;
  }
  return `food_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function FoodDatabaseTab({
  foods,
  aiConfig,
  isOnline,
  onSaveFood,
  onDeleteFood,
  onSaveAiConfig,
  onShowToast,
}: FoodDatabaseTabProps) {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<FoodCategory | '全部'>(
    '全部',
  );

  // Add / edit drawer state
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [editingFood, setEditingFood] = useState<FoodItem | null>(null);
  const [name, setName] = useState<string>('');
  const [category, setCategory] = useState<FoodCategory>('主食');
  const [unit, setUnit] = useState<FoodUnit>('100g');
  const [weightBasis, setWeightBasis] = useState<WeightBasis | null>(null);
  const [pText, setPText] = useState<string>('0');
  const [fText, setFText] = useState<string>('0');
  const [cText, setCText] = useState<string>('0');
  const [naText, setNaText] = useState<string>('0');
  const [kcalOverrideText, setKcalOverrideText] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isEstimating, setIsEstimating] = useState<boolean>(false);

  // Delete confirmation modal
  const [deletingFood, setDeletingFood] = useState<FoodItem | null>(null);

  const filteredFoods = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();
    return foods.filter((food) => {
      if (selectedCategory !== '全部' && food.category !== selectedCategory) {
        return false;
      }
      if (keyword && !food.name.toLowerCase().includes(keyword)) {
        return false;
      }
      return true;
    });
  }, [foods, searchQuery, selectedCategory]);

  const openAddDrawer = () => {
    setEditingFood(null);
    setName('');
    setCategory(selectedCategory === '全部' ? '超商與補給' : selectedCategory);
    setUnit('100g');
    setWeightBasis(null);
    setPText('0');
    setFText('0');
    setCText('0');
    setNaText('0');
    setKcalOverrideText('');
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (food: FoodItem) => {
    setEditingFood(food);
    setName(food.name);
    setCategory(food.category);
    setUnit(food.unit);
    setWeightBasis(food.weightBasis);
    setPText(String(food.p));
    setFText(String(food.f));
    setCText(String(food.c));
    setNaText(String(food.na));
    setKcalOverrideText(food.kcalOverride !== null ? String(food.kcalOverride) : '');
    setFormError(null);
    setDrawerOpen(true);
  };

  const canRunAiEstimate =
    isOnline &&
    aiConfig.geminiApiKey.trim().length > 0 &&
    name.trim().length > 0 &&
    weightBasis !== null &&
    !isEstimating;

  const handleAiEstimate = async () => {
    if (!weightBasis || !name.trim()) {
      return;
    }
    setFormError(null);
    setIsEstimating(true);
    try {
      const { updatedConfig } = await ensureFreshModels(aiConfig);
      if (updatedConfig !== aiConfig) {
        await onSaveAiConfig(updatedConfig);
      }
      const estimated = await estimateFoodMacrosWithFlash(updatedConfig, {
        foodName: name.trim(),
        weightBasis,
        unit,
      });
      setPText(String(estimated.p));
      setFText(String(estimated.f));
      setCText(String(estimated.c));
      setNaText(String(estimated.na));
      setKcalOverrideText(
        estimated.kcalOverride !== null ? String(estimated.kcalOverride) : '',
      );
      onShowToast('AI 已預填估算值，請確認微調後點擊儲存');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'AI 營養素估算失敗，請手動填寫。',
      );
    } finally {
      setIsEstimating(false);
    }
  };

  const handleSaveForm = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('請輸入食材名稱。');
      return;
    }
    const p = Number(pText);
    const f = Number(fText);
    const c = Number(cText);
    const na = Number(naText);
    if (
      !Number.isFinite(p) ||
      p < 0 ||
      !Number.isFinite(f) ||
      f < 0 ||
      !Number.isFinite(c) ||
      c < 0 ||
      !Number.isFinite(na) ||
      na < 0
    ) {
      setFormError('P / F / C / Na 皆必須為 0 以上的有效數值。');
      return;
    }

    let kcalOverride: number | null = null;
    if (kcalOverrideText.trim() !== '') {
      const parsedOverride = Number(kcalOverrideText);
      if (!Number.isFinite(parsedOverride) || parsedOverride <= 0) {
        setFormError('熱量覆寫（kcalOverride）留空代表自動計算，若填寫須大於 0。');
        return;
      }
      kcalOverride = roundTo(parsedOverride, 0);
    }

    const foodRecord: FoodItem = {
      id: editingFood ? editingFood.id : makeFoodId(),
      category,
      name: cleanName,
      unit,
      weightBasis,
      p: roundTo(p, 1),
      f: roundTo(f, 1),
      c: roundTo(c, 1),
      na: roundTo(na, 0),
      kcalOverride,
      isSeed: editingFood ? editingFood.isSeed : false,
      updatedAt: new Date().toISOString(),
    };

    await onSaveFood(foodRecord);
    setDrawerOpen(false);
    onShowToast(editingFood ? `已更新「${cleanName}」` : `已新增「${cleanName}」`);
  };

  return (
    <>
      <section className="card" aria-label="食材庫搜尋與篩選">
        <div className="card-title-row">
          <h2 className="card-title">食材庫（共 {foods.length} 項）</h2>
          <button type="button" className="btn-primary btn-sm" onClick={openAddDrawer}>
            + 新增食材
          </button>
        </div>

        <input
          type="search"
          aria-label="搜尋食材關鍵字"
          placeholder="搜尋食材名稱..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{ marginBottom: 8 }}
        />

        <div className="chip-row">
          <button
            type="button"
            className={`chip${selectedCategory === '全部' ? ' active' : ''}`}
            onClick={() => setSelectedCategory('全部')}
          >
            全部
          </button>
          {FOOD_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`chip${selectedCategory === cat ? ' active' : ''}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      <section className="card" aria-label="食材清單">
        <div className="muted-text" style={{ marginBottom: 6 }}>
          顯示 {filteredFoods.length} 筆結果（編輯或刪除不影響過去已記帳歷史快照）
        </div>
        <div className="meal-item-list">
          {filteredFoods.map((food) => {
            const computedKcal = roundTo(food.p * 4 + food.f * 9 + food.c * 4, 0);
            const displayKcal = food.kcalOverride ?? computedKcal;
            return (
              <div key={food.id} className="meal-item-row">
                <div className="meal-item-header">
                  <div>
                    <strong>{food.name}</strong>{' '}
                    <span className="muted-text">
                      [{food.category}｜每 {food.unit}]
                    </span>
                  </div>
                  <div className="row-gap">
                    <button
                      type="button"
                      className="btn-sm"
                      onClick={() => openEditDrawer(food)}
                    >
                      編輯
                    </button>
                    <button
                      type="button"
                      className="btn-danger btn-sm"
                      onClick={() => setDeletingFood(food)}
                    >
                      刪除
                    </button>
                  </div>
                </div>
                <div className="muted-text">
                  P {formatOneDecimal(food.p)}g / F {formatOneDecimal(food.f)}g / C{' '}
                  {formatOneDecimal(food.c)}g / Na {roundTo(food.na, 0)}mg /{' '}
                  {displayKcal} kcal
                  {food.kcalOverride !== null
                    ? `（kcalOverride 覆寫 ${food.kcalOverride} kcal）`
                    : ''}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Add / Edit Food Drawer */}
      {drawerOpen && (
        <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="新增或編輯食材">
          <div className="drawer-sheet">
            <div className="card-title-row">
              <h3 className="card-title">
                {editingFood ? `編輯食材：${editingFood.name}` : '新增自訂食材'}
              </h3>
              <button
                type="button"
                className="btn-sm"
                onClick={() => setDrawerOpen(false)}
              >
                關閉
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="field-label">
                食材名稱
                <input
                  type="text"
                  aria-label="食材名稱"
                  placeholder="例如：舒肥雞胸（椒麻）"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>

              <div className="grid-2">
                <label className="field-label">
                  分類
                  <select
                    aria-label="食材分類"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as FoodCategory)}
                  >
                    {FOOD_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field-label">
                  計量單位
                  <select
                    aria-label="計量單位"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value as FoodUnit)}
                  >
                    {FOOD_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <div className="field-label" style={{ marginBottom: 4 }}>
                  重量/標示狀態（使用 AI 估算前必選）
                </div>
                <div className="chip-row">
                  {WEIGHT_BASIS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`chip${weightBasis === opt.value ? ' active' : ''}`}
                      onClick={() => setWeightBasis(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="card" style={{ backgroundColor: '#f8faf8' }}>
                <div className="card-title-row" style={{ marginBottom: 4 }}>
                  <strong style={{ fontSize: 14 }}>Flash 模型 AI 營養估算</strong>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={!canRunAiEstimate}
                    onClick={() => void handleAiEstimate()}
                  >
                    {isEstimating ? '估算中…' : 'AI 自動估算'}
                  </button>
                </div>
                <div className="muted-text">
                  {!isOnline
                    ? '目前離線，請手動輸入數值。'
                    : !aiConfig.geminiApiKey.trim()
                      ? '尚未設定 Gemini API Key（可於「計畫與設定」填寫）。'
                      : weightBasis === null
                        ? '請先輸入食材名稱並點選上方「生重 / 熟重 / 乾重 / 包裝標示」其中一項。'
                        : '固定使用 Flash 模型估算並填入下方欄位，不消耗 Pro 配額。'}
                </div>
              </div>

              <div className="grid-2">
                <label className="field-label">
                  蛋白質 P (g)
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="蛋白質克數"
                    value={pText}
                    onChange={(e) => setPText(e.target.value)}
                  />
                </label>
                <label className="field-label">
                  脂肪 F (g)
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="脂肪克數"
                    value={fText}
                    onChange={(e) => setFText(e.target.value)}
                  />
                </label>
                <label className="field-label">
                  碳水化合物 C (g)
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="碳水克數"
                    value={cText}
                    onChange={(e) => setCText(e.target.value)}
                  />
                </label>
                <label className="field-label">
                  鈉 Na (mg)
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label="鈉毫克數"
                    value={naText}
                    onChange={(e) => setNaText(e.target.value)}
                  />
                </label>
              </div>

              <label className="field-label">
                酒類/標示熱量覆寫 kcalOverride（一般食材留空即可）
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="熱量覆寫大卡"
                  placeholder="留空則依 P×4 + F×9 + C×4 自動計算"
                  value={kcalOverrideText}
                  onChange={(e) => setKcalOverrideText(e.target.value)}
                />
              </label>

              {formError && <div className="error-text">{formError}</div>}

              <div className="grid-2" style={{ marginTop: 4 }}>
                <button type="button" onClick={() => setDrawerOpen(false)}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void handleSaveForm()}
                >
                  儲存食材
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingFood && (
        <div className="modal-backdrop" role="alertdialog" aria-modal="true" aria-label="確認刪除食材">
          <div className="modal-dialog">
            <h3 className="card-title" style={{ marginBottom: 8 }}>
              確認刪除「{deletingFood.name}」？
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: 14 }}>
              刪除後將從食材選單移除，但過去已記帳日期與餐單範本內的快照不受影響。
            </p>
            <div className="grid-2">
              <button type="button" onClick={() => setDeletingFood(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  const target = deletingFood;
                  setDeletingFood(null);
                  void onDeleteFood(target.id).then(() =>
                    onShowToast(`已刪除「${target.name}」`),
                  );
                }}
              >
                確認刪除
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
