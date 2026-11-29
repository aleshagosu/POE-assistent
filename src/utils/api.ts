/**
 * Safe API response helpers so HTML gateway/timeout pages (502/504/413)
 * never surface as cryptic `Unexpected token '<', "<!doctype "... is not valid JSON`.
 */

function describeHtmlError(status: number, fallbackError: string): string {
  if (status === 504 || status === 408) {
    return 'Сервер не успел завершить расчёт вовремя (тайм-аут шлюза HTTP 504). Попробуйте нажать кнопку ещё раз.';
  }
  if (status === 502 || status === 503) {
    return `Сервер временно недоступен или перезапускается (HTTP ${status}). Повторите попытку через пару секунд.`;
  }
  if (status === 413) {
    return 'Данные билда оказались слишком большими для одного запроса (HTTP 413).';
  }
  if (status === 404) {
    return 'API-маршрут не найден (HTTP 404). Перезапустите сервер или пересоберите приложение.';
  }
  return `${fallbackError} (сервер вернул HTML вместо JSON, HTTP ${status}).`;
}

export async function parseJsonSafely<T>(res: Response, fallbackError: string): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`${fallbackError} (пустой ответ, HTTP ${res.status}).`);
    }
    throw new Error(`${fallbackError} (сервер вернул пустой ответ).`);
  }

  if (trimmed.startsWith('<') || /^<!doctype/i.test(trimmed)) {
    throw new Error(describeHtmlError(res.status, fallbackError));
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error(`${fallbackError} (некорректный ответ сервера, HTTP ${res.status}).`);
  }

  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `${fallbackError} (HTTP ${res.status}).`;
    throw new Error(errMsg);
  }

  return parsed as T;
}

/**
 * Posts to an AI endpoint requesting SSE keepalive streaming (preventing proxy 504 timeouts),
 * while gracefully falling back to standard JSON responses.
 */
export async function postAiWithKeepalive<T>(
  url: string,
  payload: unknown,
  fallbackError: string
): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
    },
    body: JSON.stringify(payload),
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  if (!contentType.includes('text/event-stream')) {
    return parseJsonSafely<T>(res, fallbackError);
  }

  if (!res.body) {
    throw new Error(`${fallbackError} (поток ответа недоступен).`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let lastPayload: Record<string, unknown> | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';

    for (const rawEvent of events) {
      for (const line of rawEvent.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':')) continue;
        if (trimmed.startsWith('data:')) {
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
            if (typeof parsed.error === 'string' && parsed.error) {
              throw new Error(parsed.error);
            }
            lastPayload = parsed;
          } catch (err) {
            if (err instanceof Error && !err.message.includes('JSON')) {
              throw err;
            }
          }
        }
      }
    }
  }

  // Handle any trailing event without final double newline
  if (buffer.trim()) {
    for (const line of buffer.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.startsWith('data:')) {
        const jsonStr = trimmed.slice(5).trim();
        if (jsonStr) {
          const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
          if (typeof parsed.error === 'string' && parsed.error) {
            throw new Error(parsed.error);
          }
          lastPayload = parsed;
        }
      }
    }
  }

  if (!lastPayload) {
    throw new Error(`${fallbackError} (соединение прервалось до получения результата).`);
  }

  return lastPayload as T;
}
