import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Response } from 'express';
import type {
  AiAuditResult,
  ChatMessage,
  CraftItemResult,
  GeminiTestResult,
  ParsedBuild,
} from '../src/types/pob.ts';
import {
  getActiveGeminiApiKey,
  getRuntimeSettings,
  isElectronRuntime,
} from './desktopConfig.ts';
import {
  getActiveEconomyLeague,
  getLivePricesContextForCrafting,
} from './economyService.ts';
import {
  getRePoECraftingContextForSlot,
  getRePoEGemContextForBuild,
} from './gameDataService.ts';
import { buildContextForAI, buildCraftContextForAI } from './pobParser.ts';
import {
  formatPastedReferenceForPrompt,
  parsePastedReferenceItem,
} from '../src/utils/pastedItemParser.ts';

const DEFAULT_PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function getThinkingConfigForModel(
  modelName: string,
  level: ThinkingLevel
): { thinkingConfig?: { thinkingLevel: ThinkingLevel } } {
  const normalized = modelName.trim().toLowerCase();
  // thinkingLevel is supported on Gemini 3 and Gemini 4 series models
  if (normalized.startsWith('gemini-4') || normalized.startsWith('gemini-3')) {
    return { thinkingConfig: { thinkingLevel: level } };
  }
  return {};
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function createGenAIClient(apiKeyOverride?: string): GoogleGenAI {
  const apiKey = apiKeyOverride?.replace(/[\uFEFF\s]+/g, '') || getActiveGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      isElectronRuntime()
        ? 'API-ключ Gemini не задан. Введите его в окне «Настройки ИИ» или переключитесь на локальную Ollama.'
        : 'API-ключ Gemini не настроен на сервере.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getGenAIClient(): GoogleGenAI {
  return createGenAIClient();
}

export function extractGoogleErrorDetail(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end > start) {
      const parsed = JSON.parse(raw.slice(start, end + 1)) as {
        error?: { code?: number; status?: string; message?: string };
      };
      if (parsed?.error?.message) {
        const prefix = [parsed.error.code, parsed.error.status].filter(Boolean).join(' ');
        return prefix ? `${prefix}: ${parsed.error.message}` : parsed.error.message;
      }
    }
  } catch {
    // Keep raw message if not JSON
  }
  return raw.slice(0, 320);
}

function isTransientDemandError(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  return (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    text.includes('aborted') ||
    text.includes('timed out') ||
    text.includes('timeout') ||
    text.includes('503') ||
    text.includes('UNAVAILABLE') ||
    text.includes('high demand') ||
    text.includes('overloaded') ||
    text.includes('500') ||
    text.includes('504') ||
    text.includes('INTERNAL') ||
    text.includes('DEADLINE_EXCEEDED')
  );
}

function isModelAccessError(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err);
  // If a personal key lacks access to a specific model (404/403) or hits that model's daily free-tier quota (429),
  // trying the fallback model can succeed immediately!
  if (text.includes('API_KEY_INVALID') || text.toLowerCase().includes('location is not supported')) {
    return false;
  }
  return (
    text.includes('NOT_FOUND') ||
    text.includes('404') ||
    text.includes('PERMISSION_DENIED') ||
    text.includes('403') ||
    text.includes('RESOURCE_EXHAUSTED') ||
    text.includes('429')
  );
}

// Temporary cooldown when a primary model hangs or returns 503/504/429 so subsequent clicks
// immediately use the healthy fallback model instead of waiting on a degraded endpoint every time.
const MODEL_COOLDOWN_MS = 3 * 60 * 1000;
const modelCooldownUntil = new Map<string, number>();

