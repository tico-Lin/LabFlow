// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useState } from 'react';
import {
  AgentSuggestionItem,
  HomeCardKind,
  HomeCommentItem,
  HomeInteractionMetrics,
  PeerPiRequestItem,
  SelfTaskItem,
  WorkspaceToolId,
} from '../engines/homeLayoutEngine';
import { BloodlineState } from '../engines/corePlatformEngine';
import {
  HomeContextPreset,
  loadPreferences,
  savePreferences,
  subscribePreferences,
} from '../engines/preferencesEngine';
import {
  formatFileSize,
  LabVaultFile,
  listVaultFiles,
  subscribeVault,
} from '../engines/labFileVault';
import {
  applyDomainPack,
  saveEnabledApps,
} from '../engines/appRegistryEngine';
import { useI18n } from '../i18n/I18nContext';
import type { TranslationKey } from '../i18n/i18nEngine';

export interface HomeCardDimensions {
  widthPx: number;
  minHeightPx: number;
}

interface PersonalTodoItem {
  id: string;
  title: string;
  tag: string;
  done: boolean;
  createdAt: string;
}

type OnboardingPackKey = 'course' | 'materials_chem' | 'bio_stats' | 'engineering' | 'all_installed';

const TODO_STORAGE_KEY = 'labflow.v17.personalTodos';
export const ONBOARDING_STORAGE_KEY = 'labflow.v1.onboarded';
export const ONBOARDING_RESET_EVENT = 'labflow:onboarding-reset';

const DEFAULT_TODOS: PersonalTodoItem[] = [];

function loadPersonalTodos(): PersonalTodoItem[] {
  if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_TODOS;
  try {
    const raw = window.localStorage.getItem(TODO_STORAGE_KEY);
    if (!raw) return DEFAULT_TODOS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_TODOS;
  } catch {
    return DEFAULT_TODOS;
  }
}

