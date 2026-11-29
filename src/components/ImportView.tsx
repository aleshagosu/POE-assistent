import { useRef, useState } from 'react';
import { AlertCircle, ArrowRight, FileCode2, Link2, Loader2, Upload } from 'lucide-react';
import type { ParsedBuild, SampleBuildMeta } from '../types/pob';

const HERO_BACKDROP_URL = '/src/assets/images/exile_forge_altar_1795899427078.jpg';

interface ImportViewProps {
  samples: SampleBuildMeta[];
  onBuildLoaded: (build: ParsedBuild) => void;
  onCancel?: () => void;
}

export function ImportView({ samples, onBuildLoaded, onCancel }: ImportViewProps) {
  const [mode, setMode] = useState<'code' | 'xml'>('code');
  const [inputCode, setInputCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportCode = async () => {
    const trimmed = inputCode.trim();
    if (!trimmed) {
      setError('Вставьте код экспорта из Path of Building или ссылку pobb.in.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const payload = /^https?:\/\//i.test(trimmed) ? { url: trimmed } : { code: trimmed };
      const res = await fetch('/api/pob/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Не удалось разобрать билд.');
      }
      onBuildLoaded(data.build as ParsedBuild);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки билда.');
    } finally {
      setLoading(false);
    }
  };

  const handleXmlFile = async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const xml = await file.text();
      const res = await fetch('/api/pob/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ xml, fileName: file.name }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Не удалось прочитать XML-файл.');
      }
      onBuildLoaded(data.build as ParsedBuild);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка чтения файла.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadSample = async (sampleId: string) => {
    setLoadingSampleId(sampleId);
    setError(null);
    try {
      const res = await fetch('/api/pob/sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sampleId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Не удалось загрузить демо-билд.');
      }
      onBuildLoaded(data.build as ParsedBuild);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки примера.');
    } finally {
      setLoadingSampleId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      {/* Hero Banner */}
      <section className="relative rounded-xl overflow-hidden border border-[#242A37] bg-[#12161E]">
        {!imgFailed ? (
          <img
            src={HERO_BACKDROP_URL}
            alt="Тёмная кузня и астролябия в стиле Path of Exile"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-56 md:h-64 object-cover object-center opacity-55"
          />
        ) : (
          <div className="w-full h-56 md:h-64 bg-gradient-to-br from-[#191D26] via-[#12151C] to-[#1D1710]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D11] via-[#0B0D11]/70 to-[#0B0D11]/25" />
        <div className="absolute inset-0 p-6 md:p-8 flex flex-col justify-end">
          <div className="text-xs text-[#C89B54] font-medium mb-2">
            Path of Exile 1 · Path of Building Community Fork
          </div>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#F5EFE2] tracking-tight max-w-2xl">
            Разбор билда, поиск слабых мест и подбор вещей для Path of Building
          </h1>
          <p className="text-sm text-[#B7B2A6] mt-2.5 max-w-2xl leading-relaxed">
            Загрузите экспорт-код PoB, ссылку pobb.in или локальный XML-файл. Приложение расшифрует статы,
            экипировку и связки камней, а ИИ-советник подберёт апгрейды в формате Create Custom.
          </p>
        </div>
      </section>

      {/* Main Import Panel + Instructions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 border border-[#232936] bg-[#12161E] rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center p-1 bg-[#0B0D11] border border-[#202633] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMode('code');
                    setError(null);
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mode === 'code'
                      ? 'bg-[#1D2330] text-[#F2E9D8]'
                      : 'text-[#8F96A6] hover:text-[#D5D0C5]'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Код PoB или pobb.in</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('xml');
                    setError(null);
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mode === 'xml'
                      ? 'bg-[#1D2330] text-[#F2E9D8]'
                      : 'text-[#8F96A6] hover:text-[#D5D0C5]'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>Файл .xml из PoB</span>
                </button>
              </div>

              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="text-xs text-[#9198A8] hover:text-[#E6E2D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Вернуться к текущему билду
                </button>
              )}
            </div>

            {mode === 'code' ? (
              <div className="space-y-3">
                <label htmlFor="pob-code-input" className="block text-sm font-medium text-[#DED8CA]">
                  Вставьте ссылку pobb.in / pastebin или длинный код экспорта PoB
                </label>
                <textarea
                  id="pob-code-input"
                  rows={5}
                  value={inputCode}
                  onChange={(e) => setInputCode(e.target.value)}
                  placeholder="https://pobb.in/... или eNrtW9tu2zgQ_RW... (Import/Export Build -> Generate -> Copy)"
                  className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3.5 py-3 font-mono text-xs text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54] transition-colors resize-none"
                />
                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-xs text-[#848B9B]">
                    Поддерживаются коды PoB Community Fork, pobb.in и pastebin.com
                  </span>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleImportCode}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C89B54] hover:bg-[#D8AD67] disabled:opacity-50 text-[#0E1014] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Расшифровка...</span>
                      </>
                    ) : (
                      <>
                        <span>Загрузить билд</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xml,text/xml,application/xml"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleXmlFile(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleXmlFile(file);
                  }}
                  className="w-full border border-dashed border-[#343D4F] hover:border-[#C89B54] bg-[#0B0D11] rounded-xl p-8 flex flex-col items-center justify-center text-center transition-colors cursor-pointer"
                >
                  {loading ? (
                    <Loader2 className="w-7 h-7 text-[#C89B54] animate-spin mb-3" />
                  ) : (
                    <Upload className="w-7 h-7 text-[#C89B54] mb-3" />
                  )}
                  <span className="text-sm font-medium text-[#E6E2D8]">
                    Выберите или перетащите .xml файл билда
                  </span>
                  <span className="text-xs text-[#848B9B] mt-1.5 font-mono">
                    Documents\Path of Building\Builds\YourBuild.xml
                  </span>
                </button>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-lg border border-[#7F2D2D] bg-[#241214] text-xs text-[#F3B1B1]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#E56B6B]" />
                <span>{error}</span>
              </div>
            )}
          </div>
        </div>

        {/* How to export from PoB */}
        <aside className="lg:col-span-4 border border-[#232936] bg-[#12161E] rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-[#F0EAE0] mb-3">Как экспортировать билд из PoB</h2>
            <ol className="space-y-3 text-xs text-[#A8AFBF] leading-relaxed">
              <li className="flex gap-2.5">
                <span className="font-mono text-[#C89B54] shrink-0">01.</span>
                <span>Откройте свой билд в Path of Building и перейдите на вкладку <strong className="text-[#E6E2D8]">Import/Export Build</strong>.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono text-[#C89B54] shrink-0">02.</span>
                <span>В блоке Build Sharing нажмите <strong className="text-[#E6E2D8]">Generate</strong>, затем <strong className="text-[#E6E2D8]">Copy</strong> (или Share → pobb.in).</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono text-[#C89B54] shrink-0">03.</span>
                <span>Вставьте код сюда — мы автоматически разберём все предметы, камни и расчётные статы.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono text-[#C89B54] shrink-0">04.</span>
                <span>Предложенные ИИ вещи копируются в один клик и вставляются обратно в PoB через <strong className="text-[#E6E2D8]">Items → Create Custom</strong>.</span>
              </li>
            </ol>
          </div>

          <div className="pt-4 border-t border-[#1E2430] text-[12px] text-[#848B9B]">
            Поддерживаются все расчёты PoE 1 (DPS, EHP, Max Hit, Spell Suppression, резисты, фласки и джевелы).
          </div>
        </aside>
      </div>

      {/* Demo Builds Section */}
      {samples.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-base font-semibold text-[#EFE9DC]">Попробовать на готовом PoE 1 билде</h2>
            <span className="text-xs text-[#848B9B]">Реальный XML Path of Building</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {samples.map((sample) => (
              <div
                key={sample.id}
                className="border border-[#232936] bg-[#12161E] hover:border-[#394358] rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors"
              >
                <div className="space-y-1.5">
                  <div className="text-xs text-[#9A9589] flex items-center gap-2">
                    <span className="text-[#C89B54] font-medium">{sample.ascendancy}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Уровень {sample.level}</span>
                    <span aria-hidden="true">·</span>
                    <span>{sample.archetype}</span>
                  </div>
                  <h3 className="text-base font-semibold text-[#F2ECE0]">{sample.title}</h3>
                  <p className="text-xs text-[#A3AABB] leading-relaxed">{sample.summary}</p>
                </div>

                <div>
                  <button
                    type="button"
                    disabled={loadingSampleId !== null}
                    onClick={() => handleLoadSample(sample.id)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#2F3748] bg-[#171C26] hover:border-[#C89B54] hover:text-[#F0D39A] text-xs font-medium text-[#E6E2D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {loadingSampleId === sample.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Загрузка...</span>
                      </>
                    ) : (
                      <>
                        <span>Открыть демо-билд</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