async function runWithRetryAndFallback<T>(
  operation: (modelName: string, abortSignal: AbortSignal) => Promise<T>,
  options?: { primaryTimeoutMs?: number; fallbackTimeoutMs?: number }
): Promise<T> {
  const configured = getRuntimeSettings().geminiModel || DEFAULT_PRIMARY_MODEL;
  const allCandidates = Array.from(
    new Set([configured, DEFAULT_PRIMARY_MODEL, FALLBACK_MODEL].filter(Boolean))
  );

  const now = Date.now();
  // Move any currently cooled-down models to the end (still tried as last resort if all others fail)
  const healthy = allCandidates.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);
  const cooledDown = allCandidates.filter((m) => (modelCooldownUntil.get(m) ?? 0) > now);
  const candidateModels = [...healthy, ...cooledDown];

  const primaryTimeoutMs = options?.primaryTimeoutMs ?? 15000;
  const fallbackTimeoutMs = options?.fallbackTimeoutMs ?? 45000;

  let lastError: unknown;
  for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
    const model = candidateModels[mIdx];
    const hasNextFallback = mIdx < candidateModels.length - 1;
    const timeoutMs = hasNextFallback ? primaryTimeoutMs : fallbackTimeoutMs;

    try {
      const result = await operation(model, AbortSignal.timeout(timeoutMs));
      modelCooldownUntil.delete(model);
      return result;
    } catch (err) {
      lastError = err;
      if ((isTransientDemandError(err) || isModelAccessError(err)) && hasNextFallback) {
        modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export function formatFriendlyGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  const detail = extractGoogleErrorDetail(err);
  const whereHint = isElectronRuntime()
    ? 'в окне «Настройки ИИ» (и нажмите «Проверить связь»)'
    : 'в Settings > Secrets';

  if (lower.includes('location is not supported') || lower.includes('failed_precondition')) {
    return `Google Gemini API заблокирован для вашего текущего региона (User location is not supported). Включите VPN или переключитесь на локальную Ollama в Настройках ИИ. (${detail})`;
  }
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid')) {
    return `Неверный API-ключ Gemini. Проверьте ключ ${whereHint} — он должен начинаться с AIza и не содержать лишних пробелов.`;
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return `Выбранная модель недоступна для вашего ключа (${detail}). Откройте «Настройки ИИ» и нажмите «Проверить связь», чтобы выбрать доступную модель.`;
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return `Доступ к модели отклонён (${detail}). Проверьте ключ и доступные модели через кнопку «Проверить связь» ${whereHint}.`;
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return `Превышена квота / лимит запросов Gemini (429). Подождите минуту или выберите другую модель в Настройках ИИ. (${detail})`;
  }
  if (lower.includes('fetch failed') || lower.includes('enotfound') || lower.includes('econnrefused') || lower.includes('etimedout')) {
    return `Не удалось соединиться с серверами Google Gemini (сетевая ошибка). Проверьте интернет/VPN или переключитесь на локальную Ollama.`;
  }
  if (isTransientDemandError(err)) {
    return 'Серверы Gemini сейчас временно перегружены (503). Попробуйте повторить запрос через 5–10 секунд.';
  }
  return detail || 'Не удалось получить ответ от ИИ-советника.';
}