function savePersonalTodos(items: PersonalTodoItem[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(TODO_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function isOnboardingDismissed(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

interface QuickStudioCard {
  id: string;
  titleKey: TranslationKey;
  badge: string;
  action: 'studio' | 'starmap' | 'files';
  toolId?: WorkspaceToolId;
}

const PRESET_STUDIO_CARDS: Record<HomeContextPreset, QuickStudioCard[]> = {
  course: [
    { id: 'qc-notes', titleKey: 'mdi.tools.eln_lims.title', badge: 'MD', action: 'studio', toolId: 'eln_lims' },
    { id: 'qc-star', titleKey: 'nav.pageDerivation', badge: 'MAP', action: 'starmap' },
    { id: 'qc-doc', titleKey: 'mdi.tools.word_docs.title', badge: 'DOC', action: 'studio', toolId: 'word_docs' },
    { id: 'qc-sheet', titleKey: 'mdi.tools.spreadsheet.title', badge: 'GRID', action: 'studio', toolId: 'spreadsheet' },
    { id: 'qc-slides', titleKey: 'mdi.tools.slides_poster.title', badge: '16:9', action: 'studio', toolId: 'slides_poster' },
    { id: 'qc-files', titleKey: 'nav.pageFiles', badge: 'FS', action: 'files' },
  ],
  research: [
    { id: 'qr-bench', titleKey: 'mdi.tools.workbench.title', badge: 'SPEC', action: 'studio', toolId: 'workbench' },
    { id: 'qr-sheet', titleKey: 'mdi.tools.spreadsheet.title', badge: 'DATA', action: 'studio', toolId: 'spreadsheet' },
    { id: 'qr-graph', titleKey: 'mdi.tools.graph_studio.title', badge: 'PLOT', action: 'studio', toolId: 'graph_studio' },
    { id: 'qr-chem', titleKey: 'mdi.tools.chem_sketch.title', badge: 'MOL', action: 'studio', toolId: 'chem_sketch' },
    { id: 'qr-img', titleKey: 'mdi.tools.image_editor.title', badge: 'SEM', action: 'studio', toolId: 'image_editor' },
    { id: 'qr-tex', titleKey: 'mdi.tools.manuscripts.title', badge: 'TeX', action: 'studio', toolId: 'manuscripts' },
  ],
  engineering: [
    { id: 'qe-cad', titleKey: 'mdi.tools.cad_studio.title', badge: '3D', action: 'studio', toolId: 'cad_studio' },
    { id: 'qe-photo', titleKey: 'mdi.tools.photo_studio.title', badge: 'IMG', action: 'studio', toolId: 'photo_studio' },
    { id: 'qe-video', titleKey: 'mdi.tools.video_director.title', badge: 'VID', action: 'studio', toolId: 'video_director' },
    { id: 'qe-code', titleKey: 'mdi.tools.code_studio.title', badge: 'PY', action: 'studio', toolId: 'code_studio' },
    { id: 'qe-graph', titleKey: 'mdi.tools.graph_studio.title', badge: 'PLOT', action: 'studio', toolId: 'graph_studio' },
    { id: 'qe-files', titleKey: 'nav.pageFiles', badge: 'FS', action: 'files' },
  ],
};

interface HomePortalViewProps {
  metrics: HomeInteractionMetrics;
  selfTasks: SelfTaskItem[];
  onAddSelfTask: (title: string, targetTool: WorkspaceToolId) => void;
  onToggleSelfTask: (id: string) => void;
  peerRequests: PeerPiRequestItem[];
  onToggleResolveRequest: (id: string) => void;
  onReplyRequest: (id: string, replyText: string) => void;
  agentSuggestions: AgentSuggestionItem[];
  onUpdateAgentStatus: (id: string, status: AgentSuggestionItem['status']) => void;
  comments: HomeCommentItem[];
  onAddComment: (body: string) => void;
  cardSizes: Partial<Record<HomeCardKind, HomeCardDimensions>>;
  onResizeCard: (id: HomeCardKind, dims: HomeCardDimensions) => void;
  bloodlineState: BloodlineState | null;
  onCreateFirstExperiment: (title?: string) => void;
  onOpenToolInWorkspace: (tool: WorkspaceToolId, focusNodeId?: string) => void;
  onOpenDerivationPage: () => void;
  onOpenVaultFile?: (file: LabVaultFile) => void;
  onOpenFileManager?: () => void;
  onOpenCloudSync?: () => void;
  onOpenSettings?: () => void;
}

export const HomePortalView: React.FC<HomePortalViewProps> = ({
  onCreateFirstExperiment,
  onOpenToolInWorkspace,
  onOpenDerivationPage,
  onOpenVaultFile,
  onOpenFileManager,
  onOpenCloudSync,
  onOpenSettings,
}) => {
  const { t } = useI18n();
  const [newExpTitle, setNewExpTitle] = useState('');
  const [preset, setPreset] = useState<HomeContextPreset>(
    () => loadPreferences().general.homePreset
  );
  const [vaultFiles, setVaultFiles] = useState<LabVaultFile[]>(() => listVaultFiles());
  const [todos, setTodos] = useState<PersonalTodoItem[]>(() => loadPersonalTodos());
  const [todoDraft, setTodoDraft] = useState('');
  const [todoTagDraft, setTodoTagDraft] = useState('');
  const [todoFilter, setTodoFilter] = useState<'all' | 'active' | 'done'>('all');
  const [onboardingHidden, setOnboardingHidden] = useState<boolean>(() => isOnboardingDismissed());
  const [selectedPack, setSelectedPack] = useState<OnboardingPackKey>('all_installed');
  const [onboardingNotice, setOnboardingNotice] = useState<string | null>(null);

  useEffect(() => {
    setVaultFiles(listVaultFiles());
    const unsubVault = subscribeVault(setVaultFiles);
    const unsubPref = subscribePreferences((prefs) => {
      setPreset(prefs.general.homePreset);
    });
    const onResetOnboarding = () => {
      setOnboardingHidden(false);
    };
    window.addEventListener(ONBOARDING_RESET_EVENT, onResetOnboarding);
    return () => {
      unsubVault();
      unsubPref();
      window.removeEventListener(ONBOARDING_RESET_EVENT, onResetOnboarding);
    };
  }, []);

  const handleSelectPreset = (next: HomeContextPreset) => {
    setPreset(next);
    const current = loadPreferences();
    savePreferences({
      ...current,
      general: {
        ...current.general,
        homePreset: next,
      },
    });
  };

  const handlePickOnboardingPack = (pack: OnboardingPackKey, label: string) => {
    setSelectedPack(pack);
    if (pack === 'course') {
      saveEnabledApps(['eln_lims', 'word_docs', 'spreadsheet', 'slides_poster', 'starmap', 'graph_studio']);
      handleSelectPreset('course');
    } else if (pack === 'materials_chem') {
      applyDomainPack('materials_chem');
      handleSelectPreset('research');
    } else if (pack === 'bio_stats') {
      applyDomainPack('bio_stats');
      handleSelectPreset('research');
    } else if (pack === 'engineering') {
      applyDomainPack('engineering');
      handleSelectPreset('engineering');
    } else {
      applyDomainPack('all_installed');
    }
    setOnboardingNotice(t('v19.onboardingAppliedToast', { pack: label }));
  };

  const handleDismissOnboarding = () => {
    setOnboardingHidden(true);
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const recentVaultFiles = useMemo(() => {
    return [...vaultFiles]
      .sort((a, b) => {
        const ta = new Date(a.updatedAt ?? a.addedAt).getTime();
        const tb = new Date(b.updatedAt ?? b.addedAt).getTime();
        return tb - ta;
      })
      .slice(0, 8);
  }, [vaultFiles]);

  const handleAddTodo = () => {
    const title = todoDraft.trim();
    if (!title) return;
    const nextItem: PersonalTodoItem = {
      id: `todo-${Date.now().toString(36)}`,
      title,
      tag: todoTagDraft.trim() || 'Study',
      done: false,
      createdAt: new Date().toISOString(),
    };
    const nextList = [nextItem, ...todos];
    setTodos(nextList);
    savePersonalTodos(nextList);
    setTodoDraft('');
    setTodoTagDraft('');
  };

  const handleToggleTodo = (id: string) => {
    const nextList = todos.map((item) =>
      item.id === id ? { ...item, done: !item.done } : item
    );
    setTodos(nextList);
    savePersonalTodos(nextList);
  };

  const handleDeleteTodo = (id: string) => {
    const nextList = todos.filter((item) => item.id !== id);
    setTodos(nextList);
    savePersonalTodos(nextList);
  };

  const filteredTodos = useMemo(() => {
    if (todoFilter === 'active') return todos.filter((x) => !x.done);
    if (todoFilter === 'done') return todos.filter((x) => x.done);
    return todos;
  }, [todos, todoFilter]);

  const doneCount = todos.filter((x) => x.done).length;
  const activeQuickCards = PRESET_STUDIO_CARDS[preset];

  return (
    <div data-testid="home-portal-view" className="mx-auto max-w-[1440px] space-y-5 py-3 sm:py-5">
      {/* Non-blocking, one-click dismissible First-Run Domain Pack Quick-Onboarding Card (div, not section) */}
      {!onboardingHidden && (
        <div
          data-testid="home-onboarding-card"
          className="border border-blue-200/90 bg-white px-5 py-3.5 shadow-xs dark:border-cyan-900/70 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-bold tracking-tight text-slate-900 dark:text-white">
                {t('v19.onboardingTitle')}
              </div>
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                {t('v19.onboardingSubtitle')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onOpenCloudSync && (
                <button
                  type="button"
                  onClick={onOpenCloudSync}
                  className="border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {t('v19.onboardingConnectCloud')}
                </button>
              )}
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {t('v19.onboardingConfigKeys')}
                </button>
              )}
              <button
                type="button"
                data-testid="home-onboarding-dismiss-btn"
                onClick={handleDismissOnboarding}
                className="bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap dark:bg-cyan-600 dark:hover:bg-cyan-500"
              >
                {t('v19.onboardingDismiss')}
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'course', label: t('v19.onboardingPackCourse') },
                { id: 'materials_chem', label: t('v19.onboardingPackMaterials') },
                { id: 'bio_stats', label: t('v19.onboardingPackBio') },
                { id: 'engineering', label: t('v19.onboardingPackEng') },
                { id: 'all_installed', label: t('v19.onboardingPackAll') },
              ] as { id: OnboardingPackKey; label: string }[]
            ).map((pack) => (
              <button
                key={pack.id}
                type="button"
                data-testid={`home-onboarding-pack-${pack.id}`}
                onClick={() => handlePickOnboardingPack(pack.id, pack.label)}
                className={`border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  selectedPack === pack.id
                    ? 'border-blue-600 bg-blue-50 text-blue-900 dark:border-cyan-400 dark:bg-cyan-950/60 dark:text-cyan-200'
                    : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-blue-400 hover:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                }`}
              >
                {pack.label}
              </button>
            ))}
            {onboardingNotice && (
              <span
                data-testid="home-onboarding-toast"
                className="ml-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
              >
                {onboardingNotice}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Section 1: Greeting, Quick Launcher (first section input[type=text] preserved for E2E) & Context Preset Switcher */}
      <section className="space-y-5 border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
              {t('home.greetingTitle')}
            </h1>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {t('home.greetingSubtitle')}
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:min-w-[400px]">
            <div className="flex gap-2">
              <input
                type="text"
                value={newExpTitle}
                onChange={(e) => setNewExpTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onCreateFirstExperiment(newExpTitle.trim() || undefined);
                    setNewExpTitle('');
                  }
                }}
                placeholder={t('home.newExpPlaceholder')}
                className="min-w-0 flex-1 border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                data-testid="home-new-experiment-btn"
                onClick={() => {
                  onCreateFirstExperiment(newExpTitle.trim() || undefined);
                  setNewExpTitle('');
                }}
                className="shrink-0 whitespace-nowrap bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500"
              >
                {t('home.newExpButton')}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-4 text-xs">
              <button
                type="button"
                onClick={() => onOpenToolInWorkspace('eln_lims')}
                className="font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              >
                {t('home.openElnLog')}
              </button>
              <button
                type="button"
                data-testid="home-open-starmap-btn"
                onClick={onOpenDerivationPage}
                className="font-medium text-slate-700 hover:text-slate-900 hover:underline dark:text-slate-300 dark:hover:text-white"
              >
                {t('home.openStarMap')}
              </button>
              <button
                type="button"
                data-testid="home-enter-workspace-btn"
                onClick={() => onOpenToolInWorkspace('workbench')}
                className="font-semibold text-blue-700 hover:underline dark:text-cyan-300"
              >
                {t('home.enterWorkspace')}
              </button>
            </div>
          </div>
        </div>

        {/* 3-Context Preset Switcher + Dynamic Quick-Launch Studio Cards */}
        <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('home.quickToolsTitle')}
            </span>
            <div
              role="tablist"
              aria-label={t('home.presetLabel')}
              className="inline-flex border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950"
            >
              {(
                [
                  { id: 'course', label: t('home.presetCourse') },
                  { id: 'research', label: t('home.presetResearch') },
                  { id: 'engineering', label: t('home.presetEngineering') },
                ] as { id: HomeContextPreset; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={preset === item.id}
                  data-testid={`home-preset-${item.id}`}
                  onClick={() => handleSelectPreset(item.id)}
                  className={`px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    preset === item.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div
            data-testid="home-quick-tools-grid"
            className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6"
          >
            {activeQuickCards.map((card) => (
              <button
                key={card.id}
                type="button"
                data-testid={`home-quick-card-${card.id}`}
                onClick={() => {
                  if (card.action === 'starmap') {
                    onOpenDerivationPage();
                  } else if (card.action === 'files') {
                    onOpenFileManager?.();
                  } else if (card.toolId) {
                    onOpenToolInWorkspace(card.toolId);
                  }
                }}
                className="flex items-center justify-between gap-2 border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-left transition-colors hover:border-blue-500 hover:bg-white dark:border-slate-800 dark:bg-slate-950 dark:hover:border-cyan-500 dark:hover:bg-slate-900"
              >
                <span className="min-w-0 truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {t(card.titleKey)}
                </span>
                <span className="shrink-0 font-mono text-[10px] font-bold text-slate-400 dark:text-slate-500">
                  {card.badge}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Section 2: Symmetric 2-Column Workspace Briefing (Real Disk Files + Personal Study & Research Todo List) */}
      <section
        aria-label={t('home.briefingAria')}
        className="grid grid-cols-1 gap-5 lg:grid-cols-2"
      >
        {/* Left Column: Real Recent Workspace Files from LabFileVault (data/workspace/) */}
        <article
          data-testid="home-real-recent-files"
          className="flex flex-col justify-between border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {t('home.recentFilesHeading')}
              </h2>
              <span className="font-mono text-[11px] tabular-nums text-slate-400">
                {vaultFiles.length}
              </span>
            </div>

            {recentVaultFiles.length === 0 ? (
              <p className="border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                {t('home.realRecentEmpty')}
              </p>
            ) : (
              <div className="space-y-1.5">
                {recentVaultFiles.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    data-testid={`home-recent-vault-file-${file.id}`}
                    onClick={() => {
                      if (onOpenVaultFile) {
                        onOpenVaultFile(file);
                      } else if (file.studioToolId) {
                        onOpenToolInWorkspace(file.studioToolId);
                      }
                    }}
                    className="flex w-full items-center justify-between gap-2 border border-slate-100 bg-slate-50/70 px-3 py-2 text-left text-xs transition-colors hover:border-blue-400 hover:bg-white dark:border-slate-800 dark:bg-slate-950 dark:hover:border-cyan-500"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {file.name}
                      </span>
                      <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {file.folderPath || '/'} · {formatFileSize(file.sizeBytes)}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] font-medium text-blue-700 dark:text-cyan-300">
                      {t('home.open')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {onOpenFileManager && (
            <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                data-testid="home-open-filemanager-btn"
                onClick={onOpenFileManager}
                className="text-xs font-semibold text-blue-700 hover:underline dark:text-cyan-300"
              >
                {t('home.openFileManager')}
              </button>
            </div>
          )}
        </article>

        {/* Right Column: Personal Study & Research Todo List (Persistent in localStorage) */}
        <article
          data-testid="home-personal-todo-card"
          className="flex flex-col border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t('home.todoTitle')}
            </h2>
            <div className="flex items-center gap-2">
              <div className="inline-flex border border-slate-200 bg-slate-100 p-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950">
                {(
                  [
                    { id: 'all', label: t('v19.todoFilterAll') },
                    { id: 'active', label: t('v19.todoFilterActive') },
                    { id: 'done', label: t('v19.todoFilterDone') },
                  ] as const
                ).map((flt) => (
                  <button
                    key={flt.id}
                    type="button"
                    data-testid={`home-todo-filter-${flt.id}`}
                    onClick={() => setTodoFilter(flt.id)}
                    className={`px-2 py-0.5 font-medium whitespace-nowrap transition-colors ${
                      todoFilter === flt.id
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {flt.label}
                  </button>
                ))}
              </div>
              <span
                data-testid="home-todo-progress"
                className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400"
              >
                {t('home.todoCount', { done: doneCount, total: todos.length })}
              </span>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            <input
              type="text"
              data-testid="home-todo-input"
              value={todoDraft}
              onChange={(e) => setTodoDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddTodo();
              }}
              placeholder={t('home.todoInputPlaceholder')}
              className="min-w-[160px] flex-1 border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <input
              type="text"
              data-testid="home-todo-tag"
              value={todoTagDraft}
              onChange={(e) => setTodoTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddTodo();
              }}
              placeholder={t('home.todoTagPlaceholder')}
              className="w-24 border border-slate-300 bg-slate-50 px-2 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="button"
              data-testid="home-todo-add-btn"
              onClick={handleAddTodo}
              className="bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-cyan-600 dark:hover:bg-cyan-500"
            >
              {t('home.addTask')}
            </button>
          </div>

          {filteredTodos.length === 0 ? (
            <p className="border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
              {t('home.todoEmpty')}
            </p>
          ) : (
            <ul className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {filteredTodos.map((item) => (
                <li
                  key={item.id}
                  data-testid={`home-todo-item-${item.id}`}
                  className="flex items-start justify-between gap-2 border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950"
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      data-testid={`home-todo-toggle-${item.id}`}
                      checked={item.done}
                      onChange={() => handleToggleTodo(item.id)}
                      className="mt-0.5 accent-blue-600 dark:accent-cyan-400"
                    />
                    <span className="min-w-0">
                      <span
                        className={`block text-xs font-medium ${
                          item.done
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {item.title}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">#{item.tag}</span>
                    </span>
                  </label>
                  <button
                    type="button"
                    data-testid={`home-todo-delete-${item.id}`}
                    onClick={() => handleDeleteTodo(item.id)}
                    className="shrink-0 text-[11px] text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    {t('home.todoDelete')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>
    </div>
  );
};
