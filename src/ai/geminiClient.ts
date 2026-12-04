import { roundTo } from '../domain/calculations';
import type {
  AiConfig,
  AiPriorityMode,
  DiscoveredModel,
  FoodUnit,
  ModelTier,
  WeightBasis,
} from '../domain/types';
import { appendDiagnosticLog } from '../storage/diagnostics';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MODEL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PRO_TIMEOUT_MS = 25_000;
const DEFAULT_TIMEOUT_MS = 15_000;

const EXCLUDED_MODEL_KEYWORDS =
  /tts|image|vision|audio|live|thinking|embedding/i;
const GEMINI_MODEL_PATTERN = /^gemini-(\d+(?:\.\d+)?)-(pro|flash)(?:-(.+))?$/i;

const WEIGHT_BASIS_LABELS: Record<WeightBasis, string> = {
  raw: '生重',
  cooked: '熟重',
  dry: '乾重',
  packaged: '包裝標示',
};

class GeminiAuthError extends Error {
  constructor(status: number) {
    super(
      `Gemini API 金鑰無效或權限不足（HTTP ${status}），請至「計畫與設定」確認並重新輸入有效的 Google AI Studio API Key。`,
    );
    this.name = 'GeminiAuthError';
  }
}

interface FallbackTrigger {
  failedTier: ModelTier;
  statusOrReason: number | 'timeout' | 'network' | 'empty';
}

interface RawGeminiModelEntry {
  name?: unknown;
  displayName?: unknown;
  supportedGenerationMethods?: unknown;
}

interface RawGeminiPart {
  text?: unknown;
  thought?: unknown;
}

function normalizeModelResourceName(name: string): string {
  const stripped = name.trim().replace(/^(?:models\/)+/i, '');
  return `models/${stripped}`;
}

function stripModelsPrefix(name: string): string {
  return name.trim().replace(/^(?:models\/)+/i, '');
}

function parseCandidateModel(entry: RawGeminiModelEntry): DiscoveredModel | null {
  if (typeof entry.name !== 'string' || !Array.isArray(entry.supportedGenerationMethods)) {
    return null;
  }
  if (!entry.supportedGenerationMethods.includes('generateContent')) {
    return null;
  }

  const normalizedName = normalizeModelResourceName(entry.name);
  const shortId = stripModelsPrefix(normalizedName);

  if (EXCLUDED_MODEL_KEYWORDS.test(shortId)) {
    return null;
  }

  const match = GEMINI_MODEL_PATTERN.exec(shortId);
  if (!match) {
    return null;
  }

  const version = Number(match[1]);
  if (!Number.isFinite(version)) {
    return null;
  }

  const family = (match[2] ?? '').toLowerCase();
  const suffix = (match[3] ?? '').toLowerCase();

  let tier: ModelTier;
  if (family === 'pro') {
    tier = 'pro';
  } else if (suffix === 'lite' || suffix.startsWith('lite-') || suffix.includes('-lite')) {
    tier = 'flash-lite';
  } else {
    tier = 'flash';
  }

  const isStable = !/preview|exp|experimental/i.test(shortId);
  const displayName =
    typeof entry.displayName === 'string' && entry.displayName.trim().length > 0
      ? entry.displayName.trim()
      : shortId;

  return {
    name: normalizedName,
    displayName,
    tier,
    version,
    isStable,
  };
}