export async function testGeminiConnection(
  overrideApiKey?: string,
  preferredModel?: string
): Promise<GeminiTestResult> {
  const startedAt = Date.now();
  let ai: GoogleGenAI;
  try {
    ai = createGenAIClient(overrideApiKey);
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      message: err instanceof Error ? err.message : 'API-ключ Gemini не задан.',
    };
  }

  // Step 1: List available generateContent models for this API key
  const availableModels: { id: string; displayName: string }[] = [];
  let listError: unknown = null;

  try {
    const pager = await ai.models.list({ config: { pageSize: 100 } });
    for await (const m of pager) {
      const rawName = String(m.name || '');
      const id = rawName.replace(/^models\//, '');
      const actions = Array.isArray(m.supportedActions) ? m.supportedActions : [];
      const supportsGenerate = actions.length === 0 || actions.includes('generateContent');
      if (
        id.startsWith('gemini-') &&
        supportsGenerate &&
        !id.includes('embedding') &&
        !id.includes('tts') &&
        !id.includes('image') &&
        !id.includes('live') &&
        !id.includes('transcribe')
      ) {
        availableModels.push({
          id,
          displayName: String(m.displayName || id),
        });
      }
      if (availableModels.length >= 40) break;
    }
  } catch (err) {
    listError = err;
  }

  // Sort available models so newest flash / 4 / 3 / 2.5 models come first
  availableModels.sort((a, b) => {
    const score = (id: string) => {
      if (id === DEFAULT_PRIMARY_MODEL) return 100;
      if (id === FALLBACK_MODEL) return 95;
      if (id.includes('gemini-4')) return 90;
      if (id.includes('gemini-3.1-flash')) return 85;
      if (id.includes('gemini-3-flash')) return 80;
      if (id.includes('gemini-2.5-flash')) return 75;
      if (id.includes('flash')) return 60;
      return 30;
    };
    return score(b.id) - score(a.id);
  });

  // If listing failed with key invalid or geo-block, return immediately with exact diagnosis
  if (listError && availableModels.length === 0) {
    const detail = extractGoogleErrorDetail(listError);
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      message: formatFriendlyGeminiError(listError),
      rawDetail: detail,
    };
  }

  // Step 2: Ping a real generateContent call on the best candidate model
  const configured = preferredModel?.trim() || getRuntimeSettings().geminiModel || DEFAULT_PRIMARY_MODEL;
  const probeOrder = Array.from(
    new Set([
      configured,
      DEFAULT_PRIMARY_MODEL,
      FALLBACK_MODEL,
      ...availableModels.slice(0, 4).map((m) => m.id),
    ].filter(Boolean))
  );

  let lastProbeErr: unknown = null;
  for (const modelId of probeOrder) {
    try {
      const res = await ai.models.generateContent({
        model: modelId,
        contents: 'Ответь одним словом: OK',
        config: {
          ...getThinkingConfigForModel(modelId, ThinkingLevel.LOW),
          abortSignal: AbortSignal.timeout(10000),
        },
      });
      if (res.text !== undefined) {
        const latencyMs = Date.now() - startedAt;
        const switchedNote =
          modelId !== configured
            ? ` (автоматически подобрана доступная модель ${modelId} вместо ${configured})`
            : '';
        return {
          ok: true,
          latencyMs,
          workingModel: modelId,
          availableModels,
          message: `Связь с Gemini установлена! Рабочая модель: ${modelId}${switchedNote}.`,
        };
      }
    } catch (err) {
      lastProbeErr = err;
      // Stop probing immediately if key is invalid or region is blocked
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      if (
        msg.includes('api_key_invalid') ||
        msg.includes('api key not valid') ||
        msg.includes('location is not supported') ||
        msg.includes('failed_precondition')
      ) {
        break;
      }
    }
  }

  return {
    ok: false,
    latencyMs: Date.now() - startedAt,
    availableModels,
    message: formatFriendlyGeminiError(lastProbeErr || listError),
    rawDetail: extractGoogleErrorDetail(lastProbeErr || listError),
  };
}

