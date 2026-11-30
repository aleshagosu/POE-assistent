import type { Response } from 'express';
import type {
  AiAuditResult,
  ChatMessage,
  CraftItemResult,
  OllamaModelInfo,
  ParsedBuild,
} from '../src/types/pob.ts';
import { validateOllamaUrl } from './desktopConfig.ts';
import { getLivePricesContextForCrafting } from './economyService.ts';
import {
  getRePoECraftingContextForSlot,
  getRePoEGemContextForBuild,
} from './gameDataService.ts';
import { POE_COACH_RULES } from './geminiService.ts';
import { buildContextForAI, buildCraftContextForAI } from './pobParser.ts';
import {
  formatPastedReferenceForPrompt,
  parsePastedReferenceItem,
} from '../src/utils/pastedItemParser.ts';

interface OllamaTagEntry {
  name?: string;
  size?: number;
  modified_at?: string;
  details?: {
    parameter_size?: string;
  };
}

export async function listOllamaModels(rawUrl: string): Promise<OllamaModelInfo[]> {
  const origin = validateOllamaUrl(rawUrl);

  let response: globalThis.Response;
  try {
    response = await fetch(`${origin}/api/tags`, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new Error(
      `Не удалось подключиться к локальной Ollama по адресу ${origin}. Убедитесь, что Ollama запущена на ПК.`
    );
  }

  if (!response.ok) {
    throw new Error(`Ollama вернула ошибку HTTP ${response.status}.`);
  }

  const data = (await response.json()) as { models?: OllamaTagEntry[] };
  const models = Array.isArray(data.models) ? data.models : [];

  return models
    .filter((m) => typeof m.name === 'string' && m.name.trim().length > 0)
    .map((m) => ({
      name: String(m.name),
      sizeBytes: Number(m.size || 0),
      modifiedAt: m.modified_at,
      parameterSize: m.details?.parameter_size,
    }));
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

async function callOllamaJson(
  rawUrl: string,
  model: string,
  systemInstruction: string,
  userPrompt: string
): Promise<unknown> {
  const origin = validateOllamaUrl(rawUrl);

  let response: globalThis.Response;
  try {
    response = await fetch(`${origin}/api/chat`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(180000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
  } catch {
    throw new Error(
      `Нет связи с локальной Ollama (${origin}). Проверьте, что Ollama запущена и модель «${model}» скачана.`
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `Ошибка локальной Ollama (HTTP ${response.status}): ${errText.slice(0, 200) || 'проверьте имя модели.'}`
    );
  }

  const data = (await response.json()) as { message?: { content?: string } };
  const content = data?.message?.content || '';
  if (!content.trim()) {
    throw new Error('Локальная модель Ollama вернула пустой ответ.');
  }

  return JSON.parse(extractJsonObject(content));
}

export async function analyzeBuildWithOllama(
  build: ParsedBuild,
  budget: string,
  goal: string,
  ollamaUrl: string,
  model: string
): Promise<AiAuditResult> {
  const buildContext = buildContextForAI(build);
  const gemContext = getRePoEGemContextForBuild(build);
  const prompt = `${buildContext}
${gemContext ? `\n${gemContext}\n` : ''}
=== ЗАДАЧА ПОЛЬЗОВАТЕЛЯ ===
Бюджет: ${budget}
Целевой контент: ${goal}

НЕ советуй удалённые механики (обычные Awakened Support Gems удалены с 3.28, Scarabs удалены в 3.30 и заменены на Threads).
Верни СТРОГО валидный JSON-объект следующей структуры (все тексты на русском, кроме pobCustomItem на английском в формате PoB):
{
  "summary": "2-3 предложения о состоянии билда",
  "playstyleVerdict": "для какого контента готов и что мешает идти выше",
  "offenseAnalysis": "разбор урона",
  "defenseAnalysis": "разбор выживаемости",
  "upgrades": [
    {
      "priority": 1,
      "slot": "Слот",
      "title": "Название апгрейда",
      "estimatedBudget": "Цена в Chaos/Divine",
      "impactSummary": "Ожидаемый прирост",
      "explanation": "Почему это важно",
      "tradeSearchTips": ["фильтр 1", "фильтр 2"],
      "pobCustomItem": "Rarity: RARE\\nName\\nBase\\nImplicits: 0\\n..."
    }
  ],
  "gemAndConfigTips": ["совет 1", "совет 2"]
}`;

  const raw = (await callOllamaJson(
    ollamaUrl,
    model,
    POE_COACH_RULES,
    prompt
  )) as Partial<AiAuditResult>;

  return {
    summary: String(raw.summary || 'Аудит выполнен локальной моделью.'),
    playstyleVerdict: String(raw.playstyleVerdict || ''),
    offenseAnalysis: String(raw.offenseAnalysis || ''),
    defenseAnalysis: String(raw.defenseAnalysis || ''),
    upgrades: Array.isArray(raw.upgrades)
      ? raw.upgrades.map((u, idx) => ({
          priority: Number(u?.priority || idx + 1),
          slot: String(u?.slot || 'Экипировка'),
          title: String(u?.title || `Апгрейд #${idx + 1}`),
          estimatedBudget: String(u?.estimatedBudget || budget),
          impactSummary: String(u?.impactSummary || ''),
          explanation: String(u?.explanation || ''),
          tradeSearchTips: Array.isArray(u?.tradeSearchTips)
            ? u.tradeSearchTips.map((t) => String(t))
            : [],
          pobCustomItem: typeof u?.pobCustomItem === 'string' ? u.pobCustomItem : undefined,
        }))
      : [],
    gemAndConfigTips: Array.isArray(raw.gemAndConfigTips)
      ? raw.gemAndConfigTips.map((t) => String(t))
      : [],
  };
}

export async function craftPoBItemWithOllama(
  build: ParsedBuild,
  slot: string,
  budget: string,
  requirements: string,
  ollamaUrl: string,
  model: string
): Promise<CraftItemResult> {
  const buildContext = buildCraftContextForAI(build, slot);
  const currentItem =
    build.equipment.find((i) => i.slot === slot) ||
    build.flasks.find((i) => i.slot === slot) ||
    build.jewels.find((i) => i.slot === slot);

  const pastedRef = parsePastedReferenceItem(requirements);
  const repoeCraftHint = getRePoECraftingContextForSlot(
    slot,
    build,
    pastedRef?.baseType || currentItem?.baseType
  );
  const livePricesHint = getLivePricesContextForCrafting();
  const pastedRefBlock = pastedRef ? `\n${formatPastedReferenceForPrompt(pastedRef)}\n` : '';

  const prompt = `${buildContext}
${repoeCraftHint ? `\n${repoeCraftHint}\n` : ''}${livePricesHint ? `\n${livePricesHint}\n` : ''}${pastedRefBlock}
=== ЗАПРОС НА ПОДРОБНЫЙ КРАФТ ПРЕДМЕТА ДЛЯ POB ===
Целевой слот: ${slot}
Текущий предмет: ${currentItem ? `${currentItem.name} (${currentItem.baseType})` : 'Пусто'}
Бюджет: ${budget}
Пожелания: ${pastedRef ? (pastedRef.extraNotes || 'Скрафтить предмет именно со статами с вставленного образца') : (requirements || 'Максимально эффективный апгрейд')}

${pastedRef ? `ОБЯЗАТЕЛЬНО: Игрок вставил конкретный предмет-образец (${pastedRef.baseType}). Построй план крафта и pobCustomItem ИМЕННО под базу и ВСЕ нужные статы с этого образца!\n` : ''}РАСПИШИ КРАФТ МАКСИМАЛЬНО ПОДРОБНО НА РУССКОМ ЯЗЫКЕ (5–7 развёрнутых шагов), с указанием точной валюты, количества попыток и примерных шансов по весам RePoE!
ВАЖНО: ВСЕ текстовые поля JSON (baseRecommendation, overallSuccessOdds, detailedSteps, whyUpgrade, currencyShoppingList, craftingSteps, tradeSearchFilters) пиши СТРОГО НА РУССКОМ ЯЗЫКЕ. На английском — ТОЛЬКО поле pobCustomItem и сами игровые названия баз/валюты/модов PoE 1.
Верни СТРОГО валидный JSON:
{
  "itemTitle": "Название предмета и базы",
  "slot": "${slot}",
  "estimatedCost": "Итоговая оценка стоимости (диапазон в Chaos/Divine)",
  "baseRecommendation": "Точная база из RePoE, минимальный ilvl, нужен ли Fractured-мод и почему",
  "overallSuccessOdds": "Среднее количество попыток, на каком шаге главный рандом и риски",
  "pobCustomItem": "Rarity: RARE\\nName\\nBase\\nItem Level: 86\\nImplicits: 0\\n...",
  "whyUpgrade": "Подробно почему эта вещь лучше текущей",
  "currencyShoppingList": [
    { "currency": "Deafening Essence of ...", "quantity": "15–25 шт.", "estimatedCost": "~80–120 Chaos", "purpose": "Ролл базовых префиксов/суффиксов" }
  ],
  "detailedSteps": [
    {
      "stepNumber": 1,
      "title": "Заголовок шага",
      "instruction": "Подробная инструкция (3–5 предложений): что нажимать, какие моды и тиры ловить, какие слоты держать открытыми",
      "currencyNeeded": "Какая валюта и сколько нужно на этот шаг",
      "estimatedOdds": "Примерный шанс и число попыток по весам RePoE (~% / 1 из N)",
      "warningOrTip": "Что делать при неудаче (если забились префиксы/суффиксы)"
    }
  ],
  "craftingSteps": ["краткий шаг 1", "краткий шаг 2"],
  "tradeSearchFilters": ["фильтр 1", "фильтр 2"]
}`;

  const raw = (await callOllamaJson(
    ollamaUrl,
    model,
    POE_COACH_RULES,
    prompt
  )) as Partial<CraftItemResult>;

  return {
    itemTitle: String(raw.itemTitle || `Предмет для ${slot}`),
    slot: String(raw.slot || slot),
    estimatedCost: String(raw.estimatedCost || budget),
    baseRecommendation:
      typeof raw.baseRecommendation === 'string' ? raw.baseRecommendation : undefined,
    overallSuccessOdds:
      typeof raw.overallSuccessOdds === 'string' ? raw.overallSuccessOdds : undefined,
    pobCustomItem: String(raw.pobCustomItem || ''),
    whyUpgrade: String(raw.whyUpgrade || ''),
    currencyShoppingList: Array.isArray(raw.currencyShoppingList)
      ? raw.currencyShoppingList.map((c) => ({
          currency: String(c?.currency || ''),
          quantity: String(c?.quantity || ''),
          estimatedCost: String(c?.estimatedCost || ''),
          purpose: String(c?.purpose || ''),
        }))
      : undefined,
    detailedSteps: Array.isArray(raw.detailedSteps)
      ? raw.detailedSteps.map((s, idx) => ({
          stepNumber: Number(s?.stepNumber || idx + 1),
          title: String(s?.title || `Шаг ${idx + 1}`),
          instruction: String(s?.instruction || ''),
          currencyNeeded: String(s?.currencyNeeded || ''),
          estimatedOdds: String(s?.estimatedOdds || ''),
          warningOrTip: typeof s?.warningOrTip === 'string' ? s.warningOrTip : undefined,
        }))
      : undefined,
    craftingSteps: Array.isArray(raw.craftingSteps) ? raw.craftingSteps.map((s) => String(s)) : [],
    tradeSearchFilters: Array.isArray(raw.tradeSearchFilters)
      ? raw.tradeSearchFilters.map((f) => String(f))
      : [],
  };
}

export async function streamBuildChatWithOllama(
  build: ParsedBuild,
  messages: ChatMessage[],
  ollamaUrl: string,
  model: string,
  res: Response
): Promise<void> {
  const origin = validateOllamaUrl(ollamaUrl);
  const buildContext = buildContextForAI(build);
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const isCraftQuery = /крафт|скрафт|craft|essence|эссенц|фоссил|fossil|harvest|харвест|ilvl/i.test(
    lastUserMsg
  );
  const repoeCraftHint = isCraftQuery ? getRePoECraftingContextForSlot('Body Armour', build) : '';
  const gemContext = getRePoEGemContextForBuild(build);
  const livePricesHint = getLivePricesContextForCrafting();

  const systemInstruction = `${POE_COACH_RULES}

Ниже полные данные активного билда игрока из Path of Building и актуальной базы RePoE 3.30:
${buildContext}${gemContext ? `\n\n${gemContext}` : ''}${repoeCraftHint ? `\n\n${repoeCraftHint}` : ''}${livePricesHint ? `\n\n${livePricesHint}` : ''}`;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    const response = await fetch(`${origin}/api/chat`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(180000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: true,
        messages: [
          { role: 'system', content: systemInstruction },
          ...messages.slice(-14).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        ],
      }),
    });

    if (!response.ok || !response.body) {
      const errText = await response.text().catch(() => '');
      throw new Error(
        `Ollama вернула ошибку HTTP ${response.status}: ${errText.slice(0, 180) || 'проверьте выбранную модель.'}`
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        try {
          const parsed = JSON.parse(line) as { message?: { content?: string }; done?: boolean };
          if (parsed.message?.content) {
            res.write(`data: ${JSON.stringify({ chunk: parsed.message.content })}\n\n`);
          }
        } catch {
          // Skip malformed partial chunk
        }
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : `Не удалось подключиться к локальной Ollama (${origin}).`;
    res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
    res.end();
  }
}
