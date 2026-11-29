import { useEffect, useState } from 'react';
import {
  Activity,
  FilePlus2,
  Hammer,
  Layers,
  Menu,
  MessageSquare,
  Shield,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiAuditResult,
  ChatMessage,
  ParsedBuild,
  ParsedItem,
  SampleBuildMeta,
} from './types/pob';
import { formatDps, translateSlot } from './utils/formatters';
import { ImportView } from './components/ImportView';
import { OverviewTab } from './components/OverviewTab';
import { EquipmentTab } from './components/EquipmentTab';
import { SkillsTab } from './components/SkillsTab';
import { ConfigTreeTab } from './components/ConfigTreeTab';
import { CraftTab } from './components/CraftTab';
import { AdvisorChat } from './components/AdvisorChat';

type ActiveTab = 'overview' | 'equipment' | 'skills' | 'config' | 'craft';

const STORAGE_KEY = 'exileforge_poe1_builds_v1';

interface StoredBuildsPayload {
  builds: ParsedBuild[];
  activeBuildId: string | null;
}

function normalizeSavedBuild(build: ParsedBuild): ParsedBuild {
  const isCI = Boolean(
    build.isChaosInoculation ||
      Math.round(build.stats?.life ?? 0) === 1 ||
      (build.stats?.chaosRes ?? 0) >= 100
  );
  if (!isCI) return build;

  const filteredDiagnostics = (build.diagnostics || []).filter(
    (d) =>
      d.id !== 'negative-chaos-res' &&
      d.id !== 'low-chaos-res' &&
      d.id !== 'low-hp-pool' &&
      d.id !== 'medium-hp-pool'
  );

  return {
    ...build,
    isChaosInoculation: true,
    stats: {
      ...build.stats,
      chaosRes: 100,
    },
    diagnostics: filteredDiagnostics,
  };
}

function loadSavedBuilds(): StoredBuildsPayload {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { builds: [], activeBuildId: null };
    const parsed = JSON.parse(raw) as StoredBuildsPayload;
    if (!Array.isArray(parsed.builds)) return { builds: [], activeBuildId: null };
    const normalized = parsed.builds.slice(0, 12).map(normalizeSavedBuild);
    return {
      builds: normalized,
      activeBuildId: parsed.activeBuildId || normalized[0]?.id || null,
    };
  } catch {
    return { builds: [], activeBuildId: null };
  }
}