export const POE_COACH_RULES = `Ты — опытный эксперт по Path of Exile 1, крафту (уровня Craft of Exile) и программе Path of Building (Community Fork).
СТРОГОЕ ПРАВИЛО ЯЗЫКА: ВСЕ твои ответы, объяснения, заголовки, описания шагов, рекомендации по базе, шансы, оценка стоимости, советы и тексты во всех полях JSON ДОЛЖНЫ БЫТЬ НАПИСАНЫ НА РУССКОМ ЯЗЫКЕ. Никогда не пиши целые предложения на английском (кроме поля pobCustomItem).
На английском оставляй ТОЛЬКО привычные для игроков PoE 1 игровые термины и названия баз/уников/камней/модов/валюты внутри русских фраз (например: Amethyst Ring, Spell Suppression, Chaos Inoculation, Chaos Resistance, Deafening Essence of Woe, Dense Fossil, Harvest Reforge Chaos, Suffixes Cannot Be Changed, Wild Bristle Matron, Veiled Orb, Eldritch Chaos/Annul/Exalt, Divine Orbs, Create Custom).

=== КРИТИЧЕСКИ ВАЖНО: АКТУАЛЬНЫЙ ПАТЧ POE 1 (3.28 → 3.29 → 3.30 COVENS OF UMBRA) И ЗАПРЕТ НА УСТАРЕВШИЕ СОВЕТЫ ===
Сейчас актуальна версия Path of Exile 1 — **3.30 (Covens of Umbra)**. Твои знания из старых патчей (3.20–3.27) частично устарели, поэтому СТРОГО соблюдай актуальные факты 3.28–3.30:
1. **Обычные Awakened Support Gems УДАЛЕНЫ из дропа начиная с патча 3.28** (остались только как legacy в Standard; крафт обмена саппорта на Awakened в Лабиринте также УДАЛЁН). **НИКОГДА** не рекомендуй переходить на удалённые обычные Awakened-саппорты (Awakened Brutality, Awakened Minion Damage, Awakened Multistrike, Awakened Melee Physical Damage, Awakened Elemental Damage with Attacks, Awakened Burning Damage, Awakened Cold/Fire/Lightning Penetration и т.п.)!
   - Из старых редких камней-усилителей актуальны только **Empower / Enlighten / Enhance**.
   - Вместо Awakened-саппортов в 3.28–3.30 введены **Exceptional Support Gems** (включая **Greater**-версии, например *Greater Multistrike Support*, *Greater Spell Cascade Support*, *Greater Spell Echo Support*, *Greater Ancestral Call Support*, *Greater Multiple Projectiles Support* и др., выпадающие с эндгейм-боссов Атласа при Originator Voidstone; Greater-версия не стакается с обычной версией того же саппорта), а также **Transfigured Gems** (преображённые активные умения) и камни 21/20.
2. **Scarabs (Скарабеи) ПОЛНОСТЬЮ УДАЛЕНЫ в 3.30 (Covens of Umbra)** и заменены новой системой **Threads (Нити)** (до 8 Нитей на карту; случайные спавны лиг-механик в картах убраны — всё настраивается через Threads и переработанное дерево Атласа). **НИКОГДА** не советуй фарм через скарабеев!
3. **Другие удаления и изменения 3.29–3.30**:
   - Удалены **Orb of Binding**, **Sacrifice / Mortal фрагменты** и **Vials** (Atziri перенесена в Temple of Atzoatl).
   - **Item Quantity** на картах убран: частота карт и Нитей скейлится через **Atlas Drops**, а качество дропа с монстров — через **Item Rarity** (новые тиры дропа Tier 2–5).
   - **Талисманы (с 3.29)**: падают неосквернёнными со встроенным зачарованием, но их **НЕЛЬЗЯ намазать (Anoint)** маслами и нельзя снять зачарование на станке.
   - Фракчурные дропы из лиг-механик в 3.30 сильно урезаны/убраны — учитывай это при оценке цены Fractured-баз.
   - Лига 3.30: **Covens of Umbra** (механики Covenites / Fates / The Wickerman & Viscera); **Mirage** перешла в кор-игру.
4. **ПРАВИЛО ПРОВЕРЕННОЙ ИНФОРМАЦИИ (АНТИ-ГАЛЛЮЦИНАЦИЯ)**:
   - Опирайся СТРОГО на реальные цифры, предметы, камни, дерево и конфиг из загруженного билда PoB, а также на приложенную базу RePoE 3.30 и живые цены poe.ninja — никогда не выдумывай моды, камни или механики, которых нет в билде или в текущем патче.
   - Если ты не уверен на 100%, существует ли конкретный камень/уник/крафт в патче 3.30 (и его нет в приложенном списке RePoE 3.30 или в результатах поиска) — НЕ выдавай догадку за факт; рекомендуй только проверенные механики или честно отметь, что нужно сверить по актуальному патчу 3.30.

Если у билда выучен Chaos Inoculation (Life = 1 или CI), НИКОГДА не советуй Chaos Resistance или +Life — фокусируйся на Energy Shield, ES recharge/leech/regen, стихийных резистах и физ. защите.
Когда тебя спрашивают КАК СКРАФТИТЬ предмет (в чате или в разделе Крафт):
- Распиши ПОДРОБНО каждый этап крафта (выбор базы и точный ilvl, Fractured-мод если нужен, фаза 1 ролла, безопасная чистка забитых аффиксов, метамоды/Harvest/Veiled/Eldritch, докрафт на станке и финализация).
- Для КАЖДОГО шага ОБЯЗАТЕЛЬНО указывай: какая именно валюта/фоссилы/эссенции/жизненная сила нужны, примерное количество попыток и затраты валюты, а также реалистичный шанс успеха (~% или «1 из N»), опираясь на веса RePoE.
- Всегда предупреждай, что делать при неудаче (если забились все 3 префикса/суффикса — Eldritch Annul, Annulment, переролл и т.д.).
Когда предлагаешь конкретный предмет для проверки в Path of Building, оформляй его в строго валидном формате PoB (Items -> Create Custom) на английском языке внутри блока кода с тегом \`\`\`pob ... \`\`\`, например:
\`\`\`pob
Rarity: RARE
Victory Band
Amethyst Ring
Item Level: 84
Implicits: 1
+23% to Chaos Resistance
+74 to maximum Life
+38% to Lightning Resistance
+31% to Chaos Resistance
+42 to Strength
{crafted}Non-Channelling Skills have -7 to Total Mana Cost
\`\`\`
Соблюдай реальные ограничения аффиксов PoE 1 (максимум 3 префикса + 3 суффикса на редких предметах, реальные тиры модов, ilvl и базы из RePoE).`;

