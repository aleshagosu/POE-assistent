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
import { getLivePricesContextForCrafting } from './economyService.ts';
import { getRePoECraftingContextForSlot } from './gameDataService.ts';
import { buildContextForAI } from './pobParser.ts';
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
  return (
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithRetryAndFallback<T>(
  operation: (modelName: string) => Promise<T>
): Promise<T> {
  const configured = getRuntimeSettings().geminiModel || DEFAULT_PRIMARY_MODEL;
  const candidateModels = Array.from(
    new Set([configured, DEFAULT_PRIMARY_MODEL, FALLBACK_MODEL].filter(Boolean))
  );

  let lastError: unknown;
  for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
    const model = candidateModels[mIdx];
    const maxAttempts = mIdx === 0 ? 2 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) {
        await sleep(900 * attempt);
      }
      try {
        return await operation(model);
      } catch (err) {
        lastError = err;
        if (isTransientDemandError(err)) {
          continue;
        }
        if (isModelAccessError(err) && mIdx < candidateModels.length - 1) {
          // Try next fallback model immediately
          break;
        }
        throw err;
      }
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
Опирайся СТРОГО на реальные цифры, предметы, камни, дерево и конфиг из загруженного билда PoB, а также на приложенную базу RePoE — никогда не выдумывай вещи, которых нет в билде.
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

  const prompt = `${buildContext}

=== ЗАДАЧА ПОЛЬЗОВАТЕЛЯ ===
Бюджет на ближайшие улучшения: ${budget}
Целевой контент: ${goal}

Проведи глубокий, практичный аудит этого билда Path of Exile 1.
ЯЗЫК ОТВЕТА (СТРОГО): все текстовые поля JSON (summary, playstyleVerdict, offenseAnalysis, defenseAnalysis, upgrades, gemAndConfigTips) пиши СТРОГО НА РУССКОМ ЯЗЫКЕ (используя английские названия только для терминов/предметов PoE 1 и поля pobCustomItem).
Выдели главные узкие места по урону и выживаемости, составь 4–5 приоритетных апгрейдов (от самого выгодного по соотношению цена/прирост к более дорогим) в рамках указанного бюджета, и для 2–3 самых важных слотов приложи готовый валидный предмет в формате PoB (Rarity / Name / Base / Implicits / моды на английском) для вставки через Items -> Create Custom в Path of Building.`;

  const response = await runWithRetryAndFallback((modelName) =>
    ai.models.generateContent({
      model: modelName,
      contents: prompt,
      config: {
        systemInstruction: POE_COACH_RULES,
        ...getThinkingConfigForModel(modelName, ThinkingLevel.LOW),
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
                'Советы по связкам камней, качеству, Awakened-версиям и правильной настройке Config в PoB.',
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
  const buildContext = buildContextForAI(build);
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
   - Ты ОБЯЗАН спроектировать план крафта ИМЕННО ПОД ЭТИ СТАТЫ И БАЗУ с образца (учитывая все указанные Fractured, Implicit, Explicit и Crafted моды, Influence и дополнительный комментарий игрока, если он есть).
   - В поле pobCustomItem ОБЯЗАТЕЛЬНО сохрани базу «${pastedRef.baseType}» (или укажи, если нужна чуть другая, только если на этой базе мод невозможен) и включи ВСЕ целевые статы/моды с вставленного предмета в валидном формате PoB!
   - Если указанный бюджет (${budget}) меньше, чем стоит 100% идеальная копия с T1-тирами всех 6 модов — честно предупреди об этом на русском, сделай реалистичные тиры под бюджет в pobCustomItem (сохранив ВСЕ ключевые нужные статы с образца) и распиши, как именно скрафтить эти моды максимально дёшево (какой мод взять Fractured, чем роллить, где метамоды/Harvest/Veiled/станок).`
    : `2. Сгенерируй конкретный, реалистичный для PoE 1 предмет (редкий с правильными префиксами/суффиксами или оптимальный уник) под указанный бюджет.`;

  const prompt = `${buildContext}
${repoeCraftHint ? `\n${repoeCraftHint}\n` : ''}${livePricesHint ? `\n${livePricesHint}\n` : ''}${pastedRefBlock}
=== ЗАПРОС НА ПОДБОР И ПОДРОБНЫЙ КРАФТ ПРЕДМЕТА ДЛЯ POB ===
Целевой слот: ${slot}
Текущий предмет в слоте билда: ${currentItem ? `${currentItem.name} (${currentItem.baseType}) — ${[...currentItem.implicits, ...currentItem.explicits, ...currentItem.craftedMods].join('; ')}` : 'Слот пуст'}
Бюджет: ${budget}
Пожелания игрока: ${pastedRef ? (pastedRef.extraNotes || 'Скрафтить предмет со статами с вставленного выше образца') : (requirements || 'Максимально эффективный апгрейд под текущие дыры в билде')}

ЗАДАЧА:
1. ЯЗЫК ОТВЕТА (СТРОГО ОБЯЗАТЕЛЬНО): ВСЕ текстовые поля JSON — itemTitle, estimatedCost, baseRecommendation, overallSuccessOdds, whyUpgrade, currencyShoppingList (quantity, estimatedCost, purpose), detailedSteps (title, instruction, currencyNeeded, estimatedOdds, warningOrTip), craftingSteps, tradeSearchFilters — ПИШИ СТРОГО НА РУССКОМ ЯЗЫКЕ! Не переходи на английский язык, даже если входные данные RePoE или вставленный предмет на английском. На английском разрешено писать ТОЛЬКО само поле pobCustomItem и игровые названия предметов/валюты/модов PoE 1 внутри русских предложений (например: «Купите базу Amethyst Ring с ilvl 84+ и заспамьте Deafening Essence of Anger»).
${targetInstructions}
3. Поле pobCustomItem ДОЛЖНО быть в точном формате Path of Building на английском языке, чтобы игрок скопировал его и вставил в PoB через Items -> Create Custom без ошибок парсинга.
4. РАСПИШИ КРАФТ МАКСИМАЛЬНО ПОДРОБНО НА РУССКОМ ЯЗЫКЕ (НЕ КРАТКО!):
   - Укажи в baseRecommendation (на русском) точную базу из RePoE, минимальный Item Level (под нужные T1/T2 тиры), нужен ли Fractured-мод или Influence, и почему именно эта база.
   - Составь currencyShoppingList (на русском): полный список валюты/материалов (база, эссенции, фоссилы/резонаторы, Harvest Lifeforce, Wild Bristle Matron / Divine Orbs на метамоды, Eldritch Ichors/Embers/Annuls, Orb of Annulment, Veiled Orb и т.д.) с примерным количеством и стоимостью каждого пункта.
   - Составь detailedSteps из 5–7 ПОДРОБНЫХ шагов НА РУССКОМ ЯЗЫКЕ: в каждом шаге дай развёрнутую инструкцию (3–5 предложений на русском: что именно нажимать, какие моды/тиры ловить, когда останавливаться, какие префиксы/суффиксы должны остаться открытыми), точное количество валюты для этого шага, реалистичные шансы/среднее число попыток на основе весов RePoE (например «~1 из 16 (~6.2%), в среднем 15–20 эссенций» или «100% гарантия со станка»), и совет/план спасения (warningOrTip) на случай, если аффиксы забились или прокнул лишний мод.
   - Если для этого слота и бюджета разумнее купить готовый уник или готовую вещь — честно объясни это на русском, но всё равно распиши альтернативный пошаговый крафт редкой вещи (или доводку уника: качество, катализаторы, намазка, коррапт/линки/цвета сокетов).`;

  const response = await runWithRetryAndFallback((modelName) =>
    ai.models.generateContent({
      model: modelName,
      contents: prompt,
      config: {
        systemInstruction: POE_COACH_RULES,
        ...getThinkingConfigForModel(modelName, ThinkingLevel.LOW),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            itemTitle: {
              type: Type.STRING,
              description: 'На русском языке: понятное название рекомендуемого предмета и его базы (например: «Редкое кольцо Amethyst Ring на Chaos Res, HP и урон»).',
            },
            slot: { type: Type.STRING },
            estimatedCost: {
              type: Type.STRING,
              description: 'На русском языке: итоговая оценка стоимости крафта в Chaos / Divine Orbs (например: «5–8 Divine Orbs в среднем, от 3 Div при везении»).',
            },
            baseRecommendation: {
              type: Type.STRING,
              description:
                'СТРОГО НА РУССКОМ ЯЗЫКЕ: подробная рекомендация по базе предмета из RePoE, минимальный Item Level (ilvl), нужен ли Fractured-мод или Influence и почему именно эта база подходит билду.',
            },
            overallSuccessOdds: {
              type: Type.STRING,
              description:
                'СТРОГО НА РУССКОМ ЯЗЫКЕ: сводка по шансам и разбросу — среднее число попыток/роллов, на каком шаге главный рандом и оценка рисков.',
            },
            pobCustomItem: {
              type: Type.STRING,
              description:
                'ТОЛЬКО это поле на английском: валидный текст предмета для PoB Create Custom (строки Rarity, Name, Base, Item Level, Implicits, моды).',
            },
            whyUpgrade: {
              type: Type.STRING,
              description:
                'СТРОГО НА РУССКОМ ЯЗЫКЕ: подробное сравнение с текущим предметом и какие проблемы билда закрывает эта вещь.',
            },
            currencyShoppingList: {
              type: Type.ARRAY,
              description: 'Полный список валюты и расходников, которые нужно подготовить до начала крафта (описания на русском языке).',
              items: {
                type: Type.OBJECT,
                properties: {
                  currency: { type: Type.STRING, description: 'Название валюты/эссенции/фоссила/базы (можно с русским пояснением).' },
                  quantity: { type: Type.STRING, description: 'На русском: примерное количество (например: «15–25 шт.» или «2 500 Vivid Lifeforce»).' },
                  estimatedCost: { type: Type.STRING, description: 'На русском: примерная цена в Chaos / Divine (например: «~1.5 Divine» или «~80 Chaos»).' },
                  purpose: { type: Type.STRING, description: 'СТРОГО НА РУССКОМ ЯЗЫКЕ: для какого этапа крафта используется этот расходник.' },
                },
                required: ['currency', 'quantity', 'estimatedCost', 'purpose'],
              },
            },
            detailedSteps: {
              type: Type.ARRAY,
              description: '5–7 максимально подробных шагов крафта СТРОГО НА РУССКОМ ЯЗЫКЕ с валютой, шансами и действиями при неудаче.',
              items: {
                type: Type.OBJECT,
                properties: {
                  stepNumber: { type: Type.INTEGER },
                  title: {
                    type: Type.STRING,
                    description: 'СТРОГО НА РУССКОМ ЯЗЫКЕ: понятный заголовок шага (например: «Подготовка базы ilvl 84+ и заточка катализаторами»).',
                  },
                  instruction: {
                    type: Type.STRING,
                    description:
                      'СТРОГО НА РУССКОМ ЯЗЫКЕ: развёрнутое пошаговое объяснение (3–5 предложений): что нажимать, какие именно моды/тиры ловить, какие префиксы/суффиксы держать открытыми и когда переходить к следующему шагу.',
                  },
                  currencyNeeded: {
                    type: Type.STRING,
                    description: 'На русском языке: точная валюта и ориентировочное количество/стоимость на этом шаге.',
                  },
                  estimatedOdds: {
                    type: Type.STRING,
                    description:
                      'СТРОГО НА РУССКОМ ЯЗЫКЕ: оценка шанса и среднего числа попыток по весам RePoE (например: «~5–7% за клик · в среднем 14–20 попыток» или «100% гарантированно со станка»).',
                  },
                  warningOrTip: {
                    type: Type.STRING,
                    description:
                      'СТРОГО НА РУССКОМ ЯЗЫКЕ: практический совет или план спасения при неудаче (что делать, если забились все 3 префикса/суффикса или выпал лишний мод).',
                  },
                },
                required: ['stepNumber', 'title', 'instruction', 'currencyNeeded', 'estimatedOdds'],
              },
            },
            craftingSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'СТРОГО НА РУССКОМ ЯЗЫКЕ: краткий чек-лист тех же шагов (по 1 строке на шаг).',
            },
            tradeSearchFilters: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'На русском языке (с английскими названиями модов): какие фильтры выставить на pathofexile.com/trade, чтобы купить похожую вещь или базу.',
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
            'craftingSteps',
            'tradeSearchFilters',
          ],
        },
      },
    })
  );

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Не удалось сгенерировать предмет для PoB.');
  }

  return JSON.parse(extractJsonObject(text)) as CraftItemResult;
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
  const livePricesHint = getLivePricesContextForCrafting();

  const systemInstruction = `${POE_COACH_RULES}

Ниже полные данные активного билда игрока из Path of Building. Всегда используй их в ответах:
${buildContext}${repoeCraftHint ? `\n\n${repoeCraftHint}` : ''}${livePricesHint ? `\n\n${livePricesHint}` : ''}`;

  const contents = messages.slice(-14).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    const stream = await runWithRetryAndFallback((modelName) =>
      ai.models.generateContentStream({
        model: modelName,
        contents,
        config: {
          systemInstruction,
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