export async function discoverAvailableModels(
  apiKey: string,
): Promise<DiscoveredModel[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('請先輸入 Gemini API Key。');
  }

  const url = `${GEMINI_API_BASE}/models?pageSize=100`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        'x-goog-api-key': cleanKey,
      },
      signal: controller.signal,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    appendDiagnosticLog('gemini.discover', `模型清單查詢失敗：${msg}`);
    throw new Error('無法連線至雲端 Gemini API，請檢查網路狀態後重試。');
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 401 || response.status === 403) {
    appendDiagnosticLog('gemini.discover', `模型探索金鑰驗證失敗 HTTP ${response.status}`);
    throw new GeminiAuthError(response.status);
  }

  if (!response.ok) {
    appendDiagnosticLog('gemini.discover', `模型清單回傳非預期狀態 HTTP ${response.status}`);
    throw new Error(`查詢可用 Gemini 模型失敗（HTTP ${response.status}）。`);
  }

  const body = (await response.json()) as { models?: unknown };
  const rawList = Array.isArray(body.models) ? body.models : [];

  const discovered: DiscoveredModel[] = [];
  const seenNames = new Set<string>();
  for (const item of rawList) {
    if (typeof item === 'object' && item !== null) {
      const parsed = parseCandidateModel(item as RawGeminiModelEntry);
      if (parsed && !seenNames.has(parsed.name)) {
        seenNames.add(parsed.name);
        discovered.push(parsed);
      }
    }
  }

  if (discovered.length === 0) {
    appendDiagnosticLog('gemini.discover', '未找到任何支援文字生成的 Pro / Flash 模型');
    throw new Error('此金鑰目前未查詢到可用的 Gemini Pro 或 Flash 文字模型。');
  }

  return discovered;
}

export function rankModels(
  models: readonly DiscoveredModel[],
  priorityMode: AiPriorityMode,
): DiscoveredModel[] {
  const tierRank: Record<ModelTier, number> =
    priorityMode === 'pro_first'
      ? { pro: 0, flash: 1, 'flash-lite': 2 }
      : { flash: 0, pro: 1, 'flash-lite': 2 };

  return [...models].sort((a, b) => {
    const tierDiff = tierRank[a.tier] - tierRank[b.tier];
    if (tierDiff !== 0) {
      return tierDiff;
    }
    if (b.version !== a.version) {
      return b.version - a.version;
    }
    const stableDiff = (b.isStable ? 1 : 0) - (a.isStable ? 1 : 0);
    if (stableDiff !== 0) {
      return stableDiff;
    }
    return a.name.localeCompare(b.name);
  });
}

export async function ensureFreshModels(
  config: AiConfig,
  nowIso: string = new Date().toISOString(),
): Promise<{ models: DiscoveredModel[]; updatedConfig: AiConfig }> {
  const nowMs = Date.parse(nowIso);
  const cachedMs = config.modelsCachedAt ? Date.parse(config.modelsCachedAt) : Number.NaN;
  const isCacheFresh =
    config.cachedModels.length > 0 &&
    Number.isFinite(nowMs) &&
    Number.isFinite(cachedMs) &&
    nowMs - cachedMs >= 0 &&
    nowMs - cachedMs < MODEL_CACHE_TTL_MS;

  if (isCacheFresh) {
    return {
      models: rankModels(config.cachedModels, config.priorityMode),
      updatedConfig: config,
    };
  }

  const discovered = await discoverAvailableModels(config.geminiApiKey);
  const updatedConfig: AiConfig = {
    ...config,
    geminiApiKey: config.geminiApiKey.trim(),
    cachedModels: discovered,
    modelsCachedAt: nowIso,
  };

  return {
    models: rankModels(discovered, config.priorityMode),
    updatedConfig,
  };
}

function extractNonThoughtText(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) {
    return '';
  }
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return '';
  }
  const first = candidates[0] as { content?: { parts?: unknown } } | undefined;
  const parts = first?.content?.parts;
  if (!Array.isArray(parts)) {
    return '';
  }

  const chunks: string[] = [];
  for (const rawPart of parts) {
    if (typeof rawPart !== 'object' || rawPart === null) {
      continue;
    }
    const part = rawPart as RawGeminiPart;
    if (part.thought === true) {
      continue;
    }
    if (typeof part.text === 'string') {
      chunks.push(part.text);
    }
  }

  return chunks.join('').trim();
}