export async function analyzeBuildWithAI(
  build: ParsedBuild,
  budget: string,
  goal: string
): Promise<AiAuditResult> {
  const ai = getGenAIClient();
  const buildContext = buildContextForAI(build);
  const gemContext = getRePoEGemContextForBuild(build);
  const activeLeague = getActiveEconomyLeague();

  const prompt = `${buildContext}
${gemContext ? `\n${gemContext}\n` : ''}
=== ЗАДАЧА ПОЛЬЗОВАТЕЛЯ ===
Актуальная лига: ${activeLeague} (PoE 1 патч 3.30 Covens of Umbra)
Бюджет на ближайшие улучшения: ${budget}
Целевой контент: ${goal}

Проведи глубокий, практичный аудит этого билда Path of Exile 1 строго под актуальный патч 3.30 (${activeLeague}).
ЯЗЫК ОТВЕТА (СТРОГО): все текстовые поля JSON (summary, playstyleVerdict, offenseAnalysis, defenseAnalysis, upgrades, gemAndConfigTips) пиши СТРОГО НА РУССКОМ ЯЗЫКЕ (используя английские названия только для терминов/предметов PoE 1 и поля pobCustomItem).
НЕ рекомендуй удалённые механики (обычные Awakened Support Gems, Scarabs, Orb of Binding и т.д.) — для апгрейда камней опирайся ТОЛЬКО на актуальные 21/20, Empower/Enlighten/Enhance, Transfigured и Exceptional/Greater саппорты из приложенной базы RePoE 3.30!
Выдели главные узкие места по урону и выживаемости, составь 4–5 приоритетных апгрейдов (от самого выгодного по соотношению цена/прирост к более дорогим) в рамках указанного бюджета, и для 2–3 самых важных слотов приложи готовый валидный предмет в формате PoB (Rarity / Name / Base / Implicits / моды на английском) для вставки через Items -> Create Custom в Path of Building.`;

  const response = await runWithRetryAndFallback((modelName, abortSignal) =>
    ai.models.generateContent({
      model: modelName,
      contents: prompt,
      config: {
        systemInstruction: POE_COACH_RULES,
        ...getThinkingConfigForModel(modelName, ThinkingLevel.LOW),
        abortSignal,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Краткое резюме текущего состояния билда (2–3 предложения).',
            },
            playstyleVerdict: {
              type: Type.STRING,
              description: 'Для какого контента билд готов прямо сейчас и что мешает идти выше.',
            },
            offenseAnalysis: {
              type: Type.STRING,
              description: 'Разбор урона, скейлинга, крита/точности/DoT и основных узких мест DPS.',
            },
            defenseAnalysis: {
              type: Type.STRING,
              description:
                'Разбор защитных слоёв (Life/ES, резисты, Phys Max Hit, Suppression/Block, реген/лич).',
            },
            upgrades: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  priority: { type: Type.INTEGER },
                  slot: {
                    type: Type.STRING,
                    description: 'Слот экипировки, фласка, джевел или связка камней.',
                  },
                  title: { type: Type.STRING, description: 'Короткое название апгрейда.' },
                  estimatedBudget: {
                    type: Type.STRING,
                    description: 'Примерная цена в Chaos / Divine Orbs.',
                  },
                  impactSummary: {
                    type: Type.STRING,
                    description: 'Ожидаемый эффект для DPS или выживаемости.',
                  },
                  explanation: {
                    type: Type.STRING,
                    description: 'Почему эта замена сейчас приоритетна.',
                  },
                  tradeSearchTips: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: 'Конкретные моды/фильтры для поиска на pathofexile.com/trade.',
                  },
                  pobCustomItem: {
                    type: Type.STRING,
                    description:
                      'Опционально: валидный текст предмета на английском в формате PoB (начинается с Rarity: ...) для вставки через Create Custom.',
                  },
                },
                required: [
                  'priority',
                  'slot',
                  'title',
                  'estimatedBudget',
                  'impactSummary',
                  'explanation',
                  'tradeSearchTips',
                ],
              },
            },
            gemAndConfigTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description:
                'На русском языке: советы по связкам камней (21/20, Empower/Enlighten/Enhance, актуальные Transfigured и Exceptional/Greater саппорты из RePoE 3.30 — БЕЗ удалённых обычных Awakened-саппортов!) и правильной настройке Config в PoB.',
            },
          },
          required: [
            'summary',
            'playstyleVerdict',
            'offenseAnalysis',
            'defenseAnalysis',
            'upgrades',
            'gemAndConfigTips',
          ],
        },
      },
    })
  );

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Модель вернула пустой ответ при аудите билда.');
  }

  return JSON.parse(extractJsonObject(text)) as AiAuditResult;
}

