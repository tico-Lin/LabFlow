// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { saveFileToWorkspaceDisk } from '../engines/labFileVault';
import { appendKnowledgeNode, extractWikiLinks } from '../engines/knowledgeGraphEngine';

export interface AiCopilotContext {
  pageLabel: string;
  studioLabel?: string;
  fileName?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  sourceMode?: 'cloud' | 'local';
  suggestedTitle?: string;
  suggestedTags?: string[];
}

interface AntigraityDrawerProps {
  open: boolean;
  onClose: () => void;
  activeContext?: AiCopilotContext;
  onOpenSettings?: () => void;
  onOpenStarMap?: () => void;
}

type ChipIntent =
  | 'summarize'
  | 'quiz'
  | 'explain'
  | 'extract_star'
  | 'data_check'
  | 'abstract'
  | 'latex';

function buildStructuredLocalAssistReply(
  prompt: string,
  intent: ChipIntent | null,
  ctx: AiCopilotContext | undefined,
  locale: string
): { content: string; title: string; tags: string[] } {
  const isZh = locale === 'zh-TW' || locale === 'zh-CN';
  const isJa = locale === 'ja';
  const contextSubject =
    ctx?.fileName ??
    ctx?.studioLabel ??
    ctx?.pageLabel?.replace(/^\d+\.\s*/, '') ??
    (isZh ? '核心課程與實驗分析' : 'Workspace Study Notes');
  const rawClean = prompt.replace(/^\[[^\]]+\]\s*/, '').trim();
  const cleanTopic = intent ? contextSubject : rawClean || contextSubject;
  const shortTitle = cleanTopic.slice(0, 32);

  if (intent === 'quiz') {
    const content = isZh
      ? [
          `### 複習測驗題：${shortTitle}`,
          '',
          `1. **核心概念辨析**：請說明「${shortTitle}」的關鍵假設與適用邊界條件，並舉出一個反例。`,
          `2. **推導與計算**：寫出主要控制方程式中各變數的物理意義與單位，當溫度或濃度改變時結果會如何偏移？`,
          `3. **實作與判讀**：若在實驗數據或圖表中觀察到異常偏移，應優先檢查哪兩項校正參數？`,
          '',
          `> **建議延伸複習**：[[${shortTitle}]]、[[核心公式推導]]、[[實驗誤差分析]]`,
        ].join('\n')
      : [
          `### Review Quiz: ${shortTitle}`,
          '',
          `1. **Conceptual Check**: State the core assumptions and boundary conditions of "${shortTitle}" and give one counterexample.`,
          `2. **Quantitative Reasoning**: Identify each variable and unit in the governing relation, and predict how doubling the control parameter shifts the outcome.`,
          `3. **Applied Diagnostics**: If an outlier appears in plotted measurements, which two calibration steps should be audited first?`,
          '',
          `> **Linked Concepts**: [[${shortTitle}]], [[Core Equations]], [[Error Analysis]]`,
        ].join('\n');
    return { content, title: isZh ? `測驗題：${shortTitle}` : `Quiz: ${shortTitle}`, tags: ['Quiz', 'AI-Copilot'] };
  }

  if (intent === 'extract_star') {
    const content = isZh
      ? [
          `### 知識星圖概念抽取：${shortTitle}`,
          '',
          `- 核心節點：**[[${shortTitle}]]**`,
          `- 前置基礎：[[熱力學第二定律與吉布斯自由能]]、[[電化學能斯特方程式]]`,
          `- 延伸應用：[[循環伏安法基礎判讀]]、[[紅外光譜官能基特徵吸收表]]`,
          '',
          `可直接點擊下方「加入知識星圖節點」，系統將自動依 \`[[WikiLinks]]\` 與共同標籤建立語意連線。`,
        ].join('\n')
      : [
          `### Extracted Knowledge Star Map Nodes: ${shortTitle}`,
          '',
          `- Primary Concept: **[[${shortTitle}]]**`,
          `- Foundational Links: [[Thermodynamics & Gibbs Free Energy]], [[Nernst Equation]]`,
          `- Applied Connections: [[Cyclic Voltammetry Interpretation]], [[Spectroscopy Calibration]]`,
          '',
          `Click "Add to Knowledge Star Map" below to persist this node and auto-link via \`[[WikiLinks]]\`.`,
        ].join('\n');
    return { content, title: shortTitle, tags: ['ConceptMap', 'StarMap', 'AI-Copilot'] };
  }

  if (intent === 'latex') {
    const content = [
      `### LaTeX Template · ${shortTitle}`,
      '',
      '```latex',
      '\\begin{table}[htbp]',
      '  \\centering',
      `  \\caption{Summary Metrics for ${shortTitle}}`,
      '  \\begin{tabular}{lcc}',
      '    \\hline',
      '    Sample / Condition & Primary Metric & Uncertainty \\\\',
      '    \\hline',
      '    Baseline & 1.00 & $\\pm 0.02$ \\\\',
      '    Optimized & 1.48 & $\\pm 0.03$ \\\\',
      '    \\hline',
      '  \\end{tabular}',
      '\\end{table}',
      '```',
      '',
      isZh ? '可貼入 LaTeX 排版工作室直接預覽與編譯。' : 'Paste directly into LaTeX Studio to preview and compile.',
    ].join('\n');
    return { content, title: `LaTeX · ${shortTitle}`, tags: ['LaTeX', 'AI-Copilot'] };
  }

  if (intent === 'data_check') {
    const content = isZh
      ? [
          `### 數據異常與趨勢檢核清單（${ctx?.studioLabel ?? '綜合工作台'}）`,
          '',
          `1. **缺漏值與單位一致性**：確認 X/Y 欄位無 NaN 或混合單位（如 mV 與 V）。`,
          `2. **離群點與基線校正**：以 IQR 或 Z-score > 3 標記異常點，並確認背景基線扣除未過度截斷訊號峰。`,
          `3. **擬合殘差檢視**：檢查 $R^2$ 與殘差是否呈隨機分佈，避免系統性漂移。`,
          '',
          `關聯筆記：[[${shortTitle}]]`,
        ].join('\n')
      : [
          `### Data Anomaly & Trend Audit (${ctx?.studioLabel ?? 'Integrated Workbench'})`,
          '',
          `1. **Missing Values & Units**: Verify numeric columns contain no NaNs or mixed units.`,
          `2. **Outliers & Baseline**: Flag points beyond 3σ / 1.5×IQR and verify baseline subtraction preserves peak tails.`,
          `3. **Residual Diagnostics**: Confirm fit residuals are randomly distributed without systematic drift.`,
          '',
          `Related concept: [[${shortTitle}]]`,
        ].join('\n');
    return { content, title: isZh ? `數據檢核：${shortTitle}` : `Data Audit: ${shortTitle}`, tags: ['DataCheck', 'AI-Copilot'] };
  }

  const content = isZh
    ? [
        `### 重點整理：${shortTitle}`,
        '',
        `- **目前脈絡**：${ctx?.pageLabel ?? '工作區'}${ctx?.studioLabel ? ` · ${ctx.studioLabel}` : ''}${ctx?.fileName ? ` · ${ctx.fileName}` : ''}`,
        `- **核心摘要**：針對「${cleanTopic}」，建議拆解為「定義與前提 → 關鍵機制／公式 → 實例驗證」三層結構記錄。`,
        `- **建議雙向連結**：[[${shortTitle}]]、[[期中考重點整理]]`,
        '',
        `提示：目前已透過本地輔助模式產出結構化草稿；若需連網大模型推論，可點擊右上角「⚙ 設定」配置 API 金鑰。`,
      ].join('\n')
    : isJa
      ? [
          `### 要点まとめ：${shortTitle}`,
          '',
          `- **現在のコンテキスト**：${ctx?.pageLabel ?? 'ワークスペース'}${ctx?.studioLabel ? ` · ${ctx.studioLabel}` : ''}`,
          `- **構成案**：「${cleanTopic}」を「定義・前提 → 主要式／メカニズム → 検証例」の3段階で整理することをおすすめします。`,
          `- **関連リンク**：[[${shortTitle}]]`,
        ].join('\n')
      : [
          `### Structured Notes: ${shortTitle}`,
          '',
          `- **Active Context**: ${ctx?.pageLabel ?? 'Workspace'}${ctx?.studioLabel ? ` · ${ctx.studioLabel}` : ''}${ctx?.fileName ? ` · ${ctx.fileName}` : ''}`,
          `- **Key Takeaways**: Break "${cleanTopic}" into three concise layers: (1) core definition & assumptions, (2) governing mechanism or formula, and (3) concrete example or verification check.`,
          `- **Suggested WikiLinks**: [[${shortTitle}]], [[Study Review]]`,
          '',
          `Tip: Generated in Local Assist Mode. Configure an API key in ⚙ Settings anytime to enable cloud model inference.`,
        ].join('\n');

  return { content, title: shortTitle, tags: ['StudyNote', 'AI-Copilot'] };
}

