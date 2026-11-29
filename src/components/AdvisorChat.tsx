import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { ClipboardPaste, Loader2, Send, Trash2 } from 'lucide-react';
import type { ChatMessage, ParsedBuild } from '../types/pob';
import { PoBItemCard } from './PoBItemCard';

interface AdvisorChatProps {
  build: ParsedBuild;
  messages: ChatMessage[];
  onMessagesChange: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  externalPrompt?: { id: number; text: string } | null;
}

const QUICK_PROMPTS = [
  'Какие 3 главных слабых места у билда сейчас?',
  'Как поднять выживаемость на T16/T17 без потери урона?',
  'Подбери лучший апгрейд до 5 Divine и выдай предмет для PoB',
  'Какие фласки и крафты на них стоит улучшить?',
];

export function AdvisorChat({
  build,
  messages,
  onMessagesChange,
  externalPrompt,
}: AdvisorChatProps) {
  const [input, setInput] = useState('');
  const [showComparePaste, setShowComparePaste] = useState(false);
  const [pastedItem, setPastedItem] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastHandledExternalId = useRef<number>(0);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streaming]);

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || streaming) return;

    setError(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `a-${Date.now() + 1}`;
    const placeholderAssistant: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    onMessagesChange(() => [...nextHistory, placeholderAssistant]);
    setInput('');
    setStreaming(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ build, messages: nextHistory }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Ошибка ответа от ИИ-советника.');
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('Поток ответа недоступен.');
      }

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
          if (!line.startsWith('data:')) continue;
          const jsonText = line.slice(5).trim();
          if (!jsonText) continue;

          try {
            const parsed = JSON.parse(jsonText);
            if (parsed.error) {
              throw new Error(parsed.error);
            }
            if (parsed.chunk) {
              onMessagesChange((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: m.content + parsed.chunk } : m
                )
              );
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && !parseErr.message.includes('JSON')) {
              throw parseErr;
            }
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Сбой соединения с ИИ.';
      setError(msg);
      onMessagesChange((prev) => prev.filter((m) => !(m.id === assistantId && !m.content)));
    } finally {
      setStreaming(false);
    }
  };

  useEffect(() => {
    if (externalPrompt && externalPrompt.id !== lastHandledExternalId.current) {
      lastHandledExternalId.current = externalPrompt.id;
      void sendMessage(externalPrompt.text);
    }
  }, [externalPrompt]);

  const handleCompareSubmit = () => {
    if (!pastedItem.trim()) return;
    const prompt = `Сравни этот предмет (скопирован из PoE / Trade) с тем, что сейчас надето в моём билде. Стоит ли его брать, что я выиграю и что потеряю?\n\n\`\`\`pob\n${pastedItem.trim()}\n\`\`\``;
    setPastedItem('');
    setShowComparePaste(false);
    void sendMessage(prompt);
  };

  return (
    <div className="flex flex-col h-full bg-[#0E1117] border-l border-[#202633]">
      {/* Chat Header */}
      <div className="px-4 py-3.5 border-b border-[#202633] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[#F0EAE0] truncate">ИИ-советник по билду</h2>
          <div className="text-[11px] text-[#848B9B] truncate">
            Контекст: {build.ascendancy} Lv.{build.level} · {build.mainSkillName}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowComparePaste((v) => !v)}
            title="Вставить предмет из игры (Ctrl+C) для сравнения с текущим"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showComparePaste
                ? 'border-[#C89B54] bg-[#211C13] text-[#F0D39A]'
                : 'border-[#262D3B] bg-[#141821] text-[#A8AFBF] hover:text-[#E6E2D8]'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>Сравнить вещь</span>
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => onMessagesChange(() => [])}
              title="Очистить историю чата"
              className="p-1.5 rounded-md text-[#7C8496] hover:text-[#E56B6B] hover:bg-[#191E29] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Paste-item comparison drawer */}
      {showComparePaste && (
        <div className="p-3.5 border-b border-[#202633] bg-[#131720] space-y-2.5 shrink-0">
          <div className="text-xs text-[#D5CFC2] font-medium">
            Вставьте предмет из игры или Trade (Ctrl+C на предмете)
          </div>
          <textarea
            rows={4}
            value={pastedItem}
            onChange={(e) => setPastedItem(e.target.value)}
            placeholder="Rarity: Rare&#10;Gale Band&#10;Amethyst Ring&#10;..."
            className="w-full rounded-lg border border-[#293142] bg-[#0B0D11] px-3 py-2 font-mono text-[11px] text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54] resize-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowComparePaste(false)}
              className="px-3 py-1.5 text-xs text-[#9198A8] hover:text-[#E6E2D8] cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={!pastedItem.trim() || streaming}
              onClick={handleCompareSubmit}
              className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#C89B54] hover:bg-[#D8AD67] disabled:opacity-50 text-[#0E1014] cursor-pointer"
            >
              Сравнить с текущим
            </button>
          </div>
        </div>
      )}

      {/* Messages area */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 ? (
          <div className="space-y-4 pt-2">
            <p className="text-xs text-[#A3AABB] leading-relaxed">
              Я вижу все расчётные статы, экипировку, фласки, камни и Config вашего билда из Path of Building.
              Спросите про любой слот, бюджет апгрейда или попросите собрать предмет для вставки в PoB.
            </p>
            <div className="space-y-2">
              <div className="text-[11px] text-[#7D8596]">Быстрые вопросы:</div>
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={streaming}
                  onClick={() => void sendMessage(q)}
                  className="w-full text-left px-3.5 py-2.5 rounded-lg border border-[#232936] bg-[#131720] hover:border-[#C89B54]/60 text-xs text-[#D8D3C7] hover:text-[#F4EBD9] transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[95%] rounded-xl px-3.5 py-2.5 text-xs ${
                  msg.role === 'user'
                    ? 'bg-[#1D2330] border border-[#2C3548] text-[#EFE9DC]'
                    : 'bg-[#131720] border border-[#212734] text-[#D7D2C6] w-full'
                }`}
              >
                {msg.role === 'assistant' ? (
                  msg.content ? (
                    <div className="advisor-prose">
                      <ReactMarkdown
                        components={{
                          pre({ children }) {
                            return <>{children}</>;
                          },
                          code({ className, children }) {
                            const raw = String(children).replace(/\n$/, '');
                            const isPoBBlock =
                              className?.includes('language-pob') ||
                              (raw.includes('Rarity:') && raw.includes('\n'));
                            if (isPoBBlock) {
                              return (
                                <div className="my-3 not-prose">
                                  <PoBItemCard rawPoBText={raw} compact />
                                </div>
                              );
                            }
                            if (raw.includes('\n')) {
                              return (
                                <pre className="my-2 p-3 rounded-lg bg-[#0B0D11] border border-[#222836] overflow-x-auto font-mono text-[11px] text-[#C8C2B5]">
                                  <code>{raw}</code>
                                </pre>
                              );
                            }
                            return <code>{children}</code>;
                          },
                        }}
                      >
                        {msg.content}
                      </ReactMarkdown>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-[#949BAA] py-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C89B54]" />
                      <span>Анализирую билд...</span>
                    </div>
                  )
                ) : (
                  <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                )}
              </div>
            </div>
          ))
        )}

        {error && (
          <div className="p-3 rounded-lg border border-[#7F2D2D] bg-[#241214] text-xs text-[#F3B1B1]">
            {error}
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="p-3.5 border-t border-[#202633] bg-[#11151D] shrink-0"
      >
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder="Спросите про билд, вещь, камень или бюджет..."
            className="flex-1 rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 text-xs text-[#E6E2D8] placeholder:text-[#5E6678] focus:outline-none focus:border-[#C89B54] resize-none"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            aria-label="Отправить сообщение"
            className="p-2.5 rounded-lg bg-[#C89B54] hover:bg-[#D8AD67] disabled:opacity-45 text-[#0E1014] transition-colors shrink-0 cursor-pointer"
          >
            {streaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
      </form>
    </div>
  );
}