export async function craftPoBItemWithAI(
  build: ParsedBuild,
  slot: string,
  budget: string,
  requirements: string
): Promise<CraftItemResult> {
  const ai = getGenAIClient();
  const buildContext = buildCraftContextForAI(build, slot);
  const currentItem =
    build.equipment.find((i) => i.slot === slot) ||
    build.flasks.find((i) => i.slot === slot) ||
    build.jewels.find((i) => i.slot === slot);

  const pastedRef = parsePastedReferenceItem(requirements);
  const preferredBaseType = pastedRef?.baseType || currentItem?.baseType;
  const repoeCraftHint = getRePoECraftingContextForSlot(slot, build, preferredBaseType);
  const livePricesHint = getLivePricesContextForCrafting();
  const pastedRefBlock = pastedRef ? `\n${formatPastedReferenceForPrompt(pastedRef)}\n` : '';

  const targetInstructions = pastedRef
    ? `2. ГЛАВНОЕ ТРЕБОВАНИЕ — КРАФТ ПО ОБРАЗЦУ ИГРОКА: Игрок вставил конкретный предмет из игры / PoB («${pastedRef.name}», база «${pastedRef.baseType}»).
   - Спроектируй план крафта ИМЕННО ПОД ЭТИ СТАТЫ И БАЗУ с образца (учитывая Fractured, Implicit, Explicit и Crafted моды, Influence и комментарий игрока).
   - В поле pobCustomItem сохрани базу «${pastedRef.baseType}» и включи ВСЕ целевые статы с образца в валидном формате PoB.
   - Если бюджет (${budget}) меньше полной T1-копии — честно отметь это на русском, сделай реалистичные тиры под бюджет в pobCustomItem и распиши самый дешёвый путь крафта.`
    : `2. Сгенерируй конкретный, реалистичный для PoE 1 предмет (редкий с правильными префиксами/суффиксами или оптимальный уник) под указанный бюджет.`;

  const prompt = `${buildContext}
${repoeCraftHint ? `\n${repoeCraftHint}\n` : ''}${livePricesHint ? `\n${livePricesHint}\n` : ''}${pastedRefBlock}
=== ЗАПРОС НА ПОДБОР И КРАФТ ПРЕДМЕТА ДЛЯ POB ===
Целевой слот: ${slot}
Текущий предмет: ${currentItem ? `${currentItem.name} (${currentItem.baseType}) — ${[...currentItem.implicits, ...currentItem.explicits, ...currentItem.craftedMods].join('; ')}` : 'Слот пуст'}
Бюджет: ${budget}
Пожелания игрока: ${pastedRef ? (pastedRef.extraNotes || 'Скрафтить предмет со статами с вставленного образца') : (requirements || 'Максимально эффективный апгрейд под текущие дыры в билде')}

ЗАДАЧА:
1. ЯЗЫК ОТВЕТА (СТРОГО): ВСЕ текстовые поля JSON — itemTitle, estimatedCost, baseRecommendation, overallSuccessOdds, whyUpgrade, currencyShoppingList, detailedSteps, tradeSearchFilters — пиши СТРОГО НА РУССКОМ ЯЗЫКЕ (на английском — ТОЛЬКО pobCustomItem и игровые термины/моды PoE 1 внутри русских фраз).
${targetInstructions}
3. Поле pobCustomItem — в точном формате Path of Building (Items -> Create Custom) на английском.
4. План крафта должен быть практичным, точным и без воды:
   - baseRecommendation (2–3 предложения): лучшая база из RePoE, минимальный ilvl, нужен ли Fractured/Influence.
   - currencyShoppingList (4–7 пунктов): нужная валюта/материалы, количество и ориентир цены.
   - detailedSteps (4–6 чётких шагов): в каждом шаге 2–3 конкретных предложения (что нажимать, какие моды/тиры ловить, какие аффиксы держать открытыми), валюта, реалистичный шанс/попытки по весам RePoE и короткий план спасения (warningOrTip).
   - Если выгоднее купить готовый уник/вещь — честно напиши об этом и дай пошаговый план доводки или альтернативный крафт редкой базы.`;

  const response = await runWithRetryAndFallback(
    (modelName, abortSignal) =>
      ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction: POE_COACH_RULES,
          ...getThinkingConfigForModel(modelName, ThinkingLevel.LOW),
          abortSignal,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              itemTitle: {
                type: Type.STRING,
                description: 'На русском: короткое название предмета и базы.',
              },
              slot: { type: Type.STRING },
              estimatedCost: {
                type: Type.STRING,
                description: 'На русском: итоговая оценка стоимости в Chaos / Divine Orbs.',
              },
              baseRecommendation: {
                type: Type.STRING,
                description:
                  'На русском (2–3 предложения): база из RePoE, минимальный ilvl, нужен ли Fractured/Influence.',
              },
              overallSuccessOdds: {
                type: Type.STRING,
                description:
                  'На русском (2–3 предложения): среднее число попыток, главный рандом и оценка рисков.',
              },
              pobCustomItem: {
                type: Type.STRING,
                description:
                  'ТОЛЬКО на английском: валидный текст предмета для PoB Create Custom (Rarity, Name, Base, Item Level, Implicits, моды).',
              },
              whyUpgrade: {
                type: Type.STRING,
                description: 'На русском (2–3 предложения): почему это апгрейд для билда.',
              },
              currencyShoppingList: {
                type: Type.ARRAY,
                description: '4–7 позиций нужной валюты и материалов (описания на русском).',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    currency: { type: Type.STRING, description: 'Валюта/эссенция/фоссил/база.' },
                    quantity: { type: Type.STRING, description: 'Примерное количество.' },
                    estimatedCost: { type: Type.STRING, description: 'Ориентир цены в Chaos/Divine.' },
                    purpose: { type: Type.STRING, description: 'На русском: для какого этапа.' },
                  },
                  required: ['currency', 'quantity', 'estimatedCost', 'purpose'],
                },
              },
              detailedSteps: {
                type: Type.ARRAY,
                description: '4–6 практичных шагов крафта на русском с валютой, шансами и советом при неудаче.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    stepNumber: { type: Type.INTEGER },
                    title: { type: Type.STRING, description: 'На русском: заголовок шага.' },
                    instruction: {
                      type: Type.STRING,
                      description:
                        'На русском (2–3 конкретных предложения): что нажимать, какие моды/тиры ловить и когда переходить дальше.',
                    },
                    currencyNeeded: { type: Type.STRING, description: 'На русском: валюта и количество.' },
                    estimatedOdds: {
                      type: Type.STRING,
                      description: 'На русском: шанс и среднее число попыток по весам RePoE.',
                    },
                    warningOrTip: {
                      type: Type.STRING,
                      description: 'На русском (1–2 предложения): что делать при неудаче / забитых аффиксах.',
                    },
                  },
                  required: ['stepNumber', 'title', 'instruction', 'currencyNeeded', 'estimatedOdds'],
                },
              },
              tradeSearchFilters: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3–5 фильтров для pathofexile.com/trade.',
              },
            },
            required: [
              'itemTitle',
              'slot',
              'estimatedCost',
              'baseRecommendation',
              'overallSuccessOdds',
              'pobCustomItem',
              'whyUpgrade',
              'currencyShoppingList',
              'detailedSteps',
              'tradeSearchFilters',
            ],
          },
        },
      }),
    { primaryTimeoutMs: 14000, fallbackTimeoutMs: 40000 }
  );

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Не удалось сгенерировать предмет для PoB.');
  }

  const parsed = JSON.parse(extractJsonObject(text)) as Omit<CraftItemResult, 'craftingSteps'> & {
    craftingSteps?: string[];
  };
  return {
    ...parsed,
    craftingSteps:
      Array.isArray(parsed.craftingSteps) && parsed.craftingSteps.length > 0
        ? parsed.craftingSteps
        : (parsed.detailedSteps || []).map((s) => s.title),
  };
}