export const AntigraityDrawer: React.FC<AntigraityDrawerProps> = ({
  open,
  onClose,
  activeContext,
  onOpenSettings,
  onOpenStarMap,
}) => {
  const { t, locale } = useI18n();
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome-copilot',
      role: 'assistant',
      content: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      sourceMode: 'local',
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [gatewayMode, setGatewayMode] = useState<'local' | 'cloud'>('local');
  const [actionToast, setActionToast] = useState<string | null>(null);

  if (!open) return null;

  const chips: { id: ChipIntent; testId: string; label: string; prompt: string }[] = [
    {
      id: 'summarize',
      testId: 'ai-chip-summarize',
      label: t('aiCopilot.chipSummarize'),
      prompt: t('aiCopilot.chipSummarize'),
    },
    {
      id: 'quiz',
      testId: 'ai-chip-quiz',
      label: t('aiCopilot.chipQuiz'),
      prompt: t('aiCopilot.chipQuiz'),
    },
    {
      id: 'explain',
      testId: 'ai-chip-explain',
      label: t('aiCopilot.chipExplain'),
      prompt: t('aiCopilot.chipExplain'),
    },
    {
      id: 'extract_star',
      testId: 'ai-chip-extract-star',
      label: t('aiCopilot.chipExtractStar'),
      prompt: t('aiCopilot.chipExtractStar'),
    },
    {
      id: 'data_check',
      testId: 'ai-chip-data-check',
      label: t('aiCopilot.chipDataCheck'),
      prompt: t('aiCopilot.chipDataCheck'),
    },
    {
      id: 'abstract',
      testId: 'ai-chip-abstract',
      label: t('aiCopilot.chipAbstract'),
      prompt: t('aiCopilot.chipAbstract'),
    },
    {
      id: 'latex',
      testId: 'ai-chip-latex',
      label: t('aiCopilot.chipLatex'),
      prompt: t('aiCopilot.chipLatex'),
    },
  ];

  const sendPrompt = async (rawPrompt: string, intent: ChipIntent | null = null) => {
    const trimmed = rawPrompt.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setActionToast(null);
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: ChatMessage = {
      id: `u-${Date.now().toString(36)}`,
      role: 'user',
      content: trimmed,
      timestamp: nowTime,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInputText('');

    const contextualPrompt = [
      activeContext?.pageLabel ? `[Context: ${activeContext.pageLabel}` : '[Context: Workspace',
      activeContext?.studioLabel ? ` / ${activeContext.studioLabel}` : '',
      activeContext?.fileName ? ` / ${activeContext.fileName}` : '',
      `] ${trimmed}`,
    ].join('');

    let replyContent = '';
    let replyTitle = trimmed.slice(0, 32);
    let replyTags = ['AI-Copilot', 'Note'];
    let sourceMode: 'cloud' | 'local' = 'local';

    try {
      const resp = await fetch('/api/v1/ai/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: contextualPrompt,
          confidential: false,
          allowLocalFallback: true,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.upstreamReached && typeof data.outputText === 'string' && data.outputText.trim()) {
          replyContent = data.outputText.trim();
          sourceMode = 'cloud';
          setGatewayMode('cloud');
        }
      }
    } catch {
      // fall through cleanly to structured local assist
    }

    if (!replyContent) {
      setGatewayMode('local');
      const local = buildStructuredLocalAssistReply(trimmed, intent, activeContext, locale);
      replyContent = local.content;
      replyTitle = local.title;
      replyTags = local.tags;
    }

    const assistantMsg: ChatMessage = {
      id: `a-${Date.now().toString(36)}`,
      role: 'assistant',
      content: replyContent,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      sourceMode,
      suggestedTitle: replyTitle,
      suggestedTags: replyTags,
    };
    setMessages((prev) => [...prev, assistantMsg]);
    setSending(false);
  };

  const handleSaveMessageAsMd = async (msg: ChatMessage) => {
    const cleanBase = (msg.suggestedTitle ?? 'AI_Copilot_Note')
      .replace(/[\\/:*?"<>|\s]+/g, '_')
      .slice(0, 36);
    const stamp = Date.now().toString(36).slice(-4);
    const fileName = `${cleanBase}_${stamp}.md`;
    const body = msg.content || t('aiCopilot.welcomeMsg');
    const saved = await saveFileToWorkspaceDisk({
      name: fileName,
      folderPath: '/文書與發表',
      studioToolId: 'eln_lims',
      textContent: `# ${msg.suggestedTitle ?? 'AI Copilot Note'}\n\n${body}\n`,
      tags: msg.suggestedTags ?? ['AI-Copilot', 'Note'],
      metaSummary: 'Saved from LabFlow AI Copilot',
    });
    setActionToast(t('aiCopilot.savedMdNotice', { name: saved.name }));
  };

  const handleAddMessageToStarMap = (msg: ChatMessage) => {
    const body = msg.content || t('aiCopilot.welcomeMsg');
    const title = msg.suggestedTitle ?? 'AI Copilot Note';
    const links = extractWikiLinks(body);
    const tags = Array.from(new Set([...(msg.suggestedTags ?? ['AI-Copilot']), ...links.slice(0, 2)]));
    appendKnowledgeNode({
      title,
      kind: 'course_note',
      domain: 'course',
      group: 'AI Copilot',
      tags,
      content: body,
      linkedToolId: 'eln_lims',
    });
    setActionToast(t('aiCopilot.addedStarNotice', { title }));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('antigraity.dialogAria')}
      data-testid="ai-copilot-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {t('aiCopilot.title')}
              </h2>
              <span
                data-testid="ai-copilot-status-badge"
                className={`border px-1.5 py-0.5 text-[10px] font-medium ${
                  gatewayMode === 'cloud'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                }`}
              >
                {gatewayMode === 'cloud'
                  ? t('aiCopilot.badgeCloudReady')
                  : t('aiCopilot.badgeLocalAssist')}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('aiCopilot.subtitle')}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {t('aiCopilot.openSettings')}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setMessages([
                  {
                    id: `welcome-${Date.now()}`,
                    role: 'assistant',
                    content: '',
                    timestamp: new Date().toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                    sourceMode: gatewayMode,
                  },
                ])
              }
              className="border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {t('aiCopilot.clearChat')}
            </button>
            <button
              type="button"
              data-testid="ai-copilot-close-btn"
              onClick={onClose}
              className="border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {t('antigraity.close')}
            </button>
          </div>
        </div>

        {/* Context Awareness Bar */}
        <div
          data-testid="ai-copilot-context-bar"
          className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-slate-50 px-5 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
        >
          <span>
            <strong className="font-semibold text-slate-800 dark:text-slate-100">
              {t('aiCopilot.contextPage')}:
            </strong>{' '}
            {activeContext?.pageLabel ?? t('nav.pageHome')}
          </span>
          {activeContext?.studioLabel && (
            <span>
              <strong className="font-semibold text-slate-800 dark:text-slate-100">
                {t('aiCopilot.contextStudio')}:
              </strong>{' '}
              {activeContext.studioLabel}
            </span>
          )}
          {activeContext?.fileName && (
            <span className="truncate">
              <strong className="font-semibold text-slate-800 dark:text-slate-100">
                {t('aiCopilot.contextFile')}:
              </strong>{' '}
              <span className="font-mono">{activeContext.fileName}</span>
            </span>
          )}
        </div>

        {/* Universal Course & Research Quick-Action Chips */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 px-5 py-2.5 dark:border-slate-800">
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              data-testid={chip.testId}
              disabled={sending}
              onClick={() => sendPrompt(chip.prompt, chip.id)}
              className="border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-500 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-cyan-500 dark:hover:bg-cyan-950/40"
            >
              {chip.label}
            </button>
          ))}
        </div>

        {actionToast && (
          <div
            role="status"
            data-testid="ai-copilot-toast"
            className="flex items-center justify-between border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            <span>{actionToast}</span>
            <div className="flex items-center gap-3">
              {onOpenStarMap && (
                <button
                  type="button"
                  onClick={onOpenStarMap}
                  className="font-semibold text-emerald-800 underline dark:text-emerald-300"
                >
                  {t('home.openStarMap')} →
                </button>
              )}
              <button
                type="button"
                onClick={() => setActionToast(null)}
                className="text-emerald-700 dark:text-emerald-300"
              >
                &times;
              </button>
            </div>
          </div>
        )}

        {/* Multi-Turn Conversation Feed */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {messages.map((msg) => {
            const displayBody = msg.content || t('aiCopilot.welcomeMsg');
            const isAssistant = msg.role === 'assistant';
            return (
              <div
                key={msg.id}
                data-testid={`ai-msg-${msg.role}`}
                className={`border p-3.5 text-xs leading-relaxed ${
                  isAssistant
                    ? 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
                    : 'ml-10 border-blue-200 bg-blue-50/70 text-slate-900 dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-slate-100'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-400">
                  <span className="font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    {isAssistant ? t('aiCopilot.title') : 'You'}
                  </span>
                  <span className="font-mono tabular-nums">{msg.timestamp}</span>
                </div>
                <div className="whitespace-pre-wrap font-sans">{displayBody}</div>

                {/* One-Click Result Landing Actions on every substantive assistant reply */}
                {isAssistant && msg.content && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                    <button
                      type="button"
                      data-testid="ai-save-md-btn"
                      onClick={() => handleSaveMessageAsMd(msg)}
                      className="border border-blue-600 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 whitespace-nowrap dark:border-cyan-500 dark:bg-slate-900 dark:text-cyan-300 dark:hover:bg-cyan-950/40"
                    >
                      {t('aiCopilot.saveAsMdBtn')}
                    </button>
                    <button
                      type="button"
                      data-testid="ai-add-starmap-btn"
                      onClick={() => handleAddMessageToStarMap(msg)}
                      className="bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap dark:bg-cyan-600 dark:hover:bg-cyan-500"
                    >
                      {t('aiCopilot.addToStarMapBtn')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Prompt Composer Footer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(inputText, null);
          }}
          className="flex items-center gap-2 border-t border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-slate-900"
        >
          <input
            type="text"
            data-testid="ai-copilot-input"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={t('aiCopilot.inputPlaceholder')}
            className="min-w-0 flex-1 border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="submit"
            data-testid="ai-copilot-send-btn"
            disabled={sending || !inputText.trim()}
            className="bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {sending ? t('aiCopilot.sending') : t('aiCopilot.sendBtn')}
          </button>
        </form>
      </div>
    </div>
  );
};