export default function App() {
  const [builds, setBuilds] = useState<ParsedBuild[]>(() => loadSavedBuilds().builds);
  const [activeBuildId, setActiveBuildId] = useState<string | null>(() => loadSavedBuilds().activeBuildId);
  const [showImport, setShowImport] = useState<boolean>(() => loadSavedBuilds().builds.length === 0);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [craftTargetSlot, setCraftTargetSlot] = useState<string>('Ring 2');
  const [samples, setSamples] = useState<SampleBuildMeta[]>([]);

  const [auditsByBuild, setAuditsByBuild] = useState<Record<string, AiAuditResult>>({});
  const [chatsByBuild, setChatsByBuild] = useState<Record<string, ChatMessage[]>>({});
  const [externalPrompt, setExternalPrompt] = useState<{ id: number; text: string } | null>(null);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);

  const activeBuild = builds.find((b) => b.id === activeBuildId) || builds[0] || null;

  useEffect(() => {
    fetch('/api/samples')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.samples)) setSamples(data.samples);
      })
      .catch(() => {
        // Non-blocking sample list fetch
      });
  }, []);

  useEffect(() => {
    try {
      const payload: StoredBuildsPayload = { builds: builds.slice(0, 12), activeBuildId };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
  }, [builds, activeBuildId]);

  const handleBuildLoaded = (newBuild: ParsedBuild) => {
    setBuilds((prev) => [newBuild, ...prev.slice(0, 11)]);
    setActiveBuildId(newBuild.id);
    setShowImport(false);
    setActiveTab('overview');
    setMobileMenuOpen(false);
  };

  const handleDeleteBuild = (id: string) => {
    setBuilds((prev) => {
      const remaining = prev.filter((b) => b.id !== id);
      if (activeBuildId === id) {
        setActiveBuildId(remaining[0]?.id || null);
        if (remaining.length === 0) setShowImport(true);
      }
      return remaining;
    });
  };

  const triggerChatQuestion = (text: string) => {
    setExternalPrompt({ id: Date.now(), text });
    setMobileChatOpen(true);
  };

  const handleJumpToCraft = (slot: string) => {
    setCraftTargetSlot(slot);
    setActiveTab('craft');
  };

  const handleDiscussItem = (item: ParsedItem) => {
    const mods = [
      ...item.implicits,
      ...item.fracturedMods,
      ...item.explicits,
      ...item.craftedMods,
    ].join('; ');
    triggerChatQuestion(
      `Разбери мой текущий предмет в слоте ${translateSlot(item.slot)} (${item.name} — ${item.baseType}, моды: ${mods}). Насколько он хорош сейчас, стоит ли его менять в первую очередь и какие моды искать на замену?`
    );
  };

  const navItems: { id: ActiveTab; label: string; icon: typeof Activity }[] = [
    { id: 'overview', label: 'Обзор и аудит', icon: Activity },
    { id: 'equipment', label: 'Экипировка', icon: Shield },
    { id: 'skills', label: 'Камни и связки', icon: Layers },
    { id: 'config', label: 'Дерево и Config', icon: SlidersHorizontal },
    { id: 'craft', label: 'Крафт под PoB', icon: Hammer },
  ];

  const currentChatMessages = activeBuild ? chatsByBuild[activeBuild.id] || [] : [];

  return (
    <div className="min-h-screen h-screen flex bg-[#0B0D11] text-[#E6E2D8] overflow-hidden">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/70 z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar (260px) */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[260px] shrink-0 bg-[#0F1219] border-r border-[#202633] flex flex-col transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-14 px-5 border-b border-[#202633] flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => {
              if (activeBuild) setShowImport(false);
              setActiveTab('overview');
            }}
            className="font-display text-2xl font-bold tracking-wide text-[#DFB977] whitespace-nowrap shrink-0 cursor-pointer"
          >
            ExileForge
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-[#8E95A5] hover:text-white cursor-pointer"
            aria-label="Закрыть меню"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-[#1C212D]">
          <button
            type="button"
            onClick={() => {
              setShowImport(true);
              setMobileMenuOpen(false);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#C89B54] hover:bg-[#D8AD67] text-[#0E1014] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>Загрузить билд PoB</span>
          </button>
        </div>

        {/* Navigation for Active Build */}
        {activeBuild && !showImport && (
          <nav className="p-3 space-y-1 border-b border-[#1C212D]" aria-label="Разделы билда">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[#1B2230] text-[#F3EAD8]'
                      : 'text-[#969EAE] hover:text-[#E6E2D8] hover:bg-[#151A24]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#C89B54]' : 'text-[#6F788A]'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Saved Builds Library */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <div className="px-2 text-[11px] font-medium text-[#757E90]">
            Загруженные билды ({builds.length})
          </div>

          {builds.length === 0 ? (
            <div className="px-2 py-2 text-xs text-[#6B7384] leading-relaxed">
              Импортируйте код PoB, ссылку pobb.in или выберите демо-билд.
            </div>
          ) : (
            <div className="space-y-1">
              {builds.map((b) => {
                const selected = !showImport && activeBuild?.id === b.id;
                return (
                  <div
                    key={b.id}
                    className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-lg transition-colors ${
                      selected
                        ? 'bg-[#181E2B] text-[#F4ECE0]'
                        : 'text-[#A2A9B8] hover:bg-[#141821] hover:text-[#E6E2D8]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveBuildId(b.id);
                        setShowImport(false);
                        setMobileMenuOpen(false);
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="text-xs font-medium truncate">{b.name}</div>
                      <div className="text-[11px] text-[#7A8294] font-mono tabular-nums mt-0.5 truncate">
                        Lv.{b.level} · {formatDps(b.stats.combinedDps)} DPS
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBuild(b.id)}
                      title="Удалить билд из списка"
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-[#788092] hover:text-[#E56B6B] transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Bar Contract: Breadcrumb on Left, Single Action on Right */}
        <header className="h-14 px-5 border-b border-[#202633] bg-[#0E1117] flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-[#9DA5B4] hover:text-white cursor-pointer"
              aria-label="Открыть навигацию"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-xs text-[#8E96A6] min-w-0 truncate">
              <span className="whitespace-nowrap shrink-0">PoE 1</span>
              <span aria-hidden="true">/</span>
              {showImport || !activeBuild ? (
                <span className="text-[#EFE9DC] font-medium truncate">Импорт Path of Building</span>
              ) : (
                <>
                  <span className="text-[#EFE9DC] font-medium truncate">{activeBuild.name}</span>
                  <span className="hidden sm:inline" aria-hidden="true">·</span>
                  <span className="hidden sm:inline font-mono tabular-nums text-[#B8B2A5] whitespace-nowrap shrink-0">
                    Lv.{activeBuild.level} {activeBuild.ascendancy}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeBuild && !showImport && (
              <button
                type="button"
                onClick={() => setMobileChatOpen((v) => !v)}
                className="xl:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2C3444] bg-[#161B25] text-xs font-medium text-[#E6E2D8] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#C89B54]" />
                <span>{mobileChatOpen ? 'Скрыть чат' : 'ИИ-советник'}</span>
              </button>
            )}

            {activeBuild && !showImport && (
              <button
                type="button"
                onClick={() => setActiveTab('craft')}
                className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#C89B54]/50 bg-[#1B1710] hover:bg-[#262015] text-xs font-medium text-[#F0D39A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Hammer className="w-3.5 h-3.5" />
                <span>Подобрать предмет в PoB</span>
              </button>
            )}
          </div>
        </header>

        {/* Body Viewport: Split Workspace (Inspector + Right AI Advisor) */}
        <div className="flex-1 flex min-h-0 overflow-hidden relative">
          <main className="flex-1 overflow-y-auto min-w-0">
            {showImport || !activeBuild ? (
              <ImportView
                samples={samples}
                onBuildLoaded={handleBuildLoaded}
                onCancel={activeBuild ? () => setShowImport(false) : undefined}
              />
            ) : (
              <div className="max-w-5xl mx-auto px-5 md:px-7 py-6 space-y-6">
                {/* Build Title Row */}
                <div className="flex flex-wrap items-baseline justify-between gap-3 pb-4 border-b border-[#1E2430]">
                  <div>
                    <h1 className="font-display text-2xl md:text-3xl font-bold text-[#F5EFE2]">
                      {activeBuild.name}
                    </h1>
                    <div className="mt-1 text-xs text-[#9198A8] flex flex-wrap items-center gap-2">
                      <span>{activeBuild.className} ({activeBuild.ascendancy})</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Уровень {activeBuild.level}</span>
                      <span aria-hidden="true">·</span>
                      <span>Основное умение: {activeBuild.mainSkillName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeBuild.source}</span>
                    </div>
                  </div>
                </div>

                {activeTab === 'overview' && (
                  <OverviewTab
                    build={activeBuild}
                    audit={auditsByBuild[activeBuild.id] || null}
                    onAuditUpdate={(audit) =>
                      setAuditsByBuild((prev) => ({ ...prev, [activeBuild.id]: audit }))
                    }
                    onJumpToCraft={handleJumpToCraft}
                  />
                )}

                {activeTab === 'equipment' && (
                  <EquipmentTab
                    build={activeBuild}
                    onUpgradeItem={(slot) => handleJumpToCraft(slot)}
                    onDiscussItem={handleDiscussItem}
                  />
                )}

                {activeTab === 'skills' && (
                  <SkillsTab build={activeBuild} onAskGemAdvice={triggerChatQuestion} />
                )}

                {activeTab === 'config' && (
                  <ConfigTreeTab build={activeBuild} onAskConfigAdvice={triggerChatQuestion} />
                )}

                {activeTab === 'craft' && (
                  <CraftTab build={activeBuild} initialSlot={craftTargetSlot} />
                )}
              </div>
            )}
          </main>

          {/* Persistent Right AI Advisor Pane (Desktop XL+, slide-over on smaller screens) */}
          {activeBuild && !showImport && (
            <aside
              className={`${
                mobileChatOpen
                  ? 'fixed inset-y-14 right-0 z-30 w-full max-w-[420px] shadow-2xl xl:static xl:shadow-none'
                  : 'hidden xl:block'
              } xl:w-[410px] 2xl:w-[440px] shrink-0 h-full`}
            >
              <AdvisorChat
                build={activeBuild}
                messages={currentChatMessages}
                onMessagesChange={(updater) =>
                  setChatsByBuild((prev) => ({
                    ...prev,
                    [activeBuild.id]: updater(prev[activeBuild.id] || []),
                  }))
                }
                externalPrompt={externalPrompt}
              />
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
