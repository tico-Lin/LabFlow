// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BloodlineState } from '../engines/corePlatformEngine';
import {
  buildWordCompatibleDocHtml,
  convertMarkdownToWordHtml,
  countWordMetrics,
  WordCommentItem,
} from '../engines/authoringStudioEngine';
import {
  assetToRenderableDataUrl,
  getLabAssetById,
  getLabAssets,
  getLatestLabAssetByKind,
  hasNewerAssetVersion,
  LabSharedAsset,
  sanitizeHtmlSnippet,
  subscribeLabAssets,
} from '../engines/labAssetBus';
import type { ScientificSnippetItem } from '../engines/scientificInsertEngine';
import { ScientificInsertPopover } from './ScientificInsertPopover';
import type { LabVaultFile } from '../engines/labFileVault';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';
import { useI18n } from '../i18n/I18nContext';

interface WordDocsWindowProps {
  windowInstanceId?: string;
  bloodlineState?: BloodlineState | null;
  initialContentHtml?: string;
  initialTitle?: string;
  incomingDraft?: { title: string; html: string; nonce: number } | null;
  compactCanvasMode?: boolean;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildRealLabFigureHtml(
  asset: LabSharedAsset,
  figNumber: number,
  widthPct = 100
): string {
  const safeTitle = escapeHtmlAttr(asset.title);
  const safeSource = escapeHtmlAttr(asset.sourceTool);
  const inner =
    asset.kind === 'table_html'
      ? `<div class="lab-asset-body" style="overflow-x:auto;">${sanitizeHtmlSnippet(asset.content)}</div>`
      : `<div class="lab-asset-body"><img src="${assetToRenderableDataUrl(asset)}" alt="${safeTitle}" style="max-width:100%;height:auto;display:block;margin:0 auto;"/></div>`;
  return `<figure data-lab-asset-id="${escapeHtmlAttr(asset.id)}" data-lab-asset-version="${asset.version}" data-fig-width="${widthPct}" style="width:${widthPct}%;margin:12px auto;border:1px solid #cbd5e1;padding:10px;background:#ffffff;text-align:center;">${inner}<figcaption style="font-size:11px;color:#475569;margin-top:6px;"><strong>Figure ${figNumber}.</strong> ${safeTitle} (${safeSource} · v${asset.version})</figcaption></figure>`;
}

function syncOutdatedFiguresInHtml(html: string): { nextHtml: string; updatedCount: number } {
  if (typeof DOMParser === 'undefined') return { nextHtml: html, updatedCount: 0 };
  const doc = new DOMParser().parseFromString(`<div id="lf-root">${html}</div>`, 'text/html');
  const root = doc.getElementById('lf-root');
  if (!root) return { nextHtml: html, updatedCount: 0 };
  const figures = Array.from(root.querySelectorAll('figure[data-lab-asset-id]'));
  let updatedCount = 0;
  figures.forEach((fig, idx) => {
    const assetId = fig.getAttribute('data-lab-asset-id') || '';
    const embeddedVer = Number(fig.getAttribute('data-lab-asset-version') ?? '0');
    const latest = getLabAssetById(assetId);
    if (!latest) return;
    if (latest.version > embeddedVer || embeddedVer === 0) {
      const widthPct = Number(fig.getAttribute('data-fig-width') ?? '100') || 100;
      const replacementHtml = buildRealLabFigureHtml(latest, idx + 1, widthPct);
      const tmp = doc.createElement('div');
      tmp.innerHTML = replacementHtml;
      if (tmp.firstElementChild) {
        fig.replaceWith(tmp.firstElementChild);
        updatedCount += 1;
      }
    }
  });
  return { nextHtml: root.innerHTML, updatedCount };
}

type WordTemplateId = 'research_report' | 'lab_sop' | 'blank_a4';

const WORD_TEMPLATES: Record<WordTemplateId, { title: string; html: string }> = {
  research_report: {
    title: 'Research Progress Report',
    html: `<h1>Research Progress Report</h1>
<p>Summarize the experimental objective, sample preparation, and analytical findings here. Insert figures or tables directly from LabFlow studios using the toolbar above.</p>
<h2>1. Experimental Summary</h2>
<ul>
  <li>Sample ID: <strong>[Sample ID]</strong></li>
  <li>Measurement condition: <strong>[Condition / Instrument]</strong></li>
  <li>Primary metric: <strong>[Value &amp; Unit]</strong></li>
</ul>
<h2>2. Summary Table</h2>
<table>
  <thead>
    <tr><th>Trial</th><th>Condition</th><th>Measured Value</th><th>Notes</th></tr>
  </thead>
  <tbody>
    <tr><td>1</td><td>Control</td><td>—</td><td>Baseline</td></tr>
    <tr><td>2</td><td>Group A</td><td>—</td><td>—</td></tr>
  </tbody>
</table>`,
  },
  lab_sop: {
    title: 'Standard Operating Procedure',
    html: `<h1>Standard Operating Procedure (SOP)</h1>
<p><strong>Scope:</strong> Outline laboratory preparation steps, safety controls, and quality checks for this procedure.</p>
<h2>1. Safety &amp; PPE Requirements</h2>
<ul>
  <li>Wear appropriate personal protective equipment (gloves, safety eyewear, lab coat).</li>
  <li>Review Safety Data Sheets (SDS) for all reagents before handling.</li>
</ul>
<h2>2. Step-by-Step Procedure</h2>
<ol>
  <li>Verify instrument calibration and record environmental conditions.</li>
  <li>Prepare reagents according to the target stoichiometry and concentration.</li>
  <li>Record observations and archive raw output files in the workspace.</li>
</ol>`,
  },
  blank_a4: {
    title: 'Untitled Document',
    html: `<h1>Untitled Document</h1><p>Start typing directly on this A4 sheet, or use the top ribbon to insert tables, scientific formulas, chemical formulas, and vector figures.</p>`,
  },
};

interface OutlineHeading {
  index: number;
  level: 1 | 2 | 3;
  text: string;
}

export const WordDocsWindow: React.FC<WordDocsWindowProps> = ({
  windowInstanceId = 'word_docs',
  bloodlineState,
  initialContentHtml,
  initialTitle,
  incomingDraft,
  compactCanvasMode = false,
  incomingVaultFile = null,
}) => {
  const { t } = useI18n();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastDraftNonceRef = useRef<number | null>(incomingDraft?.nonce ?? null);
  const lastVaultNonceRef = useRef<number>(0);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const storageKey = `labflow.v97.word.${windowInstanceId}`;

  const savedSnapshot = useMemo(() => {
    if (initialContentHtml) return null;
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore invalid JSON
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [docTitle, setDocTitle] = useState<string>(
    initialTitle || savedSnapshot?.docTitle || WORD_TEMPLATES.blank_a4.title
  );
  const [headerText, setHeaderText] = useState<string>(
    savedSnapshot?.headerText || 'LabFlow Document'
  );
  const [footerText, setFooterText] = useState<string>(
    savedSnapshot?.footerText || 'Draft · A4 Standard Format'
  );
  const [bodyHtml, setBodyHtml] = useState<string>(
    initialContentHtml || savedSnapshot?.bodyHtml || WORD_TEMPLATES.blank_a4.html
  );
  const [fontFamily, setFontFamily] = useState<'serif' | 'sans' | 'cjk' | 'mono'>('sans');
  const [marginMode, setMarginMode] = useState<'standard' | 'narrow'>('standard');
  const [zoomPct, setZoomPct] = useState<75 | 100 | 125>(100);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(true);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [assetMenuOpen, setAssetMenuOpen] = useState(false);
  const [tableGridOpen, setTableGridOpen] = useState(false);
  const [tableHover, setTableHover] = useState<{ r: number; c: number }>({ r: 3, c: 3 });
  const [sciPickerOpen, setSciPickerOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sharedAssets, setSharedAssets] = useState<LabSharedAsset[]>(() => getLabAssets());
  const [lastSavedAt, setLastSavedAt] = useState<string>('');

  // Undo / Redo snapshot stacks for reliable Word history
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);

  const [comments, setComments] = useState<WordCommentItem[]>(
    Array.isArray(savedSnapshot?.comments) ? savedSnapshot.comments : []
  );
  const [commentDraft, setCommentDraft] = useState('');

  // Hydrate contentEditable imperatively ONLY on initial mount
  useEffect(() => {
    const initial = syncOutdatedFiguresInHtml(bodyHtml).nextHtml;
    if (editorRef.current) {
      editorRef.current.innerHTML = initial;
    }
    if (initial !== bodyHtml) {
      setBodyHtml(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subscribe to global LabAssetBus so outdated asset sync badge updates live
  useEffect(() => {
    return subscribeLabAssets((assets) => setSharedAssets([...assets]));
  }, []);

  // Restore saved .lfword.html / .html / .doc from File Manager
  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastVaultNonceRef.current) return;
    lastVaultNonceRef.current = incomingVaultFile.nonce;
    const vf = incomingVaultFile.file;
    const text = vf.textContent ?? (vf.bytes ? new TextDecoder('utf-8').decode(vf.bytes) : '');
    if (!text.trim()) return;
    const cleanHtml = sanitizeHtmlSnippet(text);
    const title = vf.name.replace(/\.lfword\.html$|\.(html|htm|doc)$/i, '');
    setDocTitle(title || docTitle);
    setBodyHtml(cleanHtml);
    if (editorRef.current) {
      editorRef.current.innerHTML = cleanHtml;
    }
    setNotice(t('fileManager.reopenedNotice', { name: vf.name }));
  }, [incomingVaultFile, docTitle, t]);

  // Consume cross-document escalation drafts (e.g. Markdown -> Word)
  useEffect(() => {
    if (!incomingDraft || incomingDraft.nonce === lastDraftNonceRef.current) return;
    lastDraftNonceRef.current = incomingDraft.nonce;
    const hydrated = syncOutdatedFiguresInHtml(incomingDraft.html).nextHtml;
    setDocTitle(incomingDraft.title);
    if (editorRef.current) {
      editorRef.current.innerHTML = hydrated;
    }
    setBodyHtml(hydrated);
    setNotice(t('wordDocs.importedDraftNotice', { name: incomingDraft.title }));
  }, [incomingDraft, t]);

  // Per-window localStorage auto-save
  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({ docTitle, headerText, footerText, bodyHtml, comments })
        );
        const now = new Date();
        setLastSavedAt(
          `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        );
      }
    } catch {
      // ignore quota errors
    }
  }, [docTitle, headerText, footerText, bodyHtml, comments, storageKey]);

  const setEditorHtmlImperative = (nextHtml: string, pushHistory = true) => {
    if (pushHistory && editorRef.current) {
      const current = editorRef.current.innerHTML;
      if (current !== nextHtml) {
        setUndoStack((s) => [...s.slice(-24), current]);
        setRedoStack([]);
      }
    }
    if (editorRef.current) {
      editorRef.current.innerHTML = nextHtml;
    }
    setBodyHtml(nextHtml);
  };

  const saveSelection = () => {
    if (typeof window === 'undefined') return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editorRef.current) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  };

  const restoreSelection = () => {
    if (typeof window === 'undefined' || !editorRef.current) return;
    editorRef.current.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current && editorRef.current.contains(savedRangeRef.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const metrics = useMemo(() => countWordMetrics(bodyHtml), [bodyHtml]);

  const outlineHeadings = useMemo<OutlineHeading[]>(() => {
    const matches: OutlineHeading[] = [];
    const rx = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi;
    let m: RegExpExecArray | null;
    let idx = 0;
    while ((m = rx.exec(bodyHtml)) !== null) {
      const plain = m[2].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
      if (plain) {
        matches.push({ index: idx++, level: Number(m[1]) as 1 | 2 | 3, text: plain });
      }
    }
    return matches;
  }, [bodyHtml]);

  const syncFromEditor = () => {
    if (editorRef.current) {
      setBodyHtml(editorRef.current.innerHTML);
    }
    saveSelection();
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    const current = editorRef.current?.innerHTML ?? bodyHtml;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [current, ...r]);
    setEditorHtmlImperative(prev, false);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const [next, ...rest] = redoStack;
    const current = editorRef.current?.innerHTML ?? bodyHtml;
    setRedoStack(rest);
    setUndoStack((s) => [...s, current]);
    setEditorHtmlImperative(next, false);
  };

  const execFmt = (command: string, value?: string) => {
    if (editorRef.current) {
      const prevHtml = editorRef.current.innerHTML;
      setUndoStack((s) => [...s.slice(-24), prevHtml]);
      setRedoStack([]);
    }
    restoreSelection();
    try {
      document.execCommand(command, false, value);
    } catch {
      // Fallback for headless environments
    }
    syncFromEditor();
  };

  const insertHtmlAtCursor = (snippet: string, label: string) => {
    if (editorRef.current) {
      const prevHtml = editorRef.current.innerHTML;
      setUndoStack((s) => [...s.slice(-24), prevHtml]);
      setRedoStack([]);
      restoreSelection();
      let inserted = false;
      try {
        if (typeof document.execCommand === 'function') {
          inserted = document.execCommand('insertHTML', false, snippet);
        }
      } catch {
        inserted = false;
      }
      if (!inserted) {
        editorRef.current.innerHTML = `${editorRef.current.innerHTML}${snippet}`;
      }
      setBodyHtml(editorRef.current.innerHTML);
      saveSelection();
    } else {
      setBodyHtml((prev) => `${prev}${snippet}`);
    }
    setAssetMenuOpen(false);
    setTableGridOpen(false);
    setNotice(t('wordDocs.insertedNotice', { item: label }));
  };

  const handleInsertSizedTable = (rows = 3, cols = 3) => {
    const headerCells = Array.from(
      { length: cols },
      (_, c) =>
        `<th style="border:1px solid #cbd5e1;padding:4px 8px;background:#f1f5f9;">${
          c === 0 ? 'Parameter' : c === 1 ? 'Value' : c === 2 ? 'Unit' : `Col ${c + 1}`
        }</th>`
    ).join('');
    const bodyRows = Array.from({ length: Math.max(1, rows - 1) }, (_, r) => {
      const cells = Array.from({ length: cols }, (_, c) => {
        const val =
          r === 0 && c === 0
            ? 'Mass Loading'
            : r === 0 && c === 1
              ? bloodlineState?.massMg.toFixed(2) ?? '1.50'
              : r === 0 && c === 2
                ? 'mg'
                : '—';
        return `<td style="border:1px solid #cbd5e1;padding:4px 8px;">${val}</td>`;
      }).join('');
      return `<tr>${cells}</tr>`;
    }).join('');
    insertHtmlAtCursor(
      `<table style="width:100%;border-collapse:collapse;margin:10px 0;"><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table><p><br/></p>`,
      `${t('wordDocs.insertTableBtn')} (${rows}×${cols})`
    );
  };

  const outdatedAssetCount = useMemo(() => {
    void sharedAssets;
    const rx = /data-lab-asset-id="([^"]+)"[^>]*data-lab-asset-version="(\d+)"/gi;
    let count = 0;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(bodyHtml)) !== null) {
      if (hasNewerAssetVersion(m[1], Number(m[2]))) {
        count += 1;
      }
    }
    return count;
  }, [bodyHtml, sharedAssets]);

  const nextFigureNumber = () => {
    const html = editorRef.current?.innerHTML ?? bodyHtml;
    return (html.match(/<figure\b/gi)?.length ?? 0) + 1;
  };

  const handleInsertLabAsset = (asset: 'graph' | 'chem' | 'table' | 'image' | 'pagebreak') => {
    if (asset === 'pagebreak') {
      insertHtmlAtCursor(
        `<hr style="border:none;border-top:2px dashed #94a3b8;margin:20px 0;"/><p><br/></p>`,
        t('wordDocs.pageBreakBtn')
      );
      return;
    }
    const kindMap = {
      graph: 'graph_svg',
      chem: 'chem_svg',
      table: 'table_html',
      image: 'image_dataurl',
    } as const;
    const live = getLatestLabAssetByKind(kindMap[asset]);
    if (!live) {
      if (asset === 'table') handleInsertSizedTable(3, 3);
      return;
    }
    const figHtml = `${buildRealLabFigureHtml(live, nextFigureNumber(), 100)}<p><br/></p>`;
    insertHtmlAtCursor(figHtml, live.title);
  };

  const handleSyncUpdatedAssets = () => {
    const currentHtml = editorRef.current?.innerHTML ?? bodyHtml;
    const { nextHtml, updatedCount } = syncOutdatedFiguresInHtml(currentHtml);
    if (updatedCount > 0) {
      setEditorHtmlImperative(nextHtml, true);
      setNotice(t('assetBus.syncedNotice', { count: updatedCount }));
    }
  };

  const handleResizeLatestFigure = (widthPct: 50 | 75 | 100) => {
    if (!editorRef.current) return;
    const figures = Array.from(editorRef.current.querySelectorAll('figure'));
    if (figures.length === 0) return;
    let target = figures[figures.length - 1];
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const node = sel.getRangeAt(0).commonAncestorContainer;
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
      const closestFig = el?.closest('figure');
      if (closestFig && editorRef.current.contains(closestFig)) {
        target = closestFig as HTMLElement;
      }
    }
    target.setAttribute('data-fig-width', String(widthPct));
    target.style.width = `${widthPct}%`;
    target.style.margin = '12px auto';
    setBodyHtml(editorRef.current.innerHTML);
    setNotice(t('wordDocs.figWidthNotice', { pct: widthPct }));
  };

  const handleUploadLocalImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const safeName = escapeHtmlAttr(file.name);
      const figNum = nextFigureNumber();
      insertHtmlAtCursor(
        `<figure data-fig-width="100" style="width:100%;margin:12px auto;border:1px solid #cbd5e1;padding:10px;background:#ffffff;text-align:center;"><img src="${dataUrl}" alt="${safeName}" style="max-width:100%;height:auto;display:block;margin:0 auto;"/><figcaption style="font-size:11px;color:#475569;margin-top:6px;"><strong>Figure ${figNum}.</strong> ${safeName}</figcaption></figure><p><br/></p>`,
        file.name
      );
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleImportDocumentFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const baseTitle = file.name.replace(/\.[^.]+$/, '');
      let nextHtml = '';
      if (/\.md$/i.test(file.name)) {
        nextHtml = syncOutdatedFiguresInHtml(convertMarkdownToWordHtml(raw, baseTitle)).nextHtml;
      } else if (/\.html?$/i.test(file.name)) {
        const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(raw);
        nextHtml = sanitizeHtmlSnippet(bodyMatch ? bodyMatch[1] : raw);
      } else {
        nextHtml = `<h1>${escapeHtmlAttr(baseTitle)}</h1>${raw
          .split(/\r?\n/)
          .filter((l) => l.trim().length > 0)
          .map((l) => `<p>${escapeHtmlAttr(l)}</p>`)
          .join('')}`;
      }
      setDocTitle(baseTitle);
      setEditorHtmlImperative(nextHtml, true);
      setNotice(t('wordDocs.importedDraftNotice', { name: file.name }));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleInsertScientificSnippet = (snippet: ScientificSnippetItem) => {
    insertHtmlAtCursor(snippet.wordHtml, snippet.titleZh);
  };

  const handleApplyTemplate = (tplId: WordTemplateId) => {
    const tpl = WORD_TEMPLATES[tplId];
    setDocTitle(tpl.title);
    setEditorHtmlImperative(tpl.html, true);
    setNotice(t('wordDocs.templateLoadedNotice', { name: tpl.title }));
  };

  const handleReplaceAll = () => {
    const q = findQuery.trim();
    if (!q || !editorRef.current) return;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(escaped, 'g');
    const current = editorRef.current.innerHTML;
    // Replace only text outside HTML tags
    let count = 0;
    const next = current.replace(/(<[^>]+>)|([^<]+)/g, (_all, tag: string, text: string) => {
      if (tag) return tag;
      return text.replace(rx, () => {
        count += 1;
        return replaceQuery;
      });
    });
    if (count > 0) {
      setEditorHtmlImperative(next, true);
      setNotice(t('wordDocs.replacedNotice', { count, target: q }));
    } else {
      setNotice(t('wordDocs.noMatchNotice', { target: q }));
    }
  };

  const scrollToHeading = (headingIndex: number) => {
    if (!editorRef.current) return;
    const nodes = editorRef.current.querySelectorAll('h1, h2, h3');
    const target = nodes[headingIndex];
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleExportDoc = () => {
    const htmlDoc = buildWordCompatibleDocHtml({
      title: docTitle,
      headerText,
      footerText,
      bodyHtml,
      comments,
    });
    const blob = new Blob([htmlDoc], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${docTitle.replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, '_').slice(0, 48) || 'labflow_doc'}.doc`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(t('wordDocs.exportedDocNotice'));
  };

  const handlePrintPdf = () => {
    setNotice(t('wordDocs.printReadyNotice'));
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      try {
        window.print();
      } catch {
        // Ignore print errors in headless mode
      }
    }
  };

  const handleAddComment = () => {
    if (!commentDraft.trim()) return;
    setComments((prev) => [
      {
        id: `c-${Date.now()}`,
        author: 'Experimenter',
        quote: docTitle.slice(0, 32),
        body: commentDraft.trim(),
        timestamp: 'Just now',
        resolved: false,
      },
      ...prev,
    ]);
    setCommentDraft('');
  };

  const fontClass =
    fontFamily === 'serif'
      ? 'font-serif'
      : fontFamily === 'mono'
        ? 'font-mono'
        : fontFamily === 'cjk'
          ? 'font-serif tracking-wide'
          : 'font-sans';

  const editorColSpan =
    outlineOpen && commentsOpen
      ? 'lg:col-span-7'
      : outlineOpen || commentsOpen
        ? 'lg:col-span-9'
        : 'lg:col-span-12';

  return (
    <div data-testid="word-docs-window" className="relative flex flex-col gap-2">
      {/* Row 1: Document Bar (Title, Templates, Outline, Find, Zoom, Export) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            aria-label={t('wordDocs.docTitleAria')}
            data-testid="word-doc-title-input"
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            className="w-64 border border-slate-300 bg-white px-2 py-0.5 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <select
            aria-label={t('wordDocs.templateAria')}
            data-testid="word-template-select"
            defaultValue="blank_a4"
            onChange={(e) => handleApplyTemplate(e.target.value as WordTemplateId)}
            className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="research_report">{t('wordDocs.templates.research_report')}</option>
            <option value="lab_sop">{t('wordDocs.templates.sop')}</option>
            <option value="blank_a4">{t('wordDocs.templates.blank')}</option>
          </select>
          <button
            type="button"
            data-testid="word-outline-toggle"
            onClick={() => setOutlineOpen((v) => !v)}
            className={`border px-2 py-0.5 text-[11px] font-medium ${
              outlineOpen
                ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            {t('wordDocs.outlineBtn')}
          </button>
          <button
            type="button"
            data-testid="word-find-toggle"
            onClick={() => setFindBarOpen((v) => !v)}
            className={`border px-2 py-0.5 text-[11px] font-medium ${
              findBarOpen
                ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            {t('wordDocs.findReplaceBtn')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {lastSavedAt && (
            <span
              data-testid="word-autosave-status"
              className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400"
            >
              ✓ {t('assetBus.autoSaved')} {lastSavedAt}
            </span>
          )}
          <label className="cursor-pointer border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
            {t('wordDocs.importFileBtn')}
            <input
              type="file"
              accept=".md,.txt,.html,.htm"
              data-testid="word-import-file-input"
              onChange={handleImportDocumentFile}
              className="sr-only"
            />
          </label>
          <button
            type="button"
            onClick={() => setMarginMode((m) => (m === 'standard' ? 'narrow' : 'standard'))}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {marginMode === 'standard' ? t('wordDocs.marginStandard') : t('wordDocs.marginNarrow')}
          </button>
          <select
            aria-label={t('wordDocs.zoomAria')}
            value={zoomPct}
            onChange={(e) => setZoomPct(Number(e.target.value) as 75 | 100 | 125)}
            className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
          >
            <option value={75}>75%</option>
            <option value={100}>100%</option>
            <option value={125}>125%</option>
          </select>
          <button
            type="button"
            onClick={() => setCommentsOpen((v) => !v)}
            className={`border px-2 py-0.5 text-[11px] font-medium ${
              commentsOpen
                ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-200'
                : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            {t('wordDocs.commentsBtn')} ({comments.filter((c) => !c.resolved).length})
          </button>
          <button
            type="button"
            data-testid="word-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="border border-emerald-600 bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            💾 {t('fileManager.saveBtn')}
          </button>
          <button
            type="button"
            data-testid="word-export-doc-btn"
            onClick={handleExportDoc}
            className="bg-blue-700 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-800"
          >
            {t('wordDocs.exportDocBtn')}
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {t('wordDocs.printPdfBtn')}
          </button>
        </div>
      </div>

      {/* Row 2: Rich Ergonomic Formatting & Scientific Insert Ribbon */}
      <div className="flex flex-wrap items-center gap-1 border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={handleUndo}
          disabled={undoStack.length === 0}
          title="Undo"
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950"
        >
          ↶
        </button>
        <button
          type="button"
          onClick={handleRedo}
          disabled={redoStack.length === 0}
          title="Redo"
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950"
        >
          ↷
        </button>

        <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />

        <select
          aria-label={t('wordDocs.styleAria')}
          onChange={(e) => execFmt('formatBlock', e.target.value)}
          defaultValue="P"
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          <option value="P">{t('wordDocs.styles.normal')}</option>
          <option value="H1">H1</option>
          <option value="H2">H2</option>
          <option value="H3">H3</option>
        </select>

        <select
          aria-label={t('wordDocs.fontAria')}
          value={fontFamily}
          onChange={(e) => setFontFamily(e.target.value as 'serif' | 'sans' | 'cjk' | 'mono')}
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          <option value="sans">Inter / Arial</option>
          <option value="serif">Times New Roman</option>
          <option value="cjk">PMingLiU 新細明體</option>
          <option value="mono">Courier Mono</option>
        </select>

        <select
          aria-label={t('wordDocs.fontSizeAria')}
          defaultValue="3"
          onChange={(e) => execFmt('fontSize', e.target.value)}
          className="border border-slate-300 bg-white px-1 py-0.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          <option value="2">10pt</option>
          <option value="3">12pt</option>
          <option value="4">14pt</option>
          <option value="5">18pt</option>
          <option value="6">24pt</option>
        </select>

        <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('bold')}
          className="border border-slate-300 bg-white px-2 py-0.5 font-serif text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          B
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('italic')}
          className="border border-slate-300 bg-white px-2 py-0.5 font-serif text-xs italic text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          I
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('underline')}
          className="border border-slate-300 bg-white px-2 py-0.5 font-serif text-xs underline text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          U
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('strikeThrough')}
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-xs line-through text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          S
        </button>
        <button
          type="button"
          data-testid="word-subscript-btn"
          title={t('wordDocs.subscriptBtn')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('subscript')}
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          X₂
        </button>
        <button
          type="button"
          data-testid="word-superscript-btn"
          title={t('wordDocs.superscriptBtn')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('superscript')}
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          X²
        </button>

        {/* Text & Highlight Quick Colors */}
        <label className="flex cursor-pointer items-center border border-slate-300 bg-white px-1 py-0.5 text-[10px] dark:border-slate-700 dark:bg-slate-950" title={t('wordDocs.textColorAria')}>
          <span className="mr-0.5 font-bold">A</span>
          <input
            type="color"
            defaultValue="#0f172a"
            onChange={(e) => execFmt('foreColor', e.target.value)}
            className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>
        <button
          type="button"
          title={t('wordDocs.highlightBtn')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('hiliteColor', '#fef08a')}
          className="border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-200"
        >
          ab
        </button>

        <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('justifyLeft')}
          title={t('wordDocs.alignLeft')}
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          ≡L
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('justifyCenter')}
          title={t('wordDocs.alignCenter')}
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          ≡C
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('justifyRight')}
          title={t('wordDocs.alignRight')}
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          ≡R
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('insertUnorderedList')}
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          • {t('wordDocs.listBtn')}
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFmt('insertOrderedList')}
          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          1.
        </button>

        <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />

        {/* Table Quick Insert + Visual Size Picker */}
        <div className="relative inline-flex">
          <button
            type="button"
            data-testid="word-insert-table-btn"
            onClick={() => handleInsertSizedTable(3, 3)}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            + {t('wordDocs.insertTableBtn')}
          </button>
          <button
            type="button"
            aria-label={t('wordDocs.tableGridAria')}
            onClick={() => setTableGridOpen((v) => !v)}
            className="border border-l-0 border-slate-300 bg-white px-1 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
          >
            ▾
          </button>
          {tableGridOpen && (
            <div className="absolute left-0 top-full z-30 mt-1 border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
              <div className="mb-1 text-center font-mono text-[10px] text-slate-500">
                {tableHover.r} × {tableHover.c}
              </div>
              <div className="grid grid-cols-5 gap-1">
                {Array.from({ length: 25 }, (_, idx) => {
                  const r = Math.floor(idx / 5) + 1;
                  const c = (idx % 5) + 1;
                  const active = r <= tableHover.r && c <= tableHover.c;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onMouseEnter={() => setTableHover({ r, c })}
                      onClick={() => handleInsertSizedTable(r, c)}
                      className={`h-4 w-4 border ${
                        active
                          ? 'border-blue-600 bg-blue-200'
                          : 'border-slate-300 bg-slate-50'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Scientific Formula & Chemical Formula Search Picker */}
        <button
          type="button"
          data-testid="word-sci-picker-btn"
          onClick={() => {
            saveSelection();
            setSciPickerOpen((v) => !v);
            setAssetMenuOpen(false);
          }}
          className="border border-indigo-500 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200"
        >
          {t('wordDocs.sciInsertBtn')}
        </button>

        {/* Lab Asset Insert Dropdown (Live LabAssetBus Real SVG/Image/Table + Local Image) */}
        <div className="relative">
          <button
            type="button"
            data-testid="word-insert-asset-btn"
            onClick={() => {
              saveSelection();
              setAssetMenuOpen((v) => !v);
              setSciPickerOpen(false);
            }}
            className="border border-cyan-600 bg-cyan-50 px-2 py-0.5 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100 dark:border-cyan-500 dark:bg-cyan-950/50 dark:text-cyan-200"
          >
            {t('wordDocs.insertAssetBtn')}
          </button>
          {assetMenuOpen && (
            <div className="absolute left-0 top-full z-30 mt-1 w-64 border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                data-testid="word-asset-graph"
                onClick={() => handleInsertLabAsset('graph')}
                className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t('wordDocs.assetGraph')}
              </button>
              <button
                type="button"
                data-testid="word-asset-chem"
                onClick={() => handleInsertLabAsset('chem')}
                className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t('wordDocs.assetChem')}
              </button>
              <button
                type="button"
                data-testid="word-asset-table"
                onClick={() => handleInsertLabAsset('table')}
                className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t('wordDocs.assetTable')}
              </button>
              <button
                type="button"
                data-testid="word-asset-image"
                onClick={() => handleInsertLabAsset('image')}
                className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t('wordDocs.assetImage')}
              </button>
              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
              <label className="block w-full cursor-pointer px-3 py-1.5 text-left text-xs font-medium text-blue-700 hover:bg-blue-50 dark:text-cyan-300 dark:hover:bg-slate-800">
                {t('wordDocs.uploadImageBtn')}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml"
                  data-testid="word-upload-image-input"
                  onChange={handleUploadLocalImage}
                  className="sr-only"
                />
              </label>
              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
              <button
                type="button"
                onClick={() => handleInsertLabAsset('pagebreak')}
                className="block w-full px-3 py-1.5 text-left text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                — {t('wordDocs.pageBreakBtn')}
              </button>
            </div>
          )}
        </div>

        {/* Figure Width Quick Switcher (50% / 75% / 100%) */}
        <div className="inline-flex items-center border border-slate-200 bg-slate-50 px-1 py-0.5 text-[10px] dark:border-slate-700 dark:bg-slate-950">
          <span className="mr-1 text-slate-500">{t('wordDocs.figWidthLabel')}:</span>
          {([50, 75, 100] as const).map((pct) => (
            <button
              key={pct}
              type="button"
              data-testid={`word-fig-width-${pct}`}
              onClick={() => handleResizeLatestFigure(pct)}
              className="px-1 font-mono text-slate-700 hover:bg-blue-100 hover:text-blue-800 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {pct}%
            </button>
          ))}
        </div>

        {/* Outdated Asset 1-Click Sync Trigger */}
        {outdatedAssetCount > 0 && (
          <button
            type="button"
            data-testid="word-sync-assets-btn"
            onClick={handleSyncUpdatedAssets}
            className="border border-amber-500 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-400 dark:bg-amber-950/60 dark:text-amber-200"
          >
            🔄 {t('assetBus.syncUpdatedBtn')} ({outdatedAssetCount})
          </button>
        )}
      </div>

      {/* Scientific Formula / Chemistry Search Popover */}
      {sciPickerOpen && (
        <div className="relative z-40">
          <ScientificInsertPopover
            open={sciPickerOpen}
            onClose={() => setSciPickerOpen(false)}
            onInsertSnippet={handleInsertScientificSnippet}
            onInsertCustomChem={(p) => insertHtmlAtCursor(p.wordHtml, p.raw)}
            testIdPrefix="word-sci-picker"
          />
        </div>
      )}

      {/* Optional Find & Replace Strip */}
      {findBarOpen && (
        <div
          data-testid="word-find-bar"
          className="flex flex-wrap items-center gap-2 border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs dark:border-blue-900 dark:bg-blue-950/30"
        >
          <input
            type="text"
            data-testid="word-find-input"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder={t('wordDocs.findPlaceholder')}
            className="w-44 border border-slate-300 bg-white px-2 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
          <input
            type="text"
            data-testid="word-replace-input"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            placeholder={t('wordDocs.replacePlaceholder')}
            className="w-44 border border-slate-300 bg-white px-2 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
          <button
            type="button"
            data-testid="word-replace-all-btn"
            onClick={handleReplaceAll}
            className="bg-blue-700 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-800"
          >
            {t('wordDocs.replaceAllBtn')}
          </button>
          <button
            type="button"
            onClick={() => setFindBarOpen(false)}
            className="ml-auto text-slate-500 hover:text-slate-900"
          >
            ×
          </button>
        </div>
      )}

      {notice && (
        <div
          data-testid="word-docs-notice"
          className="flex items-center justify-between border border-sky-200 bg-sky-50 px-3 py-1 text-xs text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}

      {/* A4 Page Workspace + Optional Left Outline + Optional Right Comments Sidebar */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {outlineOpen && (
          <aside
            data-testid="word-outline-sidebar"
            className="flex flex-col gap-1.5 border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-2"
          >
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {t('wordDocs.outlineTitle')}
            </div>
            {outlineHeadings.length === 0 ? (
              <div className="text-[11px] text-slate-400">{t('wordDocs.noHeadings')}</div>
            ) : (
              <ul className="space-y-1">
                {outlineHeadings.map((h) => (
                  <li key={h.index}>
                    <button
                      type="button"
                      onClick={() => scrollToHeading(h.index)}
                      className={`block w-full truncate text-left text-[11px] text-slate-700 hover:text-blue-700 dark:text-slate-300 dark:hover:text-cyan-400 ${
                        h.level === 1
                          ? 'font-semibold'
                          : h.level === 2
                            ? 'pl-2'
                            : 'pl-4 text-slate-500'
                      }`}
                    >
                      {h.text}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}

        <div
          className={`${editorColSpan} ${
            compactCanvasMode ? 'max-h-[410px] p-3' : 'max-h-[620px] p-5'
          } overflow-auto border border-slate-200 bg-slate-200/70 dark:border-slate-800 dark:bg-slate-950`}
        >
          <div
            data-testid="word-a4-page"
            style={
              zoomPct === 100
                ? undefined
                : {
                    width: `${Math.round((760 * zoomPct) / 100)}px`,
                  }
            }
            className={`mx-auto flex min-h-[760px] w-full max-w-[760px] flex-col justify-between border border-slate-300 bg-white text-slate-900 shadow-md ${
              marginMode === 'standard' ? 'px-7 py-7 xl:px-10' : 'px-5 py-5'
            } ${fontClass}`}
          >
            <div>
              {/* Editable Running Header */}
              <input
                type="text"
                aria-label={t('wordDocs.headerAria')}
                value={headerText}
                onChange={(e) => setHeaderText(e.target.value)}
                className="mb-5 w-full border-b border-slate-200 pb-1.5 text-[11px] text-slate-400 focus:border-blue-400 focus:text-slate-700 focus:outline-none"
              />

              {/* WYSIWYG Document Body (uncontrolled innerHTML so caret NEVER jumps!) */}
              <div
                ref={editorRef}
                data-testid="word-wysiwyg-editor"
                contentEditable
                suppressContentEditableWarning
                onInput={syncFromEditor}
                onKeyUp={saveSelection}
                onMouseUp={saveSelection}
                onBlur={saveSelection}
                className="min-h-[580px] space-y-2.5 text-sm leading-7 text-slate-900 focus:outline-none [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-slate-950 [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-slate-900 [&_h3]:text-sm [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1 [&_td]:text-xs [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:text-xs [&_ul]:list-disc [&_ul]:pl-5"
              />
            </div>

            {/* Editable Running Footer */}
            <div className="mt-8 flex items-center justify-between border-t border-slate-200 pt-2 text-[11px] text-slate-400">
              <input
                type="text"
                aria-label={t('wordDocs.footerAria')}
                value={footerText}
                onChange={(e) => setFooterText(e.target.value)}
                className="w-2/3 bg-transparent text-[11px] text-slate-400 focus:text-slate-700 focus:outline-none"
              />
              <span className="font-mono tabular-nums">
                {t('wordDocs.pageStats', {
                  pages: metrics.estimatedPages,
                  words: metrics.words,
                })}
              </span>
            </div>
          </div>
        </div>

        {commentsOpen && (
          <aside
            data-testid="word-comments-sidebar"
            className="flex flex-col gap-2.5 border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-3"
          >
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {t('wordDocs.commentsTitle')}
            </div>

            <div className="flex gap-1">
              <input
                type="text"
                data-testid="word-comment-input"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddComment();
                }}
                placeholder={t('wordDocs.commentPlaceholder')}
                className="min-w-0 flex-1 border border-slate-300 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                data-testid="word-add-comment-btn"
                onClick={handleAddComment}
                className="bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 dark:bg-cyan-600"
              >
                +
              </button>
            </div>

            <div className="space-y-2 overflow-y-auto">
              {comments.map((c) => (
                <div
                  key={c.id}
                  className={`border p-2 ${
                    c.resolved
                      ? 'border-slate-200 bg-slate-50 opacity-60 dark:border-slate-800 dark:bg-slate-950'
                      : 'border-amber-200 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {c.author}
                    </span>
                    <span className="text-[10px] text-slate-400">{c.timestamp}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                    {c.body}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setComments((prev) =>
                        prev.map((item) =>
                          item.id === c.id ? { ...item, resolved: !item.resolved } : item
                        )
                      )
                    }
                    className="mt-1.5 text-[10px] font-semibold text-blue-700 hover:underline dark:text-cyan-400"
                  >
                    {c.resolved ? t('wordDocs.reopenComment') : t('wordDocs.resolveComment')}
                  </button>
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>
      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={`${(docTitle || 'document').replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.lfword.html`}
        extension=".lfword.html"
        defaultFolderPath="/文書與發表"
        studioToolId="word_docs"
        mimeType="text/html"
        defaultTags={['WordDocs', 'A4']}
        getPayload={() => ({
          content: editorRef.current ? editorRef.current.innerHTML : bodyHtml,
        })}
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

export default WordDocsWindow;
