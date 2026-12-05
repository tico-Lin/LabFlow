// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  convertMarkdownToWordHtml,
  MarkdownBlockNode,
  MarkdownInlineToken,
  parseMarkdownDocument,
} from '../engines/authoringStudioEngine';
import {
  assetToRenderableDataUrl,
  getLabAssetById,
  getLabAssets,
  LabSharedAsset,
  sanitizeHtmlSnippet,
  subscribeLabAssets,
} from '../engines/labAssetBus';
import {
  applyMarkdownToolbarAction,
  formatLatexForReadableRender,
  MarkdownToolbarAction,
  ScientificSnippetItem,
} from '../engines/scientificInsertEngine';
import { ScientificInsertPopover } from './ScientificInsertPopover';
import type { LabVaultFile } from '../engines/labFileVault';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';
import { useI18n } from '../i18n/I18nContext';

type NotesViewMode = 'visual' | 'split' | 'edit' | 'preview';
type RightUtilityDrawer = 'lineage' | 'chem' | 'ocr' | 'voice' | 'history';

interface LocalNoteDoc {
  id: string;
  title: string;
  tags: string[];
  markdown: string;
  elnLocked: boolean;
  sha256Preview?: string;
  backendNoteId?: string;
  updatedAt: string;
}

interface ElnLimsViewProps {
  windowInstanceId?: string;
  onSendToWord?: (title: string, html: string) => void;
  onSendToLatex?: (title: string, markdown: string) => void;
  onSendToSlides?: (title: string, markdown: string) => void;
  onNavigateWikiLink?: (target: string) => void;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}

const DEFAULT_LOCAL_NOTES: LocalNoteDoc[] = [
  {
    id: 'note-untitled-1',
    title: 'Untitled Note',
    tags: [],
    elnLocked: false,
    updatedAt: '',
    markdown: '',
  },
];

function renderInlineTokens(
  tokens: MarkdownInlineToken[],
  onWikiLinkClick?: (target: string) => void
): React.ReactNode {
  return tokens.map((tk, idx) => {
    switch (tk.kind) {
      case 'bold':
        return (
          <strong key={idx} className="font-semibold text-slate-950 dark:text-white">
            {tk.value}
          </strong>
        );
      case 'italic':
        return (
          <em key={idx} className="italic">
            {tk.value}
          </em>
        );
      case 'strike':
        return (
          <del key={idx} className="text-slate-400 line-through">
            {tk.value}
          </del>
        );
      case 'code':
        return (
          <code
            key={idx}
            className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px] text-rose-700 dark:bg-slate-800 dark:text-cyan-300"
          >
            {tk.value}
          </code>
        );
      case 'math':
        return (
          <span
            key={idx}
            title={tk.value}
            className="mx-0.5 inline-block border border-blue-200 bg-blue-50/70 px-1.5 py-0.5 font-serif text-[13px] text-blue-950 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-200"
          >
            {formatLatexForReadableRender(tk.value)}
          </span>
        );
      case 'wikilink':
        return (
          <button
            key={idx}
            type="button"
            data-testid={`notes-wikilink-${tk.target}`}
            onClick={(e) => {
              e.stopPropagation();
              onWikiLinkClick?.(tk.target);
            }}
            className="mx-0.5 inline-block cursor-pointer border-b border-dashed border-violet-500 font-medium text-violet-700 hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-950/40"
          >
            [[{tk.target}]]
          </button>
        );
      default:
        return <React.Fragment key={idx}>{tk.value}</React.Fragment>;
    }
  });
}

function splitMarkdownSections(markdown: string): string[] {
  const chunks = markdown.replace(/\r\n/g, '\n').split(/\n{2,}/);
  return chunks.filter((c) => c.trim().length > 0);
}

