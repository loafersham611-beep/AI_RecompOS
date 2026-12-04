import { useMemo, useRef, useState } from 'react';
import {
  ensureFreshModels,
  generateDietAnalysis,
} from '../../ai/geminiClient';
import { shiftLocalDate } from '../../domain/dateAndParsers';
import {
  buildConciseReport,
  buildGeminiCoachingPrompt,
} from '../../domain/reportBuilder';
import type {
  AiAnalysisResult,
  AiConfig,
  DailyLog,
  ProfileSettings,
} from '../../domain/types';

export interface ReportAndAiTabProps {
  selectedDate: string;
  localToday: string;
  profile: ProfileSettings;
  logsIn7DayWindow: Record<string, DailyLog | undefined>;
  aiConfig: AiConfig;
  lastAiAnalysis: AiAnalysisResult | null;
  isOnline: boolean;
  onSelectDate: (date: string) => void;
  onSaveAiConfig: (config: AiConfig) => Promise<void>;
  onSaveLastAiAnalysis: (result: AiAnalysisResult) => void;
  onShowToast: (message: string) => void;
}

export function ReportAndAiTab({
  selectedDate,
  localToday,
  profile,
  logsIn7DayWindow,
  aiConfig,
  lastAiAnalysis,
  isOnline,
  onSelectDate,
  onSaveAiConfig,
  onSaveLastAiAnalysis,
  onShowToast,
}: ReportAndAiTabProps) {
  const [rangeDays, setRangeDays] = useState<1 | 3 | 7>(1);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const previewRef = useRef<HTMLPreElement | null>(null);

  const yesterday = useMemo(() => shiftLocalDate(localToday, -1), [localToday]);

  const reportText = useMemo(
    () =>
      buildConciseReport({
        endDate: selectedDate,
        rangeDays,
        profile,
        logsByDate: logsIn7DayWindow,
      }),
    [selectedDate, rangeDays, profile, logsIn7DayWindow],
  );

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      onShowToast('已複製精簡報告，可貼入 Gemini App 對話');
    } catch {
      if (previewRef.current && typeof window.getSelection === 'function') {
        const selection = window.getSelection();
        if (selection) {
          selection.removeAllRanges();
          const range = document.createRange();
          range.selectNodeContents(previewRef.current);
          selection.addRange(range);
        }
      }
      onShowToast('自動複製受限，已選取報告文字請手動複製');
    }
  };

  const hasApiKey = aiConfig.geminiApiKey.trim().length > 0;
  const canGenerateAi = isOnline && hasApiKey && !isAnalyzing;

  const handleGenerateAiAnalysis = async () => {
    if (!canGenerateAi) {
      return;
    }
    setAiError(null);
    setIsAnalyzing(true);
    try {
      const { updatedConfig } = await ensureFreshModels(aiConfig);
      if (updatedConfig !== aiConfig) {
        await onSaveAiConfig(updatedConfig);
      }
      const prompt = buildGeminiCoachingPrompt(reportText);
      const outcome = await generateDietAnalysis(updatedConfig, prompt);

      const saved: AiAnalysisResult = {
        endDate: selectedDate,
        rangeDays,
        model: outcome.model,
        text: outcome.text,
        notice: outcome.notice,
        createdAt: new Date().toISOString(),
      };
      onSaveLastAiAnalysis(saved);
      onShowToast('已完成 AI 飲食分析');
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : '雲端 AI 分析失敗，請稍後再試。',
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <>
      <section className="card" aria-label="報告結束日與區間切換">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">飲食與步數精簡報告</h2>
            <span className="muted-text">報告結束日：{selectedDate}</span>
          </div>
          <div className="row-gap">
            <button
              type="button"
              className={`btn-sm${selectedDate === yesterday ? ' btn-secondary' : ''}`}
              onClick={() => onSelectDate(yesterday)}
            >
              昨日
            </button>
            <button
              type="button"
              className={`btn-sm${selectedDate === localToday ? ' btn-secondary' : ''}`}
              onClick={() => onSelectDate(localToday)}
            >
              今日
            </button>
          </div>
        </div>

        <div className="grid-3" style={{ marginTop: 8 }}>
          <button
            type="button"
            className={rangeDays === 1 ? 'btn-primary' : ''}
            onClick={() => setRangeDays(1)}
          >
            1 天
          </button>
          <button
            type="button"
            className={rangeDays === 3 ? 'btn-primary' : ''}
            onClick={() => setRangeDays(3)}
          >
            3 天
          </button>
          <button
            type="button"
            className={rangeDays === 7 ? 'btn-primary' : ''}
            onClick={() => setRangeDays(7)}
          >
            7 天趨勢
          </button>
        </div>
      </section>

      <section className="card" aria-label="精簡報告預覽">
        <pre ref={previewRef} className="report-preview">
          {reportText}
        </pre>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleCopyReport()}
          >
            方式 1：一鍵複製精簡報告
          </button>

          <button
            type="button"
            className="btn-secondary"
            disabled={!canGenerateAi}
            onClick={() => void handleGenerateAiAnalysis()}
          >
            {isAnalyzing
              ? '雲端 Gemini 分析產生中…'
              : '方式 2：App 內直接產生分析'}
          </button>

          {!isOnline && (
            <div className="muted-text">
              目前處於離線狀態，方式 2 已停用；您仍可使用「方式 1：一鍵複製精簡報告」。
            </div>
          )}
          {isOnline && !hasApiKey && (
            <div className="muted-text">
              尚未設定雲端 Gemini API Key（可免金鑰使用方式 1 貼入 Gemini App，或前往「計畫與設定」填入 API Key 啟用方式 2）。
            </div>
          )}
          {aiError && <div className="error-text">{aiError}</div>}
        </div>
      </section>

      {lastAiAnalysis && (
        <section className="card" aria-label="AI 教練分析結果">
          <div className="card-title-row">
            <h3 className="card-title">AI 營養教練建議</h3>
            <span className="muted-text">模型：{lastAiAnalysis.model}</span>
          </div>
          <div className="muted-text" style={{ marginBottom: 8 }}>
            對應區間：結束日 {lastAiAnalysis.endDate}（{lastAiAnalysis.rangeDays} 天）
          </div>
          {lastAiAnalysis.notice && (
            <div
              className="banner banner-warning"
              style={{ borderRadius: 8, marginBottom: 8 }}
            >
              {lastAiAnalysis.notice}
            </div>
          )}
          <div className="report-preview">{lastAiAnalysis.text}</div>
        </section>
      )}
    </>
  );
}
