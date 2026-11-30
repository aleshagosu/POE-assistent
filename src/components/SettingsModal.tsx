import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  FolderOpen,
  KeyRound,
  Loader2,
  RefreshCw,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AiProvider,
  AppSettingsPublic,
  EconomyStatus,
  GameDataSyncStatus,
  GeminiTestResult,
  OllamaModelInfo,
  PoBEngineStatus,
} from '../types/pob';

interface SettingsModalProps {
  isOpen: boolean;
  settings: AppSettingsPublic | null;
  localDirExists: boolean;
  localFilesCount: number;
  gameDataStatus: GameDataSyncStatus | null;
  economyStatus: EconomyStatus | null;
  pobEngineStatus: PoBEngineStatus | null;
  checkingGameData: boolean;
  syncingPoBEngine: boolean;
  onSyncGameData: (force: boolean) => Promise<void>;
  onSyncPoBEngine: () => Promise<void>;
  onClose: () => void;
  onSettingsSaved: (updated: AppSettingsPublic) => void;
}

function formatBytesGb(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb.toFixed(1)} ГБ`;
}

export function SettingsModal({
  isOpen,
  settings,
  localDirExists,
  localFilesCount,
  gameDataStatus,
  economyStatus,
  pobEngineStatus,
  checkingGameData,
  syncingPoBEngine,
  onSyncGameData,
  onSyncPoBEngine,
  onClose,
  onSettingsSaved,
}: SettingsModalProps) {
  const [provider, setProvider] = useState<AiProvider>('gemini');
  const [geminiModel, setGeminiModel] = useState('gemini-4-hydrogen');
  const [ollamaUrl, setOllamaUrl] = useState('http://localhost:11434');
  const [ollamaModel, setOllamaModel] = useState('qwen2.5:14b');
  const [pobBuildsDir, setPobBuildsDir] = useState('');
  const [pobEngineDir, setPobEngineDir] = useState('');
  const [autoWatchBuilds, setAutoWatchBuilds] = useState(true);
  const [desktopKeyInput, setDesktopKeyInput] = useState('');
  const [poeSessIdInput, setPoeSessIdInput] = useState('');

  const [testingGemini, setTestingGemini] = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState<GeminiTestResult | null>(null);
  const [geminiModels, setGeminiModels] = useState<{ id: string; displayName: string }[]>([]);

  const [ollamaModels, setOllamaModels] = useState<OllamaModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [ollamaError, setOllamaError] = useState<string | null>(null);
  const [ollamaConnected, setOllamaConnected] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!isOpen || !settings) return;
    setProvider(settings.provider);
    setGeminiModel(settings.geminiModel || 'gemini-4-hydrogen');
    setOllamaUrl(settings.ollamaUrl);
    setOllamaModel(settings.ollamaModel);
    setPobBuildsDir(settings.pobBuildsDir);
    setPobEngineDir(settings.pobEngineDir || '');
    setAutoWatchBuilds(settings.autoWatchBuilds);
    setDesktopKeyInput('');
    setPoeSessIdInput('');
    setSaveError(null);
    setSavedNotice(false);
    setOllamaError(null);
    setGeminiTestResult(null);
  }, [isOpen, settings]);

  if (!isOpen || !settings) return null;

  const isElectron = Boolean(settings.isElectron || window.exileForgeDesktop?.isElectron);

  const handleTestGemini = async () => {
    setTestingGemini(true);
    setGeminiTestResult(null);
    try {
      const res = await fetch('/api/gemini/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          desktopGeminiApiKey: isElectron && desktopKeyInput.trim() ? desktopKeyInput.trim() : undefined,
          geminiModel,
        }),
      });
      const data = await res.json();
      const result = data.result as GeminiTestResult;
      setGeminiTestResult(result);
      if (Array.isArray(result.availableModels) && result.availableModels.length > 0) {
        setGeminiModels(result.availableModels);
      }
      if (result.ok && result.workingModel) {
        setGeminiModel(result.workingModel);
      }
    } catch (err) {
      setGeminiTestResult({
        ok: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'Ошибка проверки связи с Gemini.',
      });
    } finally {
      setTestingGemini(false);
    }
  };

  const handleFetchOllamaModels = async () => {
    setLoadingModels(true);
    setOllamaError(null);
    setOllamaConnected(false);
    try {
      const res = await fetch('/api/ollama/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ollamaUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Не удалось получить список моделей Ollama.');
      }
      const list = Array.isArray(data.models) ? (data.models as OllamaModelInfo[]) : [];
      setOllamaModels(list);
      setOllamaConnected(true);
      if (list.length > 0 && !list.some((m) => m.name === ollamaModel)) {
        setOllamaModel(list[0].name);
      }
    } catch (err) {
      setOllamaError(err instanceof Error ? err.message : 'Ошибка подключения к Ollama.');
      setOllamaModels([]);
    } finally {
      setLoadingModels(false);
    }
  };

  const handleBrowseFolder = async () => {
    if (!window.exileForgeDesktop?.selectBuildsFolder) return;
    const picked = await window.exileForgeDesktop.selectBuildsFolder();
    if (picked) {
      setPobBuildsDir(picked);
    }
  };

  const handleSave = async (opts?: { clearGemini?: boolean; clearPoeSessId?: boolean }) => {
    setSaving(true);
    setSaveError(null);
    setSavedNotice(false);
    try {
      const payload: Record<string, unknown> = {
        provider,
        geminiModel,
        ollamaUrl,
        ollamaModel,
        pobBuildsDir,
        pobEngineDir: pobEngineDir.trim(),
        autoWatchBuilds,
      };
      if (isElectron && opts?.clearGemini) {
        payload.clearDesktopGeminiKey = true;
      } else if (isElectron && desktopKeyInput.trim()) {
        payload.desktopGeminiApiKey = desktopKeyInput.trim();
      }

      if (opts?.clearPoeSessId) {
        payload.clearPoeSessId = true;
      } else if (poeSessIdInput.trim()) {
        payload.poeSessId = poeSessIdInput.trim();
      }

      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Не удалось сохранить настройки.');
      }
      setDesktopKeyInput('');
      setPoeSessIdInput('');
      onSettingsSaved(data.settings as AppSettingsPublic);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Ошибка сохранения настроек.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="w-full max-w-xl border border-[#283040] bg-[#11151D] rounded-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#202633] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 id="settings-modal-title" className="text-base font-semibold text-[#F2ECE0]">
              Настройки ExileForge
            </h2>
            <p className="text-xs text-[#8D95A6] mt-0.5">
              Движок ИИ и синхронизация с локальной папкой Path of Building
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть настройки"
            className="p-1.5 rounded-md text-[#8D95A6] hover:text-[#F2ECE0] hover:bg-[#1A202D] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6 overflow-y-auto">
          {/* AI Provider Section */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-[#EFE9DC]">1. Движок ИИ-советника</h3>
              <div className="inline-flex items-center p-1 bg-[#0B0D11] border border-[#222836] rounded-lg">
                <button
                  type="button"
                  onClick={() => setProvider('gemini')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    provider === 'gemini'
                      ? 'bg-[#202736] text-[#F2E9D8]'
                      : 'text-[#8F96A6] hover:text-[#D5D0C5]'
                  }`}
                >
                  Gemini API
                </button>
                <button
                  type="button"
                  onClick={() => setProvider('ollama')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    provider === 'ollama'
                      ? 'bg-[#202736] text-[#F2E9D8]'
                      : 'text-[#8F96A6] hover:text-[#D5D0C5]'
                  }`}
                >
                  Локальная Ollama
                </button>
              </div>
            </div>

            {provider === 'gemini' ? (
              <div className="border border-[#222836] bg-[#0D1017] rounded-lg p-4 space-y-3.5">
                <div className="text-xs text-[#A8AFBF] leading-relaxed">
                  Облачная модель Gemini обеспечивает лучшее знание уников, механик, тиров модов и крафта Path of Exile 1 без нагрузки на видеокарту во время игры.
                </div>

                {isElectron ? (
                  <div className="space-y-3 pt-2 border-t border-[#1E2430]">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#D4CFC4] font-medium">Ключ Gemini (локально в профиле Windows)</span>
                      <span
                        className={
                          settings.hasDesktopGeminiKey || settings.hasServerGeminiKey
                            ? 'text-[#6EE7B7]'
                            : 'text-[#EAB308]'
                        }
                      >
                        {settings.hasDesktopGeminiKey
                          ? 'Сохранён'
                          : settings.hasServerGeminiKey
                            ? 'Задан через .env'
                            : 'Не задан'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        value={desktopKeyInput}
                        onChange={(e) => setDesktopKeyInput(e.target.value)}
                        placeholder={
                          settings.hasDesktopGeminiKey
                            ? 'Введите новый ключ, чтобы заменить сохранённый...'
                            : 'Вставьте ключ Gemini API (AIza...)...'
                        }
                        autoComplete="off"
                        className="flex-1 rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54]"
                      />
                      {settings.hasDesktopGeminiKey && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSave({ clearGemini: true })}
                          title="Удалить сохранённый ключ"
                          className="p-2 rounded-lg border border-[#3A2426] bg-[#1D1214] text-[#E56B6B] hover:bg-[#2A1719] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {/* Model picker when available models are discovered or manually editable */}
                    <div className="space-y-1.5">
                      <label htmlFor="gemini-model" className="block text-xs text-[#949BAA]">
                        Модель Gemini (подбирается автоматически при проверке связи)
                      </label>
                      {geminiModels.length > 0 ? (
                        <select
                          id="gemini-model"
                          value={geminiModel}
                          onChange={(e) => setGeminiModel(e.target.value)}
                          className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
                        >
                          {!geminiModels.some((m) => m.id === geminiModel) && (
                            <option value={geminiModel}>{geminiModel}</option>
                          )}
                          {geminiModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.id}
                              {m.displayName && m.displayName !== m.id ? ` · ${m.displayName}` : ''}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id="gemini-model"
                          type="text"
                          value={geminiModel}
                          onChange={(e) => setGeminiModel(e.target.value)}
                          className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
                        />
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-[#8D95A6] pt-2 border-t border-[#1E2430]">
                    Статус: <span className="text-[#6EE7B7]">активен серверный доступ Gemini</span> (модель <span className="font-mono text-[#D5CFC2]">{geminiModel}</span>).
                  </div>
                )}

                {/* Connection Test Button + Diagnostic Output */}
                <div className="pt-2 border-t border-[#1E2430] space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] text-[#848B9B]">
                      Проверит ключ, регион и подберёт рабочую модель Gemini
                    </span>
                    <button
                      type="button"
                      disabled={testingGemini}
                      onClick={() => void handleTestGemini()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#2F3748] bg-[#161B25] hover:border-[#C89B54] text-xs font-medium text-[#E6E2D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {testingGemini ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C89B54]" />
                      ) : (
                        <Wifi className="w-3.5 h-3.5 text-[#C89B54]" />
                      )}
                      <span>{testingGemini ? 'Проверка...' : 'Проверить связь'}</span>
                    </button>
                  </div>

                  {geminiTestResult && (
                    <div
                      className={`p-3 rounded-lg border text-xs space-y-1 ${
                        geminiTestResult.ok
                          ? 'border-[#25543E] bg-[#102219] text-[#A2E8C4]'
                          : 'border-[#7F2D2D] bg-[#241214] text-[#F3B1B1]'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {geminiTestResult.ok ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#52D69A]" />
                        ) : (
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#E56B6B]" />
                        )}
                        <div className="space-y-1 min-w-0">
                          <div className="leading-relaxed">{geminiTestResult.message}</div>
                          {geminiTestResult.ok && (
                            <div className="text-[11px] font-mono tabular-nums text-[#7BC7A1]">
                              Ответ за {geminiTestResult.latencyMs} мс
                              {geminiTestResult.availableModels?.length
                                ? ` · Доступно моделей: ${geminiTestResult.availableModels.length} — нажмите «Сохранить»`
                                : ''}
                            </div>
                          )}
                          {!geminiTestResult.ok && geminiTestResult.rawDetail && (
                            <div className="text-[11px] font-mono text-[#D98E8E] break-all">
                              {geminiTestResult.rawDetail}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="border border-[#222836] bg-[#0D1017] rounded-lg p-4 space-y-3.5">
                <div className="text-xs text-[#A8AFBF] leading-relaxed">
                  Полностью автономный ИИ на твоём ПК через <span className="text-[#EFE9DC] font-medium">Ollama</span> (без интернета, VPN и API-ключей). Для PoE 1 лучше использовать модели от 14B (например, <span className="font-mono text-[#D9AD66]">qwen2.5:14b</span> или <span className="font-mono text-[#D9AD66]">gemma3:12b</span>).
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="ollama-url" className="block text-xs text-[#949BAA]">
                    Адрес локального сервера Ollama
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="ollama-url"
                      type="text"
                      value={ollamaUrl}
                      onChange={(e) => setOllamaUrl(e.target.value)}
                      placeholder="http://localhost:11434"
                      className="flex-1 rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
                    />
                    <button
                      type="button"
                      disabled={loadingModels}
                      onClick={() => void handleFetchOllamaModels()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#2F3748] bg-[#161B25] hover:border-[#C89B54] text-xs font-medium text-[#E6E2D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {loadingModels ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>Загрузить модели</span>
                    </button>
                  </div>
                </div>

                {ollamaError && (
                  <div className="flex items-start gap-2 text-xs text-[#F3B1B1] bg-[#241214] border border-[#7F2D2D] rounded-lg p-3">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#E56B6B]" />
                    <span>{ollamaError}</span>
                  </div>
                )}

                {ollamaConnected && (
                  <div className="text-xs text-[#6EE7B7]">
                    Подключено к Ollama · Найдено моделей: {ollamaModels.length}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="ollama-model" className="block text-xs text-[#949BAA]">
                    Выбранная модель Ollama
                  </label>
                  {ollamaModels.length > 0 ? (
                    <select
                      id="ollama-model"
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
                    >
                      {ollamaModels.map((m) => (
                        <option key={m.name} value={m.name}>
                          {m.name}
                          {m.parameterSize ? ` (${m.parameterSize})` : ''}
                          {m.sizeBytes ? ` · ${formatBytesGb(m.sizeBytes)}` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="ollama-model"
                      type="text"
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      placeholder="qwen2.5:14b"
                      className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
                    />
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Local PoB Builds Folder Section */}
          <section className="space-y-3.5 pt-4 border-t border-[#1E2430]">
            <h3 className="text-sm font-semibold text-[#EFE9DC]">
              2. Авто-чтение папки Path of Building
            </h3>

            <div className="space-y-1.5">
              <label htmlFor="pob-builds-dir" className="block text-xs text-[#949BAA]">
                Путь к папке Builds (.xml файлы билдов)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="pob-builds-dir"
                  type="text"
                  value={pobBuildsDir}
                  onChange={(e) => setPobBuildsDir(e.target.value)}
                  placeholder="C:\Users\...\Documents\Path of Building\Builds"
                  className="flex-1 rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
                />
                {window.exileForgeDesktop?.selectBuildsFolder && (
                  <button
                    type="button"
                    onClick={() => void handleBrowseFolder()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#2F3748] bg-[#161B25] hover:border-[#C89B54] text-xs font-medium text-[#E6E2D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#C89B54]" />
                    <span>Выбрать</span>
                  </button>
                )}
              </div>
              <div className="text-[11px] text-[#848B9B]">
                {localDirExists
                  ? `Папка подключена · Найдено .xml билдов: ${localFilesCount}`
                  : 'Папка по указанному пути не найдена на этой машине (активируется при запуске локально на твоём ПК).'}
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-[#D5CFC2] cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={autoWatchBuilds}
                onChange={(e) => setAutoWatchBuilds(e.target.checked)}
                className="w-4 h-4 rounded border-[#343D4F] bg-[#0B0D11] accent-[#C89B54]"
              />
              <span>Автоматически обновлять открытый билд после Ctrl+S в Path of Building</span>
            </label>
          </section>

          {/* PoE 1 Knowledge Base Section (PoB GitHub + RePoE) */}
          <section className="space-y-3.5 pt-4 border-t border-[#1E2430]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#EFE9DC] flex items-center gap-2">
                <Database className="w-4 h-4 text-[#C89B54]" />
                <span>3. База знаний PoE 1 (PoB GitHub + RePoE)</span>
              </h3>
              <button
                type="button"
                disabled={checkingGameData}
                onClick={() => void onSyncGameData(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2F3748] bg-[#161B25] hover:border-[#C89B54] text-xs font-medium text-[#E6E2D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {checkingGameData ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C89B54]" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-[#C89B54]" />
                )}
                <span>{checkingGameData ? 'Проверка...' : 'Проверить и обновить'}</span>
              </button>
            </div>

            <p className="text-[11px] text-[#8D95A6] leading-relaxed">
              При каждом запуске ExileForge автоматически сверяет версии дерева талантов на GitHub
              Path of Building и данных патча на RePoE, кэширует их локально и передаёт ИИ актуальные
              статы нодов, камней и крафта.
            </p>

            {gameDataStatus ? (
              <div className="space-y-2.5">
                <div
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                    gameDataStatus.overallStatus === 'error'
                      ? 'border-[#7F2D2D] bg-[#241214] text-[#F3B1B1]'
                      : gameDataStatus.overallStatus === 'cached_offline'
                        ? 'border-[#614A1E] bg-[#211A0E] text-[#F2D399]'
                        : 'border-[#25543E] bg-[#102219] text-[#A2E8C4]'
                  }`}
                >
                  {gameDataStatus.overallStatus === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#E56B6B]" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#52D69A]" />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <div className="leading-relaxed">{gameDataStatus.summaryMessage}</div>
                    <div className="text-[11px] font-mono tabular-nums opacity-80">
                      Проверено:{' '}
                      {new Date(gameDataStatus.checkedAt).toLocaleTimeString('ru-RU', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}{' '}
                      · {gameDataStatus.latencyMs} мс
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="border border-[#202634] bg-[#0D1017] rounded-lg p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#EFE9DC]">GitHub PoB (Дерево)</span>
                      <span className="font-mono text-[#D9AD66]">{gameDataStatus.pob.version}</span>
                    </div>
                    <div className="text-[11px] text-[#8E96A6]">
                      {gameDataStatus.pob.itemCountLabel}
                    </div>
                    {gameDataStatus.pob.cachedTreeVersions.length > 0 && (
                      <div className="text-[11px] text-[#6F788A] font-mono">
                        В кэше: {gameDataStatus.pob.cachedTreeVersions.join(', ')}
                      </div>
                    )}
                  </div>

                  <div className="border border-[#202634] bg-[#0D1017] rounded-lg p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#EFE9DC]">RePoE (Полная база крафта)</span>
                      <span className="font-mono text-[#D9AD66]">
                        {gameDataStatus.repoe.version}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#8E96A6]">
                      {gameDataStatus.repoe.itemCountLabel}
                    </div>
                    <div className="text-[11px] text-[#6F788A] font-mono leading-relaxed">
                      Станок: {gameDataStatus.repoe.benchOptionsCount} · Эссенций:{' '}
                      {gameDataStatus.repoe.essencesCount} · Камней:{' '}
                      {gameDataStatus.repoe.gemsCount} · Кластеры:{' '}
                      {gameDataStatus.repoe.clusterNotablesCount}
                    </div>
                  </div>
                </div>

                {economyStatus && (
                  <div className="border border-[#202634] bg-[#0D1017] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-medium text-[#EFE9DC]">
                        poe.ninja (Цены валюты · {economyStatus.league})
                      </div>
                      <div className="text-[11px] text-[#8E96A6]">
                        {economyStatus.ok
                          ? `1 Divine = ${economyStatus.divineChaosRate} Chaos · ${economyStatus.currencyCount} позиций (подставляется в Крафт)`
                          : economyStatus.summaryMessage}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] ${
                        economyStatus.ok ? 'text-[#6EE7B7]' : 'text-[#E56B6B]'
                      }`}
                    >
                      {economyStatus.ok ? 'OK' : 'Ошибка'}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-lg border border-[#222836] bg-[#0D1017] text-xs text-[#8D95A6] flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C89B54]" />
                <span>Идёт проверка актуальности баз GitHub PoB и RePoE...</span>
              </div>
            )}
          </section>

          {/* PoE Trade POESESSID Section */}
          <section className="space-y-3 pt-4 border-t border-[#1E2430]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#EFE9DC] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#C89B54]" />
                <span>4. Авторизация PoE Trade (POESESSID, опционально)</span>
              </h3>
              <span
                className={`text-xs ${
                  settings.hasPoeSessId ? 'text-[#6EE7B7]' : 'text-[#848B9B]'
                }`}
              >
                {settings.hasPoeSessId ? 'Сохранён локально' : 'Не задан'}
              </span>
            </div>

            <p className="text-[11px] text-[#8D95A6] leading-relaxed">
              Нужен только для загрузки живых лотов прямо внутри вкладки «Улучшения с рынка» в
              локальном <span className="font-mono text-[#D5CFC2]">ExileForge.exe</span> (включая
              режим Instant Buyout). Кнопка «Открыть на PoE Trade (с весами)» работает и без него.
              Хранится только на вашем ПК и отправляется исключительно на{' '}
              <span className="font-mono text-[#D5CFC2]">pathofexile.com</span>.
            </p>

            <div className="flex items-center gap-2">
              <input
                type="password"
                value={poeSessIdInput}
                onChange={(e) => setPoeSessIdInput(e.target.value)}
                placeholder={
                  settings.hasPoeSessId
                    ? 'Вставьте новый POESESSID, чтобы заменить сохранённый...'
                    : 'Вставьте cookie POESESSID с сайта pathofexile.com (F12 → Application → Cookies)...'
                }
                autoComplete="off"
                className="flex-1 rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54]"
              />
              {settings.hasPoeSessId && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave({ clearPoeSessId: true })}
                  title="Удалить сохранённый POESESSID"
                  className="p-2 rounded-lg border border-[#3A2426] bg-[#1D1214] text-[#E56B6B] hover:bg-[#2A1719] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </section>

          {/* Path of Building Calculation Engine Section */}
          <section className="space-y-3.5 pt-4 border-t border-[#1E2430]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#EFE9DC] flex items-center gap-2">
                <Cpu className="w-4 h-4 text-[#C89B54]" />
                <span>5. Движок расчётов Path of Building (GitHub + LuaJIT)</span>
              </h3>
              <button
                type="button"
                disabled={syncingPoBEngine}
                onClick={() => void onSyncPoBEngine()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2F3748] bg-[#161B25] hover:border-[#C89B54] disabled:opacity-50 text-xs font-medium text-[#E6E2D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {syncingPoBEngine ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C89B54]" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-[#C89B54]" />
                )}
                <span>{syncingPoBEngine ? 'Загрузка с GitHub...' : 'Скачать / Обновить PoB'}</span>
              </button>
            </div>

            <p className="text-[11px] text-[#8D95A6] leading-relaxed">
              Запускает настоящий расчётный движок{' '}
              <span className="font-mono text-[#D5CFC2]">PathOfBuildingCommunity/PathOfBuilding</span>{' '}
              (HeadlessWrapper + LuaJIT) для точного расчёта ΔDPS, ΔEHP, проверки капов резистов/маны,
              симуляции скрафченных и рыночных вещей, нодов дерева и экспорта обновлённого PoB-кода.
            </p>

            {pobEngineStatus ? (
              <div
                className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                  pobEngineStatus.available
                    ? 'border-[#25543E] bg-[#102219] text-[#A2E8C4]'
                    : 'border-[#614A1E] bg-[#211A0E] text-[#F2D399]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium">
                    {pobEngineStatus.available ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-[#52D69A]" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 text-[#EAB308]" />
                    )}
                    <span>
                      {pobEngineStatus.available
                        ? `Движок активен · PoB v${pobEngineStatus.pobVersion || '2.69'}`
                        : 'Движок PoB не запущен (используется быстрая эвристика)'}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] opacity-90 shrink-0">
                    {pobEngineStatus.running ? 'Worker: ON' : pobEngineStatus.available ? 'Готов' : 'OFF'}
                  </span>
                </div>

                <div className="text-[11px] font-mono opacity-85 space-y-0.5">
                  <div>
                    Источник:{' '}
                    {pobEngineStatus.pobSource === 'github_cache'
                      ? 'GitHub PathOfBuildingCommunity'
                      : pobEngineStatus.pobSource === 'local_install'
                        ? 'Локальный Path of Building'
                        : pobEngineStatus.pobSource === 'custom'
                          ? 'Пользовательская папка'
                          : 'Не найден'}
                    {pobEngineStatus.treeVersion ? ` · Tree ${pobEngineStatus.treeVersion}` : ''}
                    {pobEngineStatus.repoCommit ? ` (${pobEngineStatus.repoCommit})` : ''}
                  </div>
                  <div>
                    LuaJIT:{' '}
                    {pobEngineStatus.luajitPath
                      ? pobEngineStatus.luajitVersion || 'Найден'
                      : 'Не найден (на Windows поместите luajit.exe в PATH или pob-runtime/luajit.exe)'}
                  </div>
                  {pobEngineStatus.lastError && (
                    <div className="text-[#F3B1B1]">Детали: {pobEngineStatus.lastError}</div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-lg border border-[#222836] bg-[#0D1017] text-xs text-[#8D95A6] flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C89B54]" />
                <span>Проверка движка Path of Building...</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="pob-engine-dir" className="block text-xs text-[#949BAA]">
                Путь к установленному Path of Building (опционально — обычно находится сам или качается с GitHub)
              </label>
              <input
                id="pob-engine-dir"
                type="text"
                value={pobEngineDir}
                onChange={(e) => setPobEngineDir(e.target.value)}
                placeholder="Оставьте пустым для автопоиска или укажите, напр. C:\ProgramData\Path of Building"
                className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54]"
              />
            </div>
          </section>

          {saveError && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-lg border border-[#7F2D2D] bg-[#241214] text-xs text-[#F3B1B1]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#E56B6B]" />
              <span>{saveError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#202633] bg-[#0E1117] flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#6EE7B7]">
            {savedNotice && (
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                <span>Настройки сохранены</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-[#9DA5B4] hover:text-[#EFE9DC] transition-colors cursor-pointer"
            >
              Закрыть
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#C89B54] hover:bg-[#D8AD67] disabled:opacity-50 text-[#0E1014] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>Сохранить</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