export const ElnLimsView: React.FC<ElnLimsViewProps> = ({
  windowInstanceId = 'eln_lims',
  onSendToWord,
  onSendToLatex,
  onSendToSlides,
  onNavigateWikiLink,
  incomingVaultFile = null,
}) => {
  const { t } = useI18n();
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const lastVaultNonceRef = useRef<number>(0);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const storageKey = `labflow.v97.notes.${windowInstanceId}`;

  const [viewMode, setViewMode] = useState<NotesViewMode>('split');
  const [localNotes, setLocalNotes] = useState<LocalNoteDoc[]>(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.notes) && parsed.notes.length > 0) {
          return parsed.notes;
        }
      }
    } catch {
      // fallback to defaults
    }
    return DEFAULT_LOCAL_NOTES;
  });
  const [activeNoteId, setActiveNoteId] = useState<string>(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.activeNoteId === 'string') return parsed.activeNoteId;
      }
    } catch {
      // fallback
    }
    return DEFAULT_LOCAL_NOTES[0].id;
  });
  const [sciPickerOpen, setSciPickerOpen] = useState(false);
  const [assetMenuOpen, setAssetMenuOpen] = useState(false);
  const [sharedAssets, setSharedAssets] = useState<LabSharedAsset[]>(() => getLabAssets());
  const [lastSavedAt, setLastSavedAt] = useState<string>('');
  const [editingBlockIdx, setEditingBlockIdx] = useState<number | null>(null);

  // Optional ELN & LIMS Governance Drawer (collapsed by default for clean Markdown experience!)
  const [elnDrawerOpen, setElnDrawerOpen] = useState(false);
  const [activeUtility, setActiveUtility] = useState<RightUtilityDrawer>('lineage');
  const [backendNotes, setBackendNotes] = useState<any[]>([]);
  const [noteConfidential, setNoteConfidential] = useState(true);
  const [reconstructedSnap, setReconstructedSnap] = useState<any>(null);
  const [samples, setSamples] = useState<any[]>([]);
  const [ancestry, setAncestry] = useState<any[]>([]);
  const [targetSample, setTargetSample] = useState('');
  const [formula, setFormula] = useState('NaCl');
  const [molarity, setMolarity] = useState(0.1);
  const [volumeMl, setVolumeMl] = useState(100);
  const [purityPct, setPurityPct] = useState(99.0);
  const [stoichResult, setStoichResult] = useState<any>(null);
  const [coaText, setCoaText] = useState('');
  const [coaParsed, setCoaParsed] = useState<any>(null);
  const [voiceMemoSummary, setVoiceMemoSummary] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeNote =
    localNotes.find((n) => n.id === activeNoteId) ?? localNotes[0];
  const backendPrimary = backendNotes[0];

  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastVaultNonceRef.current) return;
    lastVaultNonceRef.current = incomingVaultFile.nonce;
    const vf = incomingVaultFile.file;
    const text = vf.textContent ?? (vf.bytes ? new TextDecoder('utf-8').decode(vf.bytes) : '');
    if (!text) return;
    const noteId = `vault-md-${vf.id}`;
    const title = vf.name.replace(/\.(md|markdown|txt)$/i, '');
    setLocalNotes((prev) => {
      const exists = prev.some((n) => n.id === noteId);
      if (exists) {
        return prev.map((n) =>
          n.id === noteId ? { ...n, title, markdown: text, updatedAt: 'Loaded from Disk' } : n
        );
      }
      return [
        {
          id: noteId,
          title,
          tags: vf.tags?.length ? vf.tags : ['Disk'],
          markdown: text,
          elnLocked: false,
          updatedAt: 'Loaded from Disk',
        },
        ...prev,
      ];
    });
    setActiveNoteId(noteId);
    setNotice(t('fileManager.reopenedNotice', { name: vf.name }));
  }, [incomingVaultFile, t]);

  const parsedMd = useMemo(
    () => parseMarkdownDocument(activeNote?.markdown ?? ''),
    [activeNote?.markdown]
  );

  const visualChunks = useMemo(
    () => splitMarkdownSections(activeNote?.markdown ?? ''),
    [activeNote?.markdown]
  );

  const fetchBackendEln = async () => {
    try {
      const [notesRes, limsRes] = await Promise.all([
        fetch('/api/v1/notes'),
        fetch(`/api/v1/lims/samples?ancestryOf=${encodeURIComponent(targetSample)}`),
      ]);
      if (notesRes.ok) {
        const d = await notesRes.json();
        setBackendNotes(d.notes ?? []);
        if (d.notes?.[0]) setNoteConfidential(Boolean(d.notes[0].confidential));
      }
      if (limsRes.ok) {
        const d = await limsRes.json();
        setSamples(d.samples ?? []);
        setAncestry(d.ancestry ?? []);
      }
    } catch {
      // Offline fallback safe
    }
  };

  useEffect(() => {
    fetchBackendEln();
  }, []);

  // Subscribe to global LabAssetBus updates so embedded figures stay live
  useEffect(() => {
    return subscribeLabAssets((assets) => setSharedAssets([...assets]));
  }, []);

  // Auto-save notes per window instance to localStorage
  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({ notes: localNotes, activeNoteId })
        );
        const now = new Date();
        setLastSavedAt(
          `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        );
      }
    } catch {
      // ignore storage quota errors
    }
  }, [localNotes, activeNoteId, storageKey]);

  const handleWikiLinkClick = (target: string) => {
    onNavigateWikiLink?.(target);
    setNotice(t('notesPro.wikiLinkRoutedNotice', { target }));
  };

  const handleExportMd = () => {
    const blob = new Blob([activeNote.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeNote.title.replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, '_').slice(0, 48) || 'labflow_note'}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(t('notesPro.exportedMdNotice'));
  };

  const handleImportMd = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const h1Match = /^#\s+(.+)$/m.exec(text);
      const title = h1Match ? h1Match[1].trim() : file.name.replace(/\.[^.]+$/, '');
      const created: LocalNoteDoc = {
        id: `note-${Date.now().toString(36)}`,
        title,
        tags: ['Imported'],
        elnLocked: false,
        updatedAt: 'Just now',
        markdown: text || `# ${title}\n`,
      };
      setLocalNotes((prev) => [created, ...prev]);
      setActiveNoteId(created.id);
      setEditingBlockIdx(null);
      setNotice(t('notesPro.importedMdNotice', { name: file.name }));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleInsertLiveAsset = (asset: LabSharedAsset) => {
    const snippet = `![${asset.title}](lab-asset://${asset.id})`;
    const el = editorRef.current;
    const source = activeNote.markdown;
    if (el && (viewMode === 'edit' || viewMode === 'split') && el.selectionStart > 0) {
      insertRawAtCursor(snippet, asset.title);
    } else {
      const needsGap = source.trim().length > 0;
      const next = `${source.trimEnd()}${needsGap ? '\n\n' : ''}${snippet}\n`;
      updateActiveNote({ markdown: next });
      setNotice(t('notesPro.insertedSnippetNotice', { item: asset.title }));
    }
    setAssetMenuOpen(false);
  };

  const updateActiveNote = (patch: Partial<LocalNoteDoc>) => {
    setLocalNotes((prev) =>
      prev.map((n) =>
        n.id === activeNote.id ? { ...n, ...patch, updatedAt: 'Just now' } : n
      )
    );
  };

  const handleToggleChecklistLine = (lineIndex: number) => {
    const lines = activeNote.markdown.replace(/\r\n/g, '\n').split('\n');
    if (!lines[lineIndex]) return;
    lines[lineIndex] = lines[lineIndex].replace(
      /^(\s*[-*]\s+\[)([ xX])(\]\s+)/,
      (_all, p1: string, state: string, p3: string) => `${p1}${state.toLowerCase() === 'x' ? ' ' : 'x'}${p3}`
    );
    updateActiveNote({ markdown: lines.join('\n') });
  };

  const handleUpdateVisualChunk = (chunkIdx: number, nextRaw: string) => {
    const nextChunks = [...visualChunks];
    if (nextRaw.trim().length === 0) {
      nextChunks.splice(chunkIdx, 1);
    } else {
      nextChunks[chunkIdx] = nextRaw;
    }
    updateActiveNote({ markdown: `${nextChunks.join('\n\n')}\n` });
  };

  const handleDeleteVisualChunk = (chunkIdx: number) => {
    const nextChunks = visualChunks.filter((_, idx) => idx !== chunkIdx);
    updateActiveNote({ markdown: `${nextChunks.join('\n\n')}\n` });
    setEditingBlockIdx(null);
  };

  const handleToolbarAction = (action: MarkdownToolbarAction) => {
    const el = editorRef.current;
    const source = activeNote.markdown;
    const start = el ? el.selectionStart : source.length;
    const end = el ? el.selectionEnd : source.length;
    const { nextText, nextStart, nextEnd } = applyMarkdownToolbarAction(source, start, end, action);
    updateActiveNote({ markdown: nextText });
    if (el && (viewMode === 'edit' || viewMode === 'split')) {
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(nextStart, nextEnd);
      });
    }
  };

  const insertRawAtCursor = (snippet: string, label?: string) => {
    const el = editorRef.current;
    const source = activeNote.markdown;
    if (el && (viewMode === 'edit' || viewMode === 'split')) {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const before = source.slice(0, start);
      const after = source.slice(end);
      const isBlockSnippet =
        snippet.startsWith('$$') ||
        snippet.startsWith('![') ||
        snippet.includes('\n');
      const leadSep = isBlockSnippet && before.length > 0 && !before.endsWith('\n') ? '\n\n' : '';
      const trailSep = isBlockSnippet && after.length > 0 && !after.startsWith('\n') ? '\n\n' : '';
      const next = `${before}${leadSep}${snippet}${trailSep}${after}`;
      updateActiveNote({ markdown: next });
      requestAnimationFrame(() => {
        el.focus();
      });
    } else {
      const needsGap = source.trim().length > 0;
      const next = `${source.trimEnd()}${needsGap ? '\n\n' : ''}${snippet}\n`;
      updateActiveNote({ markdown: next });
    }
    if (label) {
      setNotice(t('notesPro.insertedSnippetNotice', { item: label }));
    }
  };

  const handleInsertScientificSnippet = (snippet: ScientificSnippetItem) => {
    insertRawAtCursor(snippet.markdown, snippet.titleZh);
  };

  const handleCreateBlankNote = () => {
    const num = localNotes.length + 1;
    const created: LocalNoteDoc = {
      id: `note-${Date.now().toString(36)}`,
      title: `${t('notesPro.untitledPrefix')} #${num}`,
      tags: ['Draft'],
      elnLocked: false,
      updatedAt: 'Just now',
      markdown: `# ${t('notesPro.untitledPrefix')} #${num}\n\n`,
    };
    setLocalNotes((prev) => [created, ...prev]);
    setActiveNoteId(created.id);
    setEditingBlockIdx(null);
    setViewMode('split');
  };

  const handleToggleElnLock = async () => {
    const nextLocked = !activeNote.elnLocked;
    setElnDrawerOpen(nextLocked);

    let shaShort = activeNote.sha256Preview;
    if (nextLocked) {
      try {
        const encoded = new TextEncoder().encode(`${activeNote.title}\n${activeNote.markdown}`);
        const digest = await crypto.subtle.digest('SHA-256', encoded);
        const hex = Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        shaShort = hex.slice(0, 16);
      } catch {
        shaShort = 'e3b0c44298fc1c14';
      }

      if (backendPrimary) {
        try {
          await fetch(`/api/v1/notes/${backendPrimary.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: activeNote.title,
              blocks: [
                ...(backendPrimary.blocks ?? []),
                { id: `blk-${Date.now()}`, type: 'markdown', content: activeNote.markdown.slice(0, 320) },
              ],
              authorId: 'researcher_01',
              confidential: noteConfidential,
            }),
          });
          await fetchBackendEln();
        } catch {
          // Ignore network errors
        }
      }
      setNotice(t('notesPro.elnLockedNotice', { hash: shaShort }));
    } else {
      setNotice(t('notesPro.elnUnlockedNotice'));
    }

    updateActiveNote({ elnLocked: nextLocked, sha256Preview: shaShort });
  };

  const runStoichiometry = async () => {
    const r = await fetch('/api/v1/chem/stoichiometry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formula, targetMolarityMolL: molarity, volumeMl, purityPct }),
    });
    if (r.ok) setStoichResult(await r.json());
  };

  const runCoaParse = async () => {
    const r = await fetch('/api/v1/dms/parse-coa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: coaText }),
    });
    if (r.ok) setCoaParsed(await r.json());
  };

  const captureVoiceBenchMemo = async () => {
    const r = await fetch('/api/v1/audio/extract-features', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ f0Target: 220 }),
    });
    if (r.ok) {
      const d = await r.json();
      const summary = `[Voice Memo Acoustic Lock] F0=${d.features.f0Hz} Hz · HNR=${d.features.hnrDb} dB`;
      setVoiceMemoSummary(summary);
      insertRawAtCursor(summary);
    }
  };

  const inspectRevision = async (revNum: number) => {
    if (!backendPrimary) return;
    const r = await fetch(`/api/v1/notes/${backendPrimary.id}/reconstruct/${revNum}`);
    if (r.ok) setReconstructedSnap(await r.json());
  };

  const renderMarkdownBlock = (block: MarkdownBlockNode, idx: number): React.ReactNode => {
    switch (block.kind) {
      case 'heading': {
        const cls =
          block.level === 1
            ? 'text-lg font-bold text-slate-950 dark:text-white border-b border-slate-100 pb-1.5 dark:border-slate-800'
            : block.level === 2
              ? 'mt-3 text-sm font-bold text-slate-900 dark:text-slate-100'
              : 'mt-2 text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300';
        return (
          <div key={idx} className={cls}>
            {renderInlineTokens(block.tokens, handleWikiLinkClick)}
          </div>
        );
      }
      case 'math_block':
        return (
          <div
            key={idx}
            title={block.value}
            className="my-2 border-l-2 border-blue-600 bg-blue-50/40 px-4 py-2 text-center font-serif text-sm text-slate-900 dark:border-cyan-400 dark:bg-slate-950 dark:text-slate-100"
          >
            {formatLatexForReadableRender(block.value)}
          </div>
        );
      case 'code_block':
        return (
          <pre
            key={idx}
            className="my-2 overflow-x-auto border border-slate-200 bg-slate-900 p-2.5 font-mono text-xs text-slate-100 dark:border-slate-700"
          >
            {block.value}
          </pre>
        );
      case 'callout':
        return (
          <div
            key={idx}
            className="my-2 border-l-4 border-emerald-600 bg-emerald-50/70 px-3 py-2 text-xs leading-relaxed text-emerald-950 dark:border-emerald-400 dark:bg-emerald-950/30 dark:text-emerald-100"
          >
            <span className="mr-1.5 font-mono font-bold">[{block.label}]</span>
            {renderInlineTokens(block.tokens, handleWikiLinkClick)}
          </div>
        );
      case 'quote':
        return (
          <blockquote
            key={idx}
            className="my-2 border-l-2 border-slate-400 pl-3 text-xs italic text-slate-600 dark:border-slate-600 dark:text-slate-300"
          >
            {renderInlineTokens(block.tokens, handleWikiLinkClick)}
          </blockquote>
        );
      case 'hr':
        return <hr key={idx} className="my-3 border-slate-200 dark:border-slate-800" />;
      case 'checklist':
        return (
          <ul key={idx} className="my-1.5 space-y-1 text-xs leading-6 text-slate-800 dark:text-slate-200">
            {block.items.map((it, i) => (
              <li key={i} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={it.checked}
                  onChange={() => handleToggleChecklistLine(it.lineIndex)}
                  className="mt-1.5 cursor-pointer accent-blue-600"
                />
                <span className={it.checked ? 'text-slate-400 line-through' : ''}>
                  {renderInlineTokens(it.tokens, handleWikiLinkClick)}
                </span>
              </li>
            ))}
          </ul>
        );
      case 'list':
        return block.ordered ? (
          <ol key={idx} className="my-1.5 list-decimal space-y-1 pl-5 text-xs leading-6 text-slate-800 dark:text-slate-200">
            {block.items.map((it, i) => (
              <li key={i}>{renderInlineTokens(it, handleWikiLinkClick)}</li>
            ))}
          </ol>
        ) : (
          <ul key={idx} className="my-1.5 list-disc space-y-1 pl-5 text-xs leading-6 text-slate-800 dark:text-slate-200">
            {block.items.map((it, i) => (
              <li key={i}>{renderInlineTokens(it, handleWikiLinkClick)}</li>
            ))}
          </ul>
        );
      case 'table':
        return (
          <div key={idx} className="my-2 overflow-x-auto border border-slate-200 dark:border-slate-700">
            <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
              <thead className="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <tr>
                  {block.headers.map((h, i) => (
                    <th key={i} className="border-b border-slate-200 px-2.5 py-1 dark:border-slate-700">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((r, ri) => (
                  <tr key={ri} className="border-b border-slate-100 last:border-b-0 dark:border-slate-800">
                    {r.map((cell, ci) => (
                      <td key={ci} className="px-2.5 py-1 text-slate-800 dark:text-slate-200">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case 'lab_asset': {
        const asset =
          sharedAssets.find((a) => a.id === block.assetId) ?? getLabAssetById(block.assetId);
        return (
          <figure
            key={idx}
            data-testid={`notes-embedded-asset-${block.assetId}`}
            className="my-2 border border-slate-200 bg-slate-50/80 p-2.5 dark:border-slate-700 dark:bg-slate-950"
          >
            {asset?.kind === 'table_html' ? (
              <div
                className="overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: sanitizeHtmlSnippet(asset.content) }}
              />
            ) : asset ? (
              <img
                src={assetToRenderableDataUrl(asset)}
                alt={block.title}
                className="mx-auto max-h-56 w-auto bg-white object-contain"
              />
            ) : (
              <div className="py-3 text-center font-mono text-[11px] text-slate-400">
                lab-asset://{block.assetId}
              </div>
            )}
            <figcaption className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-500">
              <span>{block.title}</span>
              {asset && (
                <span>
                  {asset.sourceTool} · v{asset.version}
                </span>
              )}
            </figcaption>
          </figure>
        );
      }
      default:
        return (
          <p key={idx} className="text-xs leading-6 text-slate-800 dark:text-slate-200">
            {renderInlineTokens(block.tokens, handleWikiLinkClick)}
          </p>
        );
    }
  };

  return (
    <div data-testid="eln-lims-view" className="relative flex flex-col gap-2">
      {/* Row 1: Mode Switcher (Direct Visual / Split / Raw Code / Preview) + Escalation & ELN Lock */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="notes-new-blank-btn"
            onClick={handleCreateBlankNote}
            className="bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700 dark:bg-cyan-600"
          >
            {t('notesPro.newBlankBtn')}
          </button>

          <div className="inline-flex border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            {(
              [
                { id: 'visual', label: t('notesPro.modes.visual') },
                { id: 'split', label: t('notesPro.modes.split') },
                { id: 'edit', label: t('notesPro.modes.edit') },
                { id: 'preview', label: t('notesPro.modes.preview') },
              ] as { id: NotesViewMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`notes-mode-${m.id}`}
                onClick={() => {
                  setViewMode(m.id);
                  setEditingBlockIdx(null);
                }}
                className={`px-2 py-0.5 text-[11px] font-medium ${
                  viewMode === m.id
                    ? 'bg-slate-900 text-white dark:bg-cyan-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {lastSavedAt && (
            <span
              data-testid="notes-autosave-status"
              className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400"
            >
              ✓ {t('assetBus.autoSaved')} {lastSavedAt}
            </span>
          )}
          <label className="cursor-pointer border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
            {t('notesPro.importMdBtn')}
            <input
              type="file"
              accept=".md,.markdown,.txt"
              data-testid="notes-import-md-input"
              onChange={handleImportMd}
              className="sr-only"
            />
          </label>
          <button
            type="button"
            data-testid="eln-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="border border-emerald-600 bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            💾 {t('fileManager.saveBtn')}
          </button>
          <button
            type="button"
            data-testid="notes-export-md-btn"
            onClick={handleExportMd}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {t('notesPro.exportMdBtn')}
          </button>
          {onSendToWord && (
            <button
              type="button"
              data-testid="notes-escalate-word-btn"
              onClick={() =>
                onSendToWord(
                  activeNote.title,
                  convertMarkdownToWordHtml(activeNote.markdown, activeNote.title)
                )
              }
              className="border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-200"
            >
              {t('notesPro.toWordBtn')}
            </button>
          )}
          {onSendToSlides && (
            <button
              type="button"
              data-testid="notes-escalate-slides-btn"
              onClick={() => onSendToSlides(activeNote.title, activeNote.markdown)}
              className="border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
            >
              {t('notesPro.toSlidesBtn')}
            </button>
          )}
          {onSendToLatex && (
            <button
              type="button"
              data-testid="notes-escalate-latex-btn"
              onClick={() => onSendToLatex(activeNote.title, activeNote.markdown)}
              className="border border-teal-300 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-100 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-200"
            >
              {t('notesPro.toLatexBtn')}
            </button>
          )}
          <button
            type="button"
            data-testid="notes-eln-lock-toggle"
            onClick={handleToggleElnLock}
            className={`border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
              activeNote.elnLocked
                ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            {activeNote.elnLocked ? t('notesPro.elnLockedBtn') : t('notesPro.lockElnBtn')}
          </button>
        </div>
      </div>

      {/* Row 2: Visual Markdown Formatting Button Ribbon + Searchable Scientific Formula / Chemistry Picker + Live Lab Assets */}
      <div className="flex flex-wrap items-center gap-1 border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
        {(
          [
            { action: 'h1', label: 'H1', cls: 'font-bold' },
            { action: 'h2', label: 'H2', cls: 'font-bold' },
            { action: 'h3', label: 'H3', cls: 'font-semibold' },
            { action: 'bold', label: 'B', cls: 'font-serif font-bold' },
            { action: 'italic', label: 'I', cls: 'font-serif italic' },
            { action: 'strike', label: 'S', cls: 'line-through' },
          ] as { action: MarkdownToolbarAction; label: string; cls: string }[]
        ).map((btn) => (
          <button
            key={btn.action}
            type="button"
            data-testid={`notes-fmt-${btn.action}`}
            onClick={() => handleToolbarAction(btn.action)}
            className={`border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-slate-800 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 ${btn.cls}`}
          >
            {btn.label}
          </button>
        ))}

        <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />

        {(
          [
            { action: 'ul', label: `• ${t('notesPro.fmt.list')}` },
            { action: 'ol', label: '1.' },
            { action: 'task', label: `☑ ${t('notesPro.fmt.task')}` },
            { action: 'quote', label: '❝' },
            { action: 'codeblock', label: '</>' },
            { action: 'table', label: `⊞ ${t('notesPro.fmt.table')}` },
            { action: 'callout', label: `💡 ${t('notesPro.fmt.callout')}` },
            { action: 'wikilink', label: '[[Link]]' },
          ] as { action: MarkdownToolbarAction; label: string }[]
        ).map((btn) => (
          <button
            key={btn.action}
            type="button"
            data-testid={`notes-fmt-${btn.action}`}
            onClick={() => handleToolbarAction(btn.action)}
            className="border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-slate-700 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            {btn.label}
          </button>
        ))}

        <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />

        {/* Searchable Complex Formula / Chemical Formula / Constants Picker */}
        <button
          type="button"
          data-testid="notes-scientific-picker-btn"
          onClick={() => {
            setSciPickerOpen((v) => !v);
            setAssetMenuOpen(false);
          }}
          className="border border-indigo-600 bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200"
        >
          {t('notesPro.sciPickerBtn')}
        </button>

        {/* Live LabAssetBus Embed Dropdown */}
        <div className="relative">
          <button
            type="button"
            data-testid="notes-insert-asset-btn"
            onClick={() => {
              setAssetMenuOpen((v) => !v);
              setSciPickerOpen(false);
            }}
            className="border border-cyan-600 bg-cyan-50 px-2 py-0.5 font-semibold text-cyan-800 hover:bg-cyan-100 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-200"
          >
            {t('notesPro.insertAssetBtn')}
          </button>
          {assetMenuOpen && (
            <div className="absolute left-0 top-full z-40 mt-1 w-72 border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
              {sharedAssets.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  data-testid={`notes-asset-item-${asset.id}`}
                  onClick={() => handleInsertLiveAsset(asset)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                    {asset.title}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-cyan-700 dark:text-cyan-400">
                    v{asset.version}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Interactive Searchable Formula / Chemistry / Info Popover */}
      {sciPickerOpen && (
        <div className="relative z-40">
          <ScientificInsertPopover
            open={sciPickerOpen}
            onClose={() => setSciPickerOpen(false)}
            onInsertSnippet={handleInsertScientificSnippet}
            onInsertCustomChem={(p) => insertRawAtCursor(p.markdown, p.raw)}
            testIdPrefix="notes-sci-picker"
          />
        </div>
      )}

      {notice && (
        <div
          data-testid="notes-pro-notice"
          className="flex items-center justify-between border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-[11px] text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}

      {/* Main Clean Obsidian-Style Layout */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Left Note List (2 cols) */}
        <aside className="flex flex-col gap-1.5 border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950 lg:col-span-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {t('notesPro.notesListHeader')} ({localNotes.length})
          </div>
          <div className="space-y-1 overflow-y-auto">
            {localNotes.map((n) => (
              <button
                key={n.id}
                type="button"
                data-testid={`notes-item-${n.id}`}
                onClick={() => {
                  setActiveNoteId(n.id);
                  setEditingBlockIdx(null);
                }}
                className={`block w-full border p-2 text-left transition-colors ${
                  n.id === activeNote.id
                    ? 'border-blue-600 bg-white dark:border-cyan-400 dark:bg-slate-900'
                    : 'border-transparent bg-transparent hover:border-slate-200 hover:bg-white/70 dark:hover:bg-slate-900/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {n.title}
                  </span>
                  {n.elnLocked && (
                    <span className="shrink-0 font-mono text-[9px] text-emerald-700 dark:text-emerald-400">
                      ELN
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400">{n.updatedAt}</div>
              </button>
            ))}
          </div>
        </aside>

        {/* Center Markdown Editor & Live Preview / Direct Visual Block Editor */}
        <section
          className={`${
            elnDrawerOpen ? 'lg:col-span-7' : 'lg:col-span-10'
          } flex flex-col border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2 dark:border-slate-800">
            <input
              type="text"
              aria-label={t('notesPro.noteTitleAria')}
              data-testid="notes-title-input"
              value={activeNote.title}
              onChange={(e) => updateActiveNote({ title: e.target.value })}
              className="min-w-[200px] flex-1 bg-transparent text-sm font-bold text-slate-900 focus:outline-none dark:text-white"
            />
            <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500">
              <span>{t('notesPro.linksCount', { count: parsedMd.wikiLinks.length })}</span>
              <span>·</span>
              <span>{t('notesPro.mathCount', { count: parsedMd.mathCount })}</span>
              {activeNote.sha256Preview && (
                <>
                  <span>·</span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    SHA-256: {activeNote.sha256Preview}
                  </span>
                </>
              )}
            </div>
          </div>

          {viewMode === 'visual' ? (
            /* Direct Visual Block Operation Mode (Click any block to edit or insert via toolbar/search!) */
            <div
              data-testid="notes-visual-editor"
              className="max-h-[540px] min-h-[480px] space-y-2 overflow-y-auto p-5"
            >
              <div className="mb-2 flex items-center justify-between border border-blue-100 bg-blue-50/50 px-3 py-1.5 text-[11px] text-blue-900 dark:border-cyan-900 dark:bg-cyan-950/30 dark:text-cyan-200">
                <span>{t('notesPro.visualModeHint')}</span>
                <button
                  type="button"
                  onClick={() => setSciPickerOpen(true)}
                  className="font-semibold text-indigo-700 hover:underline dark:text-cyan-300"
                >
                  {t('notesPro.sciPickerBtn')} →
                </button>
              </div>

              {visualChunks.map((chunk, cIdx) => {
                const isEditing = editingBlockIdx === cIdx;
                const chunkParsed = parseMarkdownDocument(chunk);
                return (
                  <div
                    key={cIdx}
                    data-testid={`notes-visual-block-${cIdx}`}
                    className={`group relative border p-2.5 transition-colors ${
                      isEditing
                        ? 'border-blue-500 bg-blue-50/20 dark:border-cyan-500'
                        : 'border-transparent hover:border-slate-200 hover:bg-slate-50/60 dark:hover:border-slate-700 dark:hover:bg-slate-950/50'
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-1.5">
                        <textarea
                          data-testid={`notes-visual-textarea-${cIdx}`}
                          autoFocus
                          rows={Math.max(2, chunk.split('\n').length + 1)}
                          value={chunk}
                          onChange={(e) => handleUpdateVisualChunk(cIdx, e.target.value)}
                          className="w-full border border-slate-300 bg-white p-2 font-mono text-xs leading-5 text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <div className="flex items-center justify-between text-[11px]">
                          <button
                            type="button"
                            onClick={() => handleDeleteVisualChunk(cIdx)}
                            className="text-rose-600 hover:underline"
                          >
                            {t('notesPro.deleteBlockBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingBlockIdx(null)}
                            className="bg-slate-900 px-2.5 py-0.5 font-semibold text-white hover:bg-blue-700 dark:bg-cyan-600"
                          >
                            {t('notesPro.doneBlockBtn')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        onClick={() => setEditingBlockIdx(cIdx)}
                        className="cursor-text"
                      >
                        <span className="absolute right-2 top-1.5 hidden border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-500 group-hover:inline-block dark:border-slate-700 dark:bg-slate-900">
                          {t('notesPro.clickToEdit')}
                        </span>
                        {chunkParsed.blocks.map(renderMarkdownBlock)}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Quick Visual Block Adder Footer */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2">
                <button
                  type="button"
                  data-testid="notes-visual-add-para"
                  onClick={() => {
                    insertRawAtCursor('New paragraph observation...');
                    setEditingBlockIdx(visualChunks.length);
                  }}
                  className="border border-dashed border-slate-300 px-2.5 py-1 text-[11px] text-slate-600 hover:border-blue-500 hover:text-blue-700 dark:border-slate-700 dark:text-slate-300"
                >
                  + {t('notesPro.addParagraphBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => setSciPickerOpen(true)}
                  className="border border-dashed border-indigo-400 bg-indigo-50/40 px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100/60 dark:border-indigo-700 dark:text-indigo-300"
                >
                  + {t('notesPro.sciPickerBtn')}
                </button>
              </div>
            </div>
          ) : (
            <div
              className={`grid min-h-[480px] flex-1 ${
                viewMode === 'split'
                  ? 'grid-cols-1 divide-y md:grid-cols-2 md:divide-x md:divide-y-0'
                  : 'grid-cols-1'
              } divide-slate-200 dark:divide-slate-800`}
            >
              {(viewMode === 'edit' || viewMode === 'split') && (
                <textarea
                  ref={editorRef}
                  data-testid="notes-markdown-editor"
                  aria-label={t('eln.appendAria')}
                  value={activeNote.markdown}
                  onChange={(e) => updateActiveNote({ markdown: e.target.value })}
                  placeholder={t('eln.composerPlaceholder')}
                  className="min-h-[480px] w-full resize-none bg-slate-50/40 p-4 font-mono text-xs leading-6 text-slate-800 focus:outline-none dark:bg-slate-950/60 dark:text-slate-200"
                />
              )}

              {(viewMode === 'preview' || viewMode === 'split') && (
                <div
                  data-testid="notes-markdown-preview"
                  className="max-h-[540px] space-y-2 overflow-y-auto p-5"
                >
                  {parsedMd.blocks.map(renderMarkdownBlock)}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Optional Collapsible Right ELN / LIMS Governance Drawer */}
        {elnDrawerOpen && (
          <aside
            data-testid="notes-eln-drawer"
            className="space-y-3 border border-emerald-200 bg-emerald-50/20 p-3 dark:border-emerald-900 dark:bg-slate-950 lg:col-span-3"
          >
            <div className="flex items-center justify-between border-b border-emerald-200 pb-2 text-xs dark:border-emerald-900">
              <span className="font-semibold text-emerald-900 dark:text-emerald-300">
                {t('notesPro.elnDrawerTitle')}
              </span>
              <button
                type="button"
                onClick={() => setElnDrawerOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                ×
              </button>
            </div>

            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'lineage', label: t('eln.tabs.lineage') },
                  { id: 'chem', label: t('eln.tabs.chem') },
                  { id: 'ocr', label: t('eln.tabs.ocr') },
                  { id: 'voice', label: t('eln.tabs.voice') },
                  { id: 'history', label: t('eln.tabs.history') },
                ] as { id: RightUtilityDrawer; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveUtility(tab.id)}
                  className={`border px-2 py-0.5 text-[11px] font-medium ${
                    activeUtility === tab.id
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeUtility === 'lineage' && (
              <div className="space-y-2 text-xs">
                <select
                  aria-label={t('eln.targetSampleAria')}
                  value={targetSample}
                  onChange={(e) => setTargetSample(e.target.value)}
                  className="w-full border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                >
                  {samples.map((s) => (
                    <option key={s.sampleCode} value={s.sampleCode}>
                      {s.sampleCode}
                    </option>
                  ))}
                </select>
                <ol className="space-y-1.5">
                  {ancestry.map((node, idx) => (
                    <li
                      key={node.sampleCode}
                      className="border border-slate-200 bg-white p-2 text-[11px] dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="font-mono font-semibold">
                        {idx + 1}. {node.sampleCode}
                      </div>
                      <div className="text-slate-500">{node.protocolSummary}</div>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {activeUtility === 'chem' && (
              <div className="space-y-2 text-xs">
                <input
                  type="text"
                  value={formula}
                  onChange={(e) => setFormula(e.target.value)}
                  className="w-full border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                />
                <div className="grid grid-cols-3 gap-1">
                  <input
                    type="number"
                    step="0.01"
                    value={molarity}
                    onChange={(e) => setMolarity(Number(e.target.value) || 0.05)}
                    className="border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    type="number"
                    value={volumeMl}
                    onChange={(e) => setVolumeMl(Number(e.target.value) || 80)}
                    className="border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    type="number"
                    step="0.1"
                    value={purityPct}
                    onChange={(e) => setPurityPct(Number(e.target.value) || 98.5)}
                    className="border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <button
                  type="button"
                  onClick={runStoichiometry}
                  className="w-full bg-blue-600 px-2 py-1 font-semibold text-white hover:bg-blue-700"
                >
                  {t('eln.computeMass')}
                </button>
                {stoichResult && (
                  <div className="font-mono text-[11px]">
                    MW {stoichResult.molarMassGmol} · Weigh{' '}
                    <strong>{stoichResult.actualWeighMassMg} mg</strong>
                  </div>
                )}
              </div>
            )}

            {activeUtility === 'ocr' && (
              <div className="space-y-2 text-xs">
                <textarea
                  rows={3}
                  value={coaText}
                  onChange={(e) => setCoaText(e.target.value)}
                  className="w-full border border-slate-300 bg-white p-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={runCoaParse}
                  className="w-full bg-slate-900 px-2 py-1 text-white"
                >
                  {t('eln.extractCasLot')}
                </button>
                {coaParsed && (
                  <div className="font-mono text-[11px] text-slate-600">
                    CAS {coaParsed.casNumber} · Lot {coaParsed.lotNumber}
                  </div>
                )}
              </div>
            )}

            {activeUtility === 'voice' && (
              <div className="space-y-2 text-xs">
                <button
                  type="button"
                  onClick={captureVoiceBenchMemo}
                  className="w-full bg-slate-900 px-2 py-1.5 text-white"
                >
                  {t('eln.captureAcousticMemo')}
                </button>
                {voiceMemoSummary && (
                  <div className="font-mono text-[11px] text-cyan-700">{voiceMemoSummary}</div>
                )}
              </div>
            )}

            {activeUtility === 'history' && (
              <div className="space-y-1.5 text-xs">
                {(backendPrimary?.revisions ?? []).map((rev: any) => (
                  <div
                    key={rev.revisionNumber}
                    className="flex items-center justify-between border border-slate-200 bg-white px-2 py-1 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <span className="font-mono">{t('eln.revLabel', { num: rev.revisionNumber })}</span>
                    <button
                      type="button"
                      onClick={() => inspectRevision(rev.revisionNumber)}
                      className="text-blue-700 hover:underline"
                    >
                      {t('eln.inspect')}
                    </button>
                  </div>
                ))}
                {reconstructedSnap && (
                  <div className="bg-cyan-50 p-2 font-mono text-[11px]">
                    {t('eln.snapshotInfo', {
                      num: reconstructedSnap.revisionNumber,
                      blocks: reconstructedSnap.snapshot.blocks.length,
                    })}
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>
      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={`${(activeNote?.title || 'lab_note').replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.md`}
        extension=".md"
        defaultFolderPath="/文書與發表"
        studioToolId="eln_lims"
        mimeType="text/markdown"
        defaultTags={activeNote?.tags?.length ? activeNote.tags : ['Markdown', 'ELN']}
        getPayload={() => ({ content: activeNote?.markdown ?? '' })}
        onSaved={(saved) => {
          setSaveToast(
            t('fileManager.savedSuccess', {
              name: saved.name,
              folder: saved.folderPath ?? '/文書與發表',
              version: saved.version ?? 1,
            })
          );
          window.setTimeout(() => setSaveToast(null), 4000);
        }}
        onClose={() => setSaveModalOpen(false)}
      />
      <WorkspaceSaveToast message={saveToast} onDismiss={() => setSaveToast(null)} />
    </div>
  );
};

export default ElnLimsView;