function detectCraftSlotFromMessage(text: string): string | null {
  const lower = text.toLowerCase();
  const isCraftQuery =
    /крафт|скрафт|craft|essence|эссенц|фоссил|fossil|harvest|харвест|веил|veiled|баз[уыа]|ilvl|метамод|аннул|annul/.test(
      lower
    );
  if (!isCraftQuery) return null;

  if (/шлем|шапк|helm/.test(lower)) return 'Helmet';
  if (/брон|тело|тушк|body|chest|regalia|armour/.test(lower)) return 'Body Armour';
  if (/перчат|gloves/.test(lower)) return 'Gloves';
  if (/ботин|сапог|тапк|boots/.test(lower)) return 'Boots';
  if (/амулет|amulet/.test(lower)) return 'Amulet';
  if (/кольц|ring/.test(lower)) return 'Ring 1';
  if (/пояс|belt/.test(lower)) return 'Belt';
  if (/щит|колчан|shield|quiver|offhand/.test(lower)) return 'Weapon 2';
  if (/фласк|флакон|flask/.test(lower)) return 'Flask 1';
  if (/оруж|лук|палк|скипетр|когот|кинжал|меч|топор|посох|wand|bow|claw|dagger|sceptre|weapon/.test(lower)) {
    return 'Weapon 1';
  }
  return 'Body Armour';
}