function buildFallbackNotice(
  trigger: FallbackTrigger,
  usedModel: DiscoveredModel,
): string {
  if (
    trigger.failedTier === 'pro' &&
    trigger.statusOrReason === 429 &&
    (usedModel.tier === 'flash' || usedModel.tier === 'flash-lite')
  ) {
    return 'Pro 模型免費額度已滿，已自動改用 Flash 模型完成分析';
  }

  const usedLabel =
    usedModel.tier === 'pro'
      ? 'Pro'
      : usedModel.tier === 'flash'
        ? 'Flash'
        : 'Flash-Lite';
  if (trigger.statusOrReason === 429) {
    return `優先模型免費額度已滿，已自動改用 ${usedLabel} 模型（${stripModelsPrefix(
      usedModel.name,
    )}）完成分析`;
  }
  if (trigger.statusOrReason === 'timeout') {
    return `優先模型回應逾時，已自動降級改用 ${usedLabel} 模型（${stripModelsPrefix(
      usedModel.name,
    )}）完成分析`;
  }
  const codeText =
    typeof trigger.statusOrReason === 'number'
      ? `HTTP ${trigger.statusOrReason}`
      : '連線異常';
  return `優先模型暫時無法使用（${codeText}），已自動降級改用 ${usedLabel} 模型（${stripModelsPrefix(
    usedModel.name,
  )}）完成分析`;
}

