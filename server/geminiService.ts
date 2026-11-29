import { GoogleGenAI, Type } from '@google/genai';
import type { Response } from 'express';
import type { AiAuditResult, ChatMessage, CraftItemResult, ParsedBuild } from '../src/types/pob.ts';
import { getActiveGeminiApiKey } from './desktopConfig.ts';
import { buildContextForAI } from './pobParser.ts';

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function getGenAIClient(): GoogleGenAI {
  const apiKey = getActiveGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'API-ключ Gemini не задан. Укажите его в настройках приложения (или переключитесь на локальную Ollama).'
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithRetryAndFallback<T>(
  operation: (modelName: string) => Promise<T>
): Promise<T> {
  const schedule: { model: string; delayMs: number }[] = [
    { model: PRIMARY_MODEL, delayMs: 0 },
    { model: PRIMARY_MODEL, delayMs: 900 },
    { model: FALLBACK_MODEL, delayMs: 400 },
    { model: FALLBACK_MODEL, delayMs: 1400 },
  ];

  let lastError: unknown;
  for (const step of schedule) {
    if (step.delayMs > 0) {
      await sleep(step.delayMs);
    }
    try {
      return await operation(step.model);
    } catch (err) {
      lastError = err;
      if (!isTransientDemandError(err)) {
        throw err;
      }
    }
  }
  throw lastError;
}

export function formatFriendlyGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return 'Ошибка авторизации API-ключа Gemini. Проверьте ключ в Settings > Secrets.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return 'Превышен лимит запросов к ИИ. Подождите немного и попробуйте снова.';
  }
  if (isTransientDemandError(err)) {
    return 'Серверы Gemini сейчас временно перегружены (503). Автоповтор и резервная модель тоже получили отказ — попробуйте нажать кнопку ещё раз через 5–10 секунд.';
  }
  return raw || 'Не удалось получить ответ от ИИ-советника.';
}

export const POE_COACH_RULES = `Ты — опытный эксперт по Path of Exile 1 и программе Path of Building (Community Fork).
Отвечай на русском языке, используя привычные для игроков PoE 1 термины и названия уников/камней/модов на английском (например: Spell Suppression, Chaos Inoculation, Chaos Resistance, Determination, Awakened Gems, Divine Orbs, Eldritch implicits, Create Custom).
Опирайся СТРОГО на реальные цифры, предметы, камни и конфиг из загруженного билда PoB — никогда не выдумывай вещи, которых нет в билде.
Если у билда выучен Chaos Inoculation (Life = 1 или CI), НИКОГДА не советуй Chaos Resistance или +Life — фокусируйся на Energy Shield, ES recharge/leech/regen, стихийных резистах и физ. защите.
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
Соблюдай реальные ограничения аффиксов PoE 1 (максимум 3 префикса + 3 суффикса на редких предметах, реальные тиры модов и базы).`;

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
Выдели главные узкие места по урону и выживаемости, составь 4–5 приоритетных апгрейдов (от самого выгодного по соотношению цена/прирост к более дорогим) в рамках указанного бюджета, и для 2–3 самых важных слотов приложи готовый валидный предмет в формате PoB (Rarity / Name / Base / Implicits / моды на английском) для вставки через Items -> Create Custom в Path of Building.`;

  const response = await runWithRetryAndFallback((modelName) =>
    ai.models.generateContent({
      model: modelName,
      contents: prompt,
      config: {
        systemInstruction: POE_COACH_RULES,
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

  return JSON.parse(text) as AiAuditResult;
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

  const prompt = `${buildContext}

=== ЗАПРОС НА ПОДБОР / КРАФТ ПРЕДМЕТА ДЛЯ POB ===
Целевой слот: ${slot}
Текущий предмет в слоте: ${currentItem ? `${currentItem.name} (${currentItem.baseType}) — ${[...currentItem.implicits, ...currentItem.explicits, ...currentItem.craftedMods].join('; ')}` : 'Слот пуст'}
Бюджет: ${budget}
Пожелания игрока: ${requirements || 'Максимально эффективный апгрейд под текущие дыры в билде'}

Сгенерируй конкретный, реалистичный для PoE 1 предмет (редкий с правильными префиксами/суффиксами или оптимальный уник) под указанный бюджет.
Поле pobCustomItem ДОЛЖНО быть в точном формате Path of Building на английском языке, чтобы игрок скопировал его и вставил в PoB через Items -> Create Custom без ошибок парсинга.`;

  const response = await runWithRetryAndFallback((modelName) =>
    ai.models.generateContent({
      model: modelName,
      contents: prompt,
      config: {
        systemInstruction: POE_COACH_RULES,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            itemTitle: { type: Type.STRING, description: 'Название предмета и базы.' },
            slot: { type: Type.STRING },
            estimatedCost: { type: Type.STRING, description: 'Оценка стоимости на трейде или крафта.' },
            pobCustomItem: {
              type: Type.STRING,
              description:
                'Валидный текст предмета на английском для PoB Create Custom (строки Rarity, Name, Base, Item Level, Implicits, моды).',
            },
            whyUpgrade: {
              type: Type.STRING,
              description:
                'Подробное сравнение с текущим предметом и какие проблемы билда закрывает эта вещь.',
            },
            craftingSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Пошаговый рецепт крафта (база, Essence/Harvest/Fossils, Eldritch, станок).',
            },
            tradeSearchFilters: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Какие фильтры выставить на pathofexile.com/trade, чтобы купить похожую вещь.',
            },
          },
          required: [
            'itemTitle',
            'slot',
            'estimatedCost',
            'pobCustomItem',
            'whyUpgrade',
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

  return JSON.parse(text) as CraftItemResult;
}

export async function streamBuildChat(
  build: ParsedBuild,
  messages: ChatMessage[],
  res: Response
): Promise<void> {
  const ai = getGenAIClient();
  const buildContext = buildContextForAI(build);

  const systemInstruction = `${POE_COACH_RULES}

Ниже полные данные активного билда игрока из Path of Building. Всегда используй их в ответах:
${buildContext}`;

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