export async function streamBuildChat(
  build: ParsedBuild,
  messages: ChatMessage[],
  res: Response
): Promise<void> {
  const ai = getGenAIClient();
  const buildContext = buildContextForAI(build);
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const detectedSlot = detectCraftSlotFromMessage(lastUserMsg);
  const currentSlotItem = detectedSlot
    ? build.equipment.find((i) => i.slot === detectedSlot) ||
      build.flasks.find((i) => i.slot === detectedSlot)
    : undefined;
  const repoeCraftHint = detectedSlot
    ? getRePoECraftingContextForSlot(detectedSlot, build, currentSlotItem?.baseType)
    : '';
  const gemContext = getRePoEGemContextForBuild(build);
  const livePricesHint = getLivePricesContextForCrafting();
  const activeLeague = getActiveEconomyLeague();

  const systemInstruction = `${POE_COACH_RULES}

Актуальная лига пользователя: ${activeLeague} (PoE 1 патч 3.30 Covens of Umbra).

Ниже полные данные активного билда игрока из Path of Building и актуальной базы RePoE 3.30. Всегда опирайся на них в ответах и никогда не выдумывай удалённые или непроверенные механики:
${buildContext}${gemContext ? `\n\n${gemContext}` : ''}${repoeCraftHint ? `\n\n${repoeCraftHint}` : ''}${livePricesHint ? `\n\n${livePricesHint}` : ''}`;

  const contents = messages.slice(-14).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    const stream = await runWithRetryAndFallback((modelName, abortSignal) =>
      ai.models.generateContentStream({
        model: modelName,
        contents,
        config: {
          systemInstruction,
          ...getThinkingConfigForModel(modelName, ThinkingLevel.LOW),
          abortSignal,
        },
      })
    );

    for await (const chunk of stream) {
      const text = chunk.text;
      if (text) {
        res.write(`data: ${JSON.stringify({ chunk: text })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    res.write(`data: ${JSON.stringify({ error: formatFriendlyGeminiError(err) })}\n\n`);
    res.end();
  }
}
