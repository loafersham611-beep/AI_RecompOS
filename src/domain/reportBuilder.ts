import {
  computeItemNutrition,
  computeLbmAndBmr,
  flattenLogMeals,
  formatEquivalentAmount,
  formatOneDecimal,
  roundTo,
  sumMealsNutrition,
} from './calculations';
import { getTrailingDateRange } from './dateAndParsers';
import { GOAL_LABELS } from './seedData';
import { MEAL_SLOTS, type DailyLog, type ProfileSettings } from './types';

export interface BuildConciseReportParams {
  endDate: string;
  rangeDays: 1 | 3 | 7;
  profile: ProfileSettings;
  logsByDate: ReadonlyMap<string, DailyLog> | Record<string, DailyLog | undefined>;
}

function lookupLog(
  logsByDate: BuildConciseReportParams['logsByDate'],
  date: string,
): DailyLog | undefined {
  if (logsByDate instanceof Map) {
    return logsByDate.get(date);
  }
  return (logsByDate as Record<string, DailyLog | undefined>)[date];
}

function formatAchievementRate(intakeSum: number, targetSum: number): string {
  if (targetSum <= 0) {
    return '—';
  }
  return `${roundTo((intakeSum / targetSum) * 100, 0)}%`;
}

export function buildConciseReport({
  endDate,
  rangeDays,
  profile,
  logsByDate,
}: BuildConciseReportParams): string {
  const dates = getTrailingDateRange(endDate, rangeDays);
  const startDate = dates[0] ?? endDate;
  const { lbm, bmr } = computeLbmAndBmr(profile);

  const rangeHeader =
    rangeDays === 1
      ? `${endDate}（1 天）`
      : `${startDate} ～ ${endDate}（${rangeDays} 天）`;
  const directionText = `${GOAL_LABELS[profile.goalDirection]}${
    profile.useManualMacroOverride ? '（手動基準）' : ''
  }`;
  const smmText = profile.smmKg !== null ? `${formatOneDecimal(profile.smmKg)}kg` : '未填';

  const headerLines = [
    `【每日餐單記錄 3.0｜${rangeHeader}】`,
    `目前方向：${directionText}`,
    `身體指標：體重 ${formatOneDecimal(profile.weightKg)}kg｜體脂 ${formatOneDecimal(
      profile.pbfPercent,
    )}%｜SMM ${smmText}｜LBM ${formatOneDecimal(lbm)}kg｜BMR ${bmr} kcal`,
  ];

  const mealLoggedDays: { date: string; log: DailyLog }[] = [];
  for (const date of dates) {
    const log = lookupLog(logsByDate, date);
    if (log && flattenLogMeals(log.meals).length > 0) {
      mealLoggedDays.push({ date, log });
    }
  }

  const mCount = mealLoggedDays.length;
  if (mCount === 0) {
    return [...headerLines, '', '區間內尚無餐點紀錄'].join('\n');
  }

  let sumRawKcal = 0;
  let sumRawP = 0;
  let sumRawF = 0;
  let sumRawC = 0;
  let sumRawNa = 0;
  let sumRawNonMacroKcal = 0;
  let sumTargetKcal = 0;
  let sumTargetP = 0;
  let sumTargetF = 0;
  let sumTargetC = 0;
  let sumTargetNa = 0;
  let sumSteps = 0;

  for (const { log } of mealLoggedDays) {
    const totals = sumMealsNutrition(flattenLogMeals(log.meals));
    sumRawKcal += totals.rawKcal;
    sumRawP += totals.rawP;
    sumRawF += totals.rawF;
    sumRawC += totals.rawC;
    sumRawNa += totals.rawNa;
    sumRawNonMacroKcal += totals.rawNonMacroKcal;

    sumTargetKcal += log.targetSnapshot.targetKcal;
    sumTargetP += log.targetSnapshot.targetP;
    sumTargetF += log.targetSnapshot.targetF;
    sumTargetC += log.targetSnapshot.targetC;
    sumTargetNa += log.targetSnapshot.targetNa;
    sumSteps += log.steps;
  }

  const rateLine = [
    `達成率：熱量 ${formatAchievementRate(sumRawKcal, sumTargetKcal)}`,
    `P ${formatAchievementRate(sumRawP, sumTargetP)}`,
    `F ${formatAchievementRate(sumRawF, sumTargetF)}`,
    `C ${formatAchievementRate(sumRawC, sumTargetC)}`,
    `Na ${formatAchievementRate(sumRawNa, sumTargetNa)}`,
  ].join('｜');

  const lines: string[] = [...headerLines, ''];

  if (rangeDays > 1) {
    const avgKcal = roundTo(sumRawKcal / mCount, 0);
    const avgP = roundTo(sumRawP / mCount, 0);
    const avgF = roundTo(sumRawF / mCount, 0);
    const avgC = roundTo(sumRawC / mCount, 0);
    const avgNa = roundTo(sumRawNa / mCount, 0);
    const avgSteps = roundTo(sumSteps / mCount, 0);
    const totalAlcoholDiff = roundTo(sumRawNonMacroKcal, 0);

    lines.push(`已記錄餐點天數：已記錄 ${mCount} / ${rangeDays} 天`);
    lines.push(
      `平均攝取：${avgKcal} kcal｜P ${avgP}g｜F ${avgF}g｜C ${avgC}g｜Na ${avgNa}mg｜平均步數 ${avgSteps} 步${
        totalAlcoholDiff > 0 ? `（累計含酒精/標示差額 ${totalAlcoholDiff} kcal）` : ''
      }`,
    );
    lines.push(rateLine);
    lines.push('');
  } else {
    lines.push(rateLine);
    lines.push('');
  }

  lines.push('【每日明細】');

  for (const date of dates) {
    const log = lookupLog(logsByDate, date);
    const items = log ? flattenLogMeals(log.meals) : [];
    if (!log || items.length === 0) {
      const stepNote = log && log.steps > 0 ? `（步數 ${log.steps} 步）` : '';
      lines.push(`- ${date}：未記錄餐點（不計入平均）${stepNote}`);
      continue;
    }

    const daySum = sumMealsNutrition(items);
    const t = log.targetSnapshot;
    const eatBackText = t.stepEatBackC > 0 ? `（超額回補 +${t.stepEatBackC}C）` : '';
    const diffText =
      daySum.nonMacroKcal > 0
        ? `（含酒精/標示差額 ${daySum.nonMacroKcal} kcal）`
        : '';
    const noteText = log.trainingNote.trim() ? `｜備註：${log.trainingNote.trim()}` : '';

    lines.push(
      `- ${date} [${log.activitySnapshot.icon}${log.activitySnapshot.name}] 步數 ${log.steps} 步${eatBackText}${noteText}`,
    );
    lines.push(
      `  攝取/目標：${daySum.kcal}/${t.targetKcal} kcal｜P ${daySum.totalP}/${t.targetP}g｜F ${daySum.totalF}/${t.targetF}g｜C ${daySum.totalC}/${t.targetC}g｜Na ${daySum.na}/${t.targetNa}mg${diffText}`,
    );

    if (rangeDays === 1) {
      for (const slot of MEAL_SLOTS) {
        const slotItems = log.meals[slot.id];
        if (slotItems.length === 0) {
          lines.push(`  ・${slot.label}：無`);
          continue;
        }
        const slotSum = sumMealsNutrition(slotItems);
        lines.push(
          `  ・${slot.label}（${slotSum.kcal} kcal｜P ${formatOneDecimal(
            slotSum.slotP,
          )}g / F ${formatOneDecimal(slotSum.slotF)}g / C ${formatOneDecimal(
            slotSum.slotC,
          )}g / Na ${slotSum.na}mg）：`,
        );
        for (const entry of slotItems) {
          const itemNut = computeItemNutrition(entry);
          const eq = formatEquivalentAmount(entry.multiplier, entry.unitSnapshot);
          lines.push(
            `    - ${entry.nameSnapshot} ×${entry.multiplier} (${eq})：${itemNut.displayKcal} kcal, P ${formatOneDecimal(
              itemNut.displayP,
            )}g, F ${formatOneDecimal(itemNut.displayF)}g, C ${formatOneDecimal(
              itemNut.displayC,
            )}g, Na ${itemNut.displayNa}mg`,
          );
        }
      }
    } else {
      const slotSummaries: string[] = [];
      for (const slot of MEAL_SLOTS) {
        const slotItems = log.meals[slot.id];
        if (slotItems.length === 0) {
          continue;
        }
        const slotSum = sumMealsNutrition(slotItems);
        const topNames = slotItems
          .slice(0, 3)
          .map((it) => it.nameSnapshot)
          .join('、');
        const moreSuffix = slotItems.length > 3 ? `等${slotItems.length}項` : '';
        const shortLabel = slot.label.split(' ')[0] ?? slot.label;
        slotSummaries.push(`${shortLabel} ${slotSum.kcal}kcal(${topNames}${moreSuffix})`);
      }
      if (slotSummaries.length > 0) {
        lines.push(`  餐次摘要：${slotSummaries.join('；')}`);
      }
    }
  }

  return lines.join('\n');
}

export function buildGeminiCoachingPrompt(reportText: string): string {
  return [
    '你是一位專精體態重組（增肌減脂）、重訓與耐力運動營養的運動營養教練。',
    '請根據以下使用者的「每日餐單記錄 3.0」飲食、課表與步數報告，以繁體中文提供精簡、具體、可執行的調整建議（請輸出純文字，不要使用 HTML 標籤）：',
    '1. 檢視熱量與三大營養素（P / F / C）達成率是否符合目前體態目標方向。',
    '2. 檢視鈉（Na）攝取量是否超出當日活動上限，並指出主要高鈉來源與替換方式。',
    '3. 檢視訓練日（重訓 / 有氧 / 踢球 / 休息）與超額步數碳水回補的配置是否合理，若有飲酒請評估酒精熱量影響。',
    '4. 給出下一餐或接下來 3 天的 2～3 點具體微調行動。',
    '',
    '--- 報告內容開始 ---',
    reportText,
    '--- 報告內容結束 ---',
  ].join('\n');
}