async function postGenerateContent(
  apiKey: string,
  model: DiscoveredModel,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<
  | { ok: true; text: string }
  | { ok: false; retryable: true; reason: number | 'timeout' | 'network' | 'empty' }
> {
  const resourceName = normalizeModelResourceName(model.name);
  const url = `${GEMINI_API_BASE}/${resourceName}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const reason = isAbort ? 'timeout' : 'network';
    appendDiagnosticLog(
      'gemini.generate',
      `${resourceName} 呼叫失敗 (${reason})：${err instanceof Error ? err.message : 'unknown'}`,
    );
    return { ok: false, retryable: true, reason };
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 401 || response.status === 403) {
    appendDiagnosticLog(
      'gemini.generate',
      `${resourceName} 金鑰驗證失敗 HTTP ${response.status}`,
    );
    throw new GeminiAuthError(response.status);
  }

  if (
    response.status === 404 ||
    response.status === 429 ||
    response.status === 500 ||
    response.status === 503
  ) {
    appendDiagnosticLog(
      'gemini.generate',
      `${resourceName} 回傳可降級狀態 HTTP ${response.status}`,
    );
    return { ok: false, retryable: true, reason: response.status };
  }

  if (!response.ok) {
    appendDiagnosticLog(
      'gemini.generate',
      `${resourceName} 回傳錯誤 HTTP ${response.status}`,
    );
    throw new Error(`雲端 Gemini 分析請求失敗（HTTP ${response.status}）。`);
  }

  const json = (await response.json()) as unknown;
  const text = extractNonThoughtText(json);
  if (!text) {
    appendDiagnosticLog('gemini.generate', `${resourceName} 回傳空白內容`);
    return { ok: false, retryable: true, reason: 'empty' };
  }

  return { ok: true, text };
}

export async function generateDietAnalysis(
  config: AiConfig,
  prompt: string,
): Promise<{ text: string; model: string; notice: string | null }> {
  const cleanKey = config.geminiApiKey.trim();
  if (!cleanKey) {
    throw new Error('請先至「計畫與設定」設定 Gemini API Key。');
  }

  const available =
    config.cachedModels.length > 0
      ? config.cachedModels
      : await discoverAvailableModels(cleanKey);

  const candidates = rankModels(available, config.priorityMode).slice(0, 3);
  if (candidates.length === 0) {
    throw new Error('目前沒有可用的 Gemini 文字模型可供呼叫。');
  }

  let firstFailure: FallbackTrigger | null = null;

  for (const candidate of candidates) {
    const timeoutMs =
      candidate.tier === 'pro' ? PRO_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
    const outcome = await postGenerateContent(
      cleanKey,
      candidate,
      {
        contents: [
          {
            role: 'user',
            parts: [{ text: prompt }],
          },
        ],
      },
      timeoutMs,
    );

    if (outcome.ok) {
      const notice = firstFailure
        ? buildFallbackNotice(firstFailure, candidate)
        : null;
      return {
        text: outcome.text,
        model: stripModelsPrefix(candidate.name),
        notice,
      };
    }

    if (!firstFailure) {
      firstFailure = {
        failedTier: candidate.tier,
        statusOrReason: outcome.reason,
      };
    }
  }

  throw new Error('雲端 Gemini 可用模型目前皆忙線或額度已滿，請稍後再試或改用「一鍵複製精簡報告」。');
}

function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced && fenced[1] ? fenced[1].trim() : trimmed;
}

export async function estimateFoodMacrosWithFlash(
  config: AiConfig,
  input: { foodName: string; weightBasis: WeightBasis; unit: FoodUnit },
): Promise<{
  p: number;
  f: number;
  c: number;
  na: number;
  kcalOverride: number | null;
}> {
  const cleanKey = config.geminiApiKey.trim();
  if (!cleanKey) {
    throw new Error('請先至「計畫與設定」設定 Gemini API Key。');
  }
  const cleanName = input.foodName.trim();
  if (!cleanName) {
    throw new Error('請先輸入食材名稱。');
  }

  const available =
    config.cachedModels.length > 0
      ? config.cachedModels
      : await discoverAvailableModels(cleanKey);

  const ranked = rankModels(available, 'flash_first');
  const flashCandidates = ranked.filter(
    (m) => m.tier === 'flash' || m.tier === 'flash-lite',
  );
  const targetModel = flashCandidates[0] ?? ranked[0];
  if (!targetModel) {
    throw new Error('找不到可用的 Flash 模型進行食材營養估算。');
  }

  const basisLabel = WEIGHT_BASIS_LABELS[input.weightBasis];
  const unitPrompt =
    input.unit === '100g'
      ? '每 100 公克 (100g)'
      : input.unit === '100ml'
        ? '每 100 毫升 (100ml)'
        : '每 1 顆/份';

  const estimationPrompt = [
    `請估算下列食材於「${basisLabel}」狀態下，以「${unitPrompt}」為基準的營養素數值：`,
    `食材名稱：${cleanName}`,
    '請只輸出單一 JSON 物件，欄位如下：',
    '{"p": 蛋白質克數, "f": 脂肪克數, "c": 碳水化合物克數, "na": 鈉毫克數, "kcalOverride": null 或正整數熱量}',
    '規則：一般食材 kcalOverride 請填 null；僅在含酒精飲品或包裝熱量明顯高於 P*4+F*9+C*4 時填入實際大卡數。',
  ].join('\n');

  const outcome = await postGenerateContent(
    cleanKey,
    targetModel,
    {
      contents: [
        {
          role: 'user',
          parts: [{ text: estimationPrompt }],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
        maxOutputTokens: 1024,
      },
    },
    DEFAULT_TIMEOUT_MS,
  );

  if (!outcome.ok) {
    throw new Error('AI 食材營養估算失敗，請稍後重試或手動輸入數值。');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripMarkdownCodeFence(outcome.text));
  } catch {
    appendDiagnosticLog('gemini.estimate', 'AI 食材估算回傳非合法 JSON');
    throw new Error('AI 回傳的營養素格式無法解析，請重試或手動輸入。');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('AI 回傳的營養素資料結構不正確。');
  }

  const record = parsed as Record<string, unknown>;
  const p = record.p;
  const f = record.f;
  const c = record.c;
  const na = record.na;

  if (
    typeof p !== 'number' ||
    !Number.isFinite(p) ||
    p < 0 ||
    typeof f !== 'number' ||
    !Number.isFinite(f) ||
    f < 0 ||
    typeof c !== 'number' ||
    !Number.isFinite(c) ||
    c < 0 ||
    typeof na !== 'number' ||
    !Number.isFinite(na) ||
    na < 0
  ) {
    appendDiagnosticLog('gemini.estimate', 'AI 食材估算欄位包含負數或非數值');
    throw new Error('AI 回傳的營養素數值無效，請手動輸入。');
  }

  const rawOverride = record.kcalOverride;
  const kcalOverride =
    typeof rawOverride === 'number' && Number.isFinite(rawOverride) && rawOverride > 0
      ? roundTo(rawOverride, 0)
      : null;

  return {
    p: roundTo(p, 1),
    f: roundTo(f, 1),
    c: roundTo(c, 1),
    na: roundTo(na, 0),
    kcalOverride,
  };
}
