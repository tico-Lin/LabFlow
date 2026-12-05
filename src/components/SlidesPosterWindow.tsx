// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CanvasElement,
  CanvasSlidePage,
  createPresetSlidesDeck,
  generateAutoPanelLabels,
  LAYOUT_PRESET_SPECS,
  renderCanvasPageToSvg,
  SlidesLayoutPreset,
} from '../engines/authoringStudioEngine';
import {
  assetToRenderableDataUrl,
  getLabAssetById,
  getLabAssets,
  getLatestLabAssetByKind,
  hasNewerAssetVersion,
  LabSharedAsset,
  subscribeLabAssets,
} from '../engines/labAssetBus';
import type { ScientificSnippetItem } from '../engines/scientificInsertEngine';
import { ScientificInsertPopover } from './ScientificInsertPopover';
import type { LabVaultFile } from '../engines/labFileVault';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';
import { useI18n } from '../i18n/I18nContext';

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';
type SlideThemeId = 'academic_white' | 'navy_seminar' | 'warm_slate';

interface SlidesPosterWindowProps {
  windowInstanceId?: string;
  incomingSlidesDraft?: { title: string; slides: CanvasSlidePage[]; nonce: number } | null;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}

const SLIDE_THEMES: Record<SlideThemeId, { bg: string; primaryText: string; accent: string }> = {
  academic_white: { bg: '#ffffff', primaryText: '#0f172a', accent: '#1d4ed8' },
  navy_seminar: { bg: '#0f172a', primaryText: '#f8fafc', accent: '#38bdf8' },
  warm_slate: { bg: '#f8fafc', primaryText: '#1e293b', accent: '#0f766e' },
};

function hydrateSlideLinkedAssets(pages: CanvasSlidePage[]): CanvasSlidePage[] {
  return pages.map((page) => ({
    ...page,
    elements: page.elements.map((el) => {
      if (!el.linkedAssetId) return el;
      const latest = getLabAssetById(el.linkedAssetId);
      if (!latest) return el;
      if (!el.imageDataUrl || (el.linkedAssetVersion ?? 0) === 0) {
        return {
          ...el,
          imageDataUrl: assetToRenderableDataUrl(latest) || el.imageDataUrl,
          linkedAssetVersion: latest.version,
          text: latest.title,
        };
      }
      return el;
    }),
  }));
}

export const SlidesPosterWindow: React.FC<SlidesPosterWindowProps> = ({
  windowInstanceId = 'slides_poster',
  incomingSlidesDraft,
  incomingVaultFile = null,
}) => {
  const { t } = useI18n();
  const storageKey = `labflow.v97.slides.${windowInstanceId}`;
  const lastDraftNonceRef = useRef<number | null>(incomingSlidesDraft?.nonce ?? null);
  const lastVaultNonceRef = useRef<number>(0);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  const savedProject = useMemo(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.slides) && parsed.slides.length > 0) return parsed;
      }
    } catch {
      // ignore corrupted storage
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [preset, setPreset] = useState<SlidesLayoutPreset>(
    savedProject?.preset || 'slides_16_9'
  );
  const [slides, setSlides] = useState<CanvasSlidePage[]>(() =>
    incomingSlidesDraft?.slides?.length
      ? hydrateSlideLinkedAssets(incomingSlidesDraft.slides)
      : savedProject?.slides || createPresetSlidesDeck('slides_16_9')
  );
  const [activeSlideIdx, setActiveSlideIdx] = useState<number>(
    incomingSlidesDraft?.slides?.length ? 0 : savedProject?.activeSlideIdx || 0
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [guideLines, setGuideLines] = useState<{ vCenter: boolean; hCenter: boolean }>({
    vCenter: false,
    hCenter: false,
  });
  const [assetMenuOpen, setAssetMenuOpen] = useState(false);
  const [sciPickerOpen, setSciPickerOpen] = useState(false);
  const [presentMode, setPresentMode] = useState(false);
  const [history, setHistory] = useState<CanvasSlidePage[][]>([]);
  const [future, setFuture] = useState<CanvasSlidePage[][]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [sharedAssets, setSharedAssets] = useState<LabSharedAsset[]>(() => getLabAssets());
  const [lastSavedAt, setLastSavedAt] = useState<string>('');

  const stageRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const activeSlide = slides[activeSlideIdx] ?? slides[0];
  const selectedEl = activeSlide?.elements.find((e) => e.id === selectedId) ?? null;

  const commitSlides = (updater: (prev: CanvasSlidePage[]) => CanvasSlidePage[]) => {
    setSlides((prev) => {
      const next = updater(prev);
      setHistory((h) => [...h.slice(-24), prev]);
      setFuture([]);
      return next;
    });
  };

  // Subscribe to global LabAssetBus for live version-drift detection
  useEffect(() => {
    return subscribeLabAssets((assets) => setSharedAssets([...assets]));
  }, []);

  // Restore saved .lfslides.json from File Manager
  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastVaultNonceRef.current) return;
    lastVaultNonceRef.current = incomingVaultFile.nonce;
    const vf = incomingVaultFile.file;
    const text = vf.textContent ?? (vf.bytes ? new TextDecoder('utf-8').decode(vf.bytes) : '');
    if (!text.trim()) return;
    try {
      const parsed = JSON.parse(text) as {
        preset?: SlidesLayoutPreset;
        slides?: CanvasSlidePage[];
      };
      if (Array.isArray(parsed?.slides) && parsed.slides.length > 0) {
        if (parsed.preset) setPreset(parsed.preset);
        setSlides(hydrateSlideLinkedAssets(parsed.slides));
        setActiveSlideIdx(0);
        setSelectedId(null);
        setNotice(t('fileManager.reopenedNotice', { name: vf.name }));
      }
    } catch {
      // ignore malformed json
    }
  }, [incomingVaultFile, t]);

  // Consume cross-document Markdown -> Slides escalation drafts
  useEffect(() => {
    if (!incomingSlidesDraft || incomingSlidesDraft.nonce === lastDraftNonceRef.current) return;
    lastDraftNonceRef.current = incomingSlidesDraft.nonce;
    const hydrated = hydrateSlideLinkedAssets(incomingSlidesDraft.slides);
    setPreset('slides_16_9');
    commitSlides(() => hydrated);
    setActiveSlideIdx(0);
    setSelectedId(null);
    setEditingTextId(null);
    setNotice(t('slidesPoster.importedMarkdownNotice', { name: incomingSlidesDraft.title }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingSlidesDraft?.nonce]);

  // Per-window localStorage auto-save
  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({ preset, activeSlideIdx, slides })
        );
        const now = new Date();
        setLastSavedAt(
          `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        );
      }
    } catch {
      // ignore quota errors
    }
  }, [preset, activeSlideIdx, slides, storageKey]);

  const outdatedSlidesAssetCount = useMemo(() => {
    void sharedAssets;
    let count = 0;
    for (const page of slides) {
      for (const el of page.elements) {
        if (el.linkedAssetId && hasNewerAssetVersion(el.linkedAssetId, el.linkedAssetVersion)) {
          count += 1;
        }
      }
    }
    return count;
  }, [slides, sharedAssets]);

  const handleSyncUpdatedSlideAssets = () => {
    let count = 0;
    commitSlides((prev) =>
      prev.map((page) => ({
        ...page,
        elements: page.elements.map((el) => {
          if (!el.linkedAssetId) return el;
          const latest = getLabAssetById(el.linkedAssetId);
          if (latest && latest.version > (el.linkedAssetVersion ?? 0)) {
            count += 1;
            return {
              ...el,
              imageDataUrl: assetToRenderableDataUrl(latest) || el.imageDataUrl,
              linkedAssetVersion: latest.version,
              text: latest.title,
            };
          }
          return el;
        }),
      }))
    );
    if (count > 0) {
      setNotice(t('assetBus.syncedNotice', { count }));
    }
  };

  const handlePlaceLiveLabAsset = (slot: 'graph' | 'chem' | 'sem') => {
    const map = {
      graph: { kind: 'graph_svg' as const, assetKind: 'graph_cv' as const, x: 90, y: 120, w: 380, h: 250, fill: '#ffffff', stroke: '#94a3b8' },
      chem: { kind: 'chem_svg' as const, assetKind: 'chem_mol' as const, x: 130, y: 120, w: 340, h: 240, fill: '#ffffff', stroke: '#94a3b8' },
      sem: { kind: 'image_dataurl' as const, assetKind: 'sem_micro' as const, x: 110, y: 130, w: 360, h: 240, fill: '#0f172a', stroke: '#334155' },
    };
    const cfg = map[slot];
    const live = getLatestLabAssetByKind(cfg.kind);
    addElement({
      kind: 'asset',
      assetKind: cfg.assetKind,
      x: cfg.x,
      y: cfg.y,
      width: cfg.w,
      height: cfg.h,
      text: live?.title || slot.toUpperCase(),
      fill: cfg.fill,
      stroke: cfg.stroke,
      strokeWidth: 1.5,
      imageDataUrl: live ? assetToRenderableDataUrl(live) : undefined,
      linkedAssetId: live?.id,
      linkedAssetVersion: live?.version,
    });
  };

  const handleUploadLocalSlideImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      addElement({
        kind: 'asset',
        assetKind: 'local_image',
        x: 110,
        y: 120,
        width: 360,
        height: 240,
        text: file.name,
        fill: '#ffffff',
        stroke: '#94a3b8',
        strokeWidth: 1.2,
        imageDataUrl: dataUrl,
      });
      setNotice(t('slidesPoster.uploadedImageNotice', { name: file.name }));
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveProjectJson = () => {
    const payload = JSON.stringify(
      { version: 'labflow-slides-v97', preset, activeSlideIdx, slides },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `labflow_${preset}_project.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(t('slidesPoster.savedJsonNotice'));
  };

  const handleLoadProjectJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(typeof reader.result === 'string' ? reader.result : '');
        if (Array.isArray(parsed?.slides) && parsed.slides.length > 0) {
          if (parsed.preset && parsed.preset in LAYOUT_PRESET_SPECS) {
            setPreset(parsed.preset as SlidesLayoutPreset);
          }
          commitSlides(() => parsed.slides as CanvasSlidePage[]);
          setActiveSlideIdx(
            Math.max(0, Math.min(parsed.slides.length - 1, Number(parsed.activeSlideIdx) || 0))
          );
          setSelectedId(null);
          setNotice(t('slidesPoster.loadedJsonNotice', { name: file.name }));
        }
      } catch {
        // ignore invalid json
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handlePrintPdf = () => {
    setNotice(t('slidesPoster.printPdfNotice'));
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      try {
        window.print();
      } catch {
        // ignore headless print error
      }
    }
  };

  const handleSwitchPreset = (nextPreset: SlidesLayoutPreset) => {
    setPreset(nextPreset);
    commitSlides(() => createPresetSlidesDeck(nextPreset));
    setActiveSlideIdx(0);
    setSelectedId(null);
    setEditingTextId(null);
  };

  const updateActiveSlide = (fn: (page: CanvasSlidePage) => CanvasSlidePage) => {
    commitSlides((prev) =>
      prev.map((s, idx) => (idx === activeSlideIdx ? fn(s) : s))
    );
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setFuture((f) => [slides, ...f]);
    setSlides(prev);
    setActiveSlideIdx((idx) => Math.min(idx, prev.length - 1));
    setEditingTextId(null);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const [next, ...rest] = future;
    setFuture(rest);
    setHistory((h) => [...h, slides]);
    setSlides(next);
    setEditingTextId(null);
  };

  const handleAddSlide = () => {
    const spec = LAYOUT_PRESET_SPECS[preset];
    const newPage: CanvasSlidePage = {
      id: `slide-${Date.now().toString(36)}`,
      title: `0${slides.length + 1} · ${t('slidesPoster.untitledSlide')}`,
      width: spec.width,
      height: spec.height,
      background: activeSlide.background,
      elements: [
        {
          id: `txt-${Date.now().toString(36)}`,
          kind: 'text',
          x: 44,
          y: 32,
          width: 680,
          height: 44,
          text: `${t('slidesPoster.untitledSlide')} ${slides.length + 1}`,
          fontSize: 24,
          bold: true,
          fill: activeSlide.background === '#0f172a' ? '#f8fafc' : '#0f172a',
          stroke: 'transparent',
          zIndex: 1,
        },
      ],
    };
    commitSlides((prev) => [...prev, newPage]);
    setActiveSlideIdx(slides.length);
    setSelectedId(null);
    setEditingTextId(null);
  };

  const handleDuplicateSlide = () => {
    const copy: CanvasSlidePage = {
      ...activeSlide,
      id: `slide-${Date.now().toString(36)}`,
      title: `${activeSlide.title} (Copy)`,
      elements: activeSlide.elements.map((e) => ({
        ...e,
        id: `${e.id}-c${Date.now().toString(36)}`,
      })),
    };
    commitSlides((prev) => [
      ...prev.slice(0, activeSlideIdx + 1),
      copy,
      ...prev.slice(activeSlideIdx + 1),
    ]);
    setActiveSlideIdx(activeSlideIdx + 1);
  };

  const handleMoveSlide = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= slides.length) return;
    commitSlides((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
    setActiveSlideIdx(target);
  };

  const handleDeleteSlide = (idx: number) => {
    if (slides.length <= 1) return;
    commitSlides((prev) => prev.filter((_, i) => i !== idx));
    setActiveSlideIdx((cur) => Math.max(0, cur >= idx ? cur - 1 : cur));
  };

  const addElement = (partial: Omit<CanvasElement, 'id' | 'zIndex'>) => {
    const maxZ = activeSlide.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
    const created: CanvasElement = {
      ...partial,
      id: `el-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      zIndex: maxZ + 1,
    };
    updateActiveSlide((s) => ({ ...s, elements: [...s.elements, created] }));
    setSelectedId(created.id);
    setAssetMenuOpen(false);
    return created.id;
  };

  const handleDuplicateSelected = () => {
    if (!selectedEl) return;
    addElement({
      kind: selectedEl.kind,
      x: Math.min(activeSlide.width - 40, selectedEl.x + 24),
      y: Math.min(activeSlide.height - 30, selectedEl.y + 24),
      width: selectedEl.width,
      height: selectedEl.height,
      text: selectedEl.text,
      fontSize: selectedEl.fontSize,
      bold: selectedEl.bold,
      fill: selectedEl.fill,
      stroke: selectedEl.stroke,
      strokeWidth: selectedEl.strokeWidth,
      rotation: selectedEl.rotation,
      opacity: selectedEl.opacity,
      assetKind: selectedEl.assetKind,
      imageDataUrl: selectedEl.imageDataUrl,
      linkedAssetId: selectedEl.linkedAssetId,
      linkedAssetVersion: selectedEl.linkedAssetVersion,
    });
  };

  const handleAddAutoPanelLabels = () => {
    const labels = generateAutoPanelLabels(4, activeSlide.width, activeSlide.height);
    updateActiveSlide((s) => ({
      ...s,
      elements: [...s.elements.filter((e) => e.kind !== 'panel_label'), ...labels],
    }));
    setNotice(t('slidesPoster.panelLabelsNotice'));
  };

  const updateElement = (id: string, patch: Partial<CanvasElement>, recordHistory = true) => {
    const apply = (prev: CanvasSlidePage[]) =>
      prev.map((s, idx) =>
        idx === activeSlideIdx
          ? {
              ...s,
              elements: s.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)),
            }
          : s
      );
    if (recordHistory) {
      commitSlides(apply);
    } else {
      setSlides(apply);
    }
  };

  const handleAlignSelected = (
    align: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'
  ) => {
    if (!selectedEl) return;
    const pad = 24;
    if (align === 'left') updateElement(selectedEl.id, { x: pad });
    if (align === 'hcenter')
      updateElement(selectedEl.id, { x: Math.round((activeSlide.width - selectedEl.width) / 2) });
    if (align === 'right')
      updateElement(selectedEl.id, { x: Math.max(0, activeSlide.width - selectedEl.width - pad) });
    if (align === 'top') updateElement(selectedEl.id, { y: pad });
    if (align === 'vcenter')
      updateElement(selectedEl.id, { y: Math.round((activeSlide.height - selectedEl.height) / 2) });
    if (align === 'bottom')
      updateElement(selectedEl.id, { y: Math.max(0, activeSlide.height - selectedEl.height - pad) });
  };

  const handleApplyTheme = (themeId: SlideThemeId) => {
    const theme = SLIDE_THEMES[themeId];
    updateActiveSlide((s) => ({
      ...s,
      background: theme.bg,
      elements: s.elements.map((el) => {
        if (el.kind === 'text' && el.y > 110) {
          return { ...el, fill: theme.primaryText };
        }
        return el;
      }),
    }));
    setNotice(t('slidesPoster.themeAppliedNotice'));
  };

  const handleZOrder = (dir: 'front' | 'back') => {
    if (!selectedEl) return;
    const zs = activeSlide.elements.map((e) => e.zIndex);
    const nextZ = dir === 'front' ? Math.max(...zs) + 1 : Math.min(...zs) - 1;
    updateElement(selectedEl.id, { zIndex: nextZ });
  };

  const handleDeleteSelected = () => {
    if (!selectedEl) return;
    updateActiveSlide((s) => ({
      ...s,
      elements: s.elements.filter((e) => e.id !== selectedEl.id),
    }));
    setSelectedId(null);
    setEditingTextId(null);
  };

  // Keyboard productivity shortcuts (Arrow nudge, Delete, Ctrl+D, Ctrl+Z/Y, Present Esc/Arrows)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (presentMode) {
        if (e.key === 'Escape') {
          setPresentMode(false);
        } else if (e.key === 'ArrowRight' || e.key === ' ') {
          setActiveSlideIdx((idx) => Math.min(slides.length - 1, idx + 1));
        } else if (e.key === 'ArrowLeft') {
          setActiveSlideIdx((idx) => Math.max(0, idx - 1));
        }
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || editingTextId) return;
      if (rootRef.current && !rootRef.current.contains(document.activeElement) && document.activeElement !== document.body) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (!selectedEl) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }
      const step = e.shiftKey ? 10 : 2;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        updateElement(selectedEl.id, { x: Math.max(0, selectedEl.x - step) });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        updateElement(selectedEl.id, { x: Math.min(activeSlide.width - 20, selectedEl.x + step) });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        updateElement(selectedEl.id, { y: Math.max(0, selectedEl.y - step) });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        updateElement(selectedEl.id, { y: Math.min(activeSlide.height - 20, selectedEl.y + step) });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const startDragElement = (
    e: React.PointerEvent,
    el: CanvasElement,
    mode: 'move' | ResizeCorner
  ) => {
    if (editingTextId === el.id) return;
    e.stopPropagation();
    e.preventDefault();
    setSelectedId(el.id);

    const stageRect = stageRef.current?.getBoundingClientRect();
    const scaleX = stageRect && stageRect.width > 0 ? activeSlide.width / stageRect.width : 1;
    const scaleY = stageRect && stageRect.height > 0 ? activeSlide.height / stageRect.height : 1;
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { x: el.x, y: el.y, width: el.width, height: el.height };

    setHistory((h) => [...h.slice(-24), slides]);
    setFuture([]);

    const snap = (v: number) => (snapToGrid ? Math.round(v / 10) * 10 : Math.round(v));

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) * scaleX;
      const dy = (ev.clientY - startY) * scaleY;

      if (mode === 'move') {
        let nx = snap(Math.max(0, Math.min(activeSlide.width - 20, orig.x + dx)));
        let ny = snap(Math.max(0, Math.min(activeSlide.height - 20, orig.y + dy)));

        // Smart center alignment snapping (within 8px of canvas center)
        const centerTargetX = Math.round((activeSlide.width - orig.width) / 2);
        const centerTargetY = Math.round((activeSlide.height - orig.height) / 2);
        const vCenter = Math.abs(nx - centerTargetX) <= 8;
        const hCenter = Math.abs(ny - centerTargetY) <= 8;
        if (vCenter) nx = centerTargetX;
        if (hCenter) ny = centerTargetY;
        setGuideLines({ vCenter, hCenter });

        updateElement(el.id, { x: nx, y: ny }, false);
      } else {
        let nx = orig.x;
        let ny = orig.y;
        let nw = orig.width;
        let nh = orig.height;

        if (mode === 'se' || mode === 'ne') {
          nw = Math.max(32, snap(orig.width + dx));
        } else {
          nw = Math.max(32, snap(orig.width - dx));
          nx = Math.min(orig.x + orig.width - 32, snap(orig.x + dx));
        }

        if (mode === 'se' || mode === 'sw') {
          nh = Math.max(20, snap(orig.height + dy));
        } else {
          nh = Math.max(20, snap(orig.height - dy));
          ny = Math.min(orig.y + orig.height - 20, snap(orig.y + dy));
        }

        updateElement(el.id, { x: nx, y: ny, width: nw, height: nh }, false);
      }
    };

    const onUp = () => {
      setGuideLines({ vCenter: false, hCenter: false });
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleInsertScientificOnCanvas = (snippet: ScientificSnippetItem) => {
    const formulaCount = activeSlide.elements.filter((e) => e.kind === 'text').length;
    const offset = (formulaCount % 3) * 18;
    addElement({
      kind: 'text',
      x: Math.round(activeSlide.width * 0.56),
      y: Math.min(activeSlide.height - 76, Math.round(activeSlide.height * 0.68) + offset),
      width: Math.min(360, Math.round(activeSlide.width * 0.38)),
      height: 50,
      text: snippet.slideText,
      fontSize: 20,
      bold: true,
      fill: activeSlide.background === '#0f172a' ? '#38bdf8' : '#1e3a8a',
      stroke: 'transparent',
    });
    setNotice(t('slidesPoster.insertedFormulaNotice', { item: snippet.slideText }));
  };

  const svgMarkup = useMemo(() => renderCanvasPageToSvg(activeSlide), [activeSlide]);

  const handleExportSvg = () => {
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `labflow_${preset}_${activeSlideIdx + 1}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(t('slidesPoster.exportedSvgNotice'));
  };

  const handleExportPng = () => {
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = activeSlide.width * scale;
    canvas.height = activeSlide.height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      ctx.fillStyle = activeSlide.background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `labflow_${preset}_${activeSlideIdx + 1}_300dpi.png`;
      a.click();
      setNotice(t('slidesPoster.exportedPngNotice'));
    };
    img.src = url;
  };

  const sortedElements = useMemo(
    () => [...activeSlide.elements].sort((a, b) => a.zIndex - b.zIndex),
    [activeSlide.elements]
  );

  const editingEl = editingTextId
    ? activeSlide.elements.find((e) => e.id === editingTextId) ?? null
    : null;

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      data-testid="slides-poster-window"
      className="relative flex flex-col gap-2 focus:outline-none"
    >
      {/* Row 1: Layout Presets, Object Insert & Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center gap-1">
          {/* 3 Layout Presets */}
          {(
            [
              { id: 'slides_16_9', label: t('slidesPoster.presets.slides') },
              { id: 'poster_a0', label: t('slidesPoster.presets.poster') },
              { id: 'figure_panel', label: t('slidesPoster.presets.figure') },
            ] as { id: SlidesLayoutPreset; label: string }[]
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              data-testid={`slides-preset-${p.id}`}
              onClick={() => handleSwitchPreset(p.id)}
              className={`border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                preset === p.id
                  ? 'border-amber-600 bg-amber-50 text-amber-900 dark:border-amber-400 dark:bg-amber-950/50 dark:text-amber-200'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}

          <span className="mx-1 h-4 w-px bg-slate-300 dark:bg-slate-700" />

          {/* Insert Shapes / Text / Arrows / Assets */}
          <button
            type="button"
            data-testid="slides-add-text-btn"
            onClick={() => {
              const id = addElement({
                kind: 'text',
                x: 80,
                y: 90,
                width: 280,
                height: 44,
                text: t('slidesPoster.defaultText'),
                fontSize: 18,
                bold: true,
                fill: activeSlide.background === '#0f172a' ? '#f8fafc' : '#0f172a',
                stroke: 'transparent',
              });
              setEditingTextId(id);
            }}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            + {t('slidesPoster.addText')}
          </button>
          <button
            type="button"
            data-testid="slides-add-rect-btn"
            onClick={() =>
              addElement({
                kind: 'rect',
                x: 120,
                y: 120,
                width: 180,
                height: 110,
                fill: '#eff6ff',
                stroke: '#2563eb',
                strokeWidth: 2,
              })
            }
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            + {t('slidesPoster.addRect')}
          </button>
          <button
            type="button"
            data-testid="slides-add-circle-btn"
            onClick={() =>
              addElement({
                kind: 'circle',
                x: 170,
                y: 140,
                width: 110,
                height: 110,
                fill: '#ecfeff',
                stroke: '#0891b2',
                strokeWidth: 2,
              })
            }
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            + {t('slidesPoster.addCircle')}
          </button>
          <button
            type="button"
            onClick={() =>
              addElement({
                kind: 'arrow',
                x: 160,
                y: 220,
                width: 120,
                height: 24,
                fill: 'transparent',
                stroke: '#0284c7',
                strokeWidth: 3,
              })
            }
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            + {t('slidesPoster.addArrow')}
          </button>

          {/* Insert Lab Asset Dropdown (Live LabAssetBus Real SVG / Image + Local Upload) */}
          <div className="relative">
            <button
              type="button"
              data-testid="slides-add-asset-btn"
              onClick={() => {
                setAssetMenuOpen((v) => !v);
                setSciPickerOpen(false);
              }}
              className="border border-cyan-600 bg-cyan-50 px-2 py-0.5 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100 dark:border-cyan-500 dark:bg-cyan-950/50 dark:text-cyan-200"
            >
              + {t('slidesPoster.insertAsset')} ▾
            </button>
            {assetMenuOpen && (
              <div className="absolute left-0 top-full z-30 mt-1 w-60 border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  data-testid="slides-asset-graph"
                  onClick={() => handlePlaceLiveLabAsset('graph')}
                  className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {t('slidesPoster.assetOptions.graph')}
                </button>
                <button
                  type="button"
                  data-testid="slides-asset-chem"
                  onClick={() => handlePlaceLiveLabAsset('chem')}
                  className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {t('slidesPoster.assetOptions.chem')}
                </button>
                <button
                  type="button"
                  data-testid="slides-asset-sem"
                  onClick={() => handlePlaceLiveLabAsset('sem')}
                  className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {t('slidesPoster.assetOptions.sem')}
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <label className="block w-full cursor-pointer px-3 py-1.5 text-left text-xs font-medium text-blue-700 hover:bg-blue-50 dark:text-cyan-300 dark:hover:bg-slate-800">
                  {t('slidesPoster.uploadImageBtn')}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/svg+xml"
                    data-testid="slides-upload-image-input"
                    onChange={handleUploadLocalSlideImage}
                    className="sr-only"
                  />
                </label>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="slides-sci-picker-btn"
            onClick={() => {
              setSciPickerOpen((v) => !v);
              setAssetMenuOpen(false);
            }}
            className="border border-violet-500 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800 hover:bg-violet-100 dark:border-violet-400 dark:bg-violet-950/50 dark:text-violet-200"
          >
            {t('slidesPoster.formulaInsertBtn')}
          </button>

          <button
            type="button"
            data-testid="slides-auto-labels-btn"
            onClick={handleAddAutoPanelLabels}
            className="border border-indigo-600 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-500 dark:bg-indigo-950/50 dark:text-indigo-200"
          >
            (a)-(d)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {lastSavedAt && (
            <span
              data-testid="slides-autosave-status"
              className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400"
            >
              ✓ {t('assetBus.autoSaved')} {lastSavedAt}
            </span>
          )}
          {outdatedSlidesAssetCount > 0 && (
            <button
              type="button"
              data-testid="slides-sync-assets-btn"
              onClick={handleSyncUpdatedSlideAssets}
              className="border border-amber-500 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-400 dark:bg-amber-950/60 dark:text-amber-200"
            >
              🔄 {t('assetBus.syncUpdatedBtn')} ({outdatedSlidesAssetCount})
            </button>
          )}
          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleUndo}
            title="Undo (Ctrl+Z)"
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
          >
            ↶
          </button>
          <button
            type="button"
            disabled={future.length === 0}
            onClick={handleRedo}
            title="Redo (Ctrl+Y)"
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
          >
            ↷
          </button>
          <button
            type="button"
            data-testid="slides-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="border border-emerald-600 bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            💾 {t('fileManager.saveBtn')}
          </button>
          <button
            type="button"
            data-testid="slides-save-json-btn"
            onClick={handleSaveProjectJson}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {t('slidesPoster.saveJsonBtn')}
          </button>
          <label className="cursor-pointer border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
            {t('slidesPoster.loadJsonBtn')}
            <input
              type="file"
              accept=".json,application/json"
              data-testid="slides-load-json-input"
              onChange={handleLoadProjectJson}
              className="sr-only"
            />
          </label>
          <button
            type="button"
            data-testid="slides-present-btn"
            onClick={() => setPresentMode(true)}
            className="border border-emerald-600 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            ▶ {t('slidesPoster.presentBtn')}
          </button>
          <button
            type="button"
            data-testid="slides-print-pdf-btn"
            onClick={handlePrintPdf}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            PDF
          </button>
          <button
            type="button"
            data-testid="slides-export-svg-btn"
            onClick={handleExportSvg}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            SVG
          </button>
          <button
            type="button"
            data-testid="slides-export-png-btn"
            onClick={handleExportPng}
            className="bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700 dark:bg-cyan-600"
          >
            300 DPI PNG
          </button>
        </div>
      </div>

      {/* Row 2: Ergonomic Alignment, Grid Snap & Slide Theme Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-white px-2.5 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 font-medium text-slate-500">{t('slidesPoster.alignLabel')}:</span>
          {(
            [
              { id: 'left', lbl: '⫤' },
              { id: 'hcenter', lbl: '⫦' },
              { id: 'right', lbl: '⫥' },
              { id: 'top', lbl: '⫠' },
              { id: 'vcenter', lbl: '⫡' },
              { id: 'bottom', lbl: '⫟' },
            ] as { id: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'; lbl: string }[]
          ).map((a) => (
            <button
              key={a.id}
              type="button"
              data-testid={`slides-align-${a.id}`}
              disabled={!selectedEl}
              onClick={() => handleAlignSelected(a.id)}
              title={a.id}
              className="border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-slate-700 hover:bg-blue-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {a.lbl}
            </button>
          ))}
          <button
            type="button"
            data-testid="slides-duplicate-obj-btn"
            disabled={!selectedEl}
            onClick={handleDuplicateSelected}
            className="ml-1 border border-slate-300 bg-slate-50 px-2 py-0.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            {t('slidesPoster.duplicateObjBtn')}
          </button>
          <label className="ml-2 inline-flex cursor-pointer items-center gap-1 text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={snapToGrid}
              onChange={(e) => setSnapToGrid(e.target.checked)}
            />
            {t('slidesPoster.snapGridLabel')}
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-slate-500">{t('slidesPoster.themeLabel')}:</span>
          {(
            [
              { id: 'academic_white', label: t('slidesPoster.themes.white') },
              { id: 'navy_seminar', label: t('slidesPoster.themes.navy') },
              { id: 'warm_slate', label: t('slidesPoster.themes.slate') },
            ] as { id: SlideThemeId; label: string }[]
          ).map((th) => (
            <button
              key={th.id}
              type="button"
              data-testid={`slides-theme-${th.id}`}
              onClick={() => handleApplyTheme(th.id)}
              className="border border-slate-300 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {th.label}
            </button>
          ))}
          <span className="hidden text-[10px] text-slate-400 xl:inline">
            {t('slidesPoster.shortcutsHint')}
          </span>
        </div>
      </div>

      {sciPickerOpen && (
        <div className="relative z-40">
          <ScientificInsertPopover
            open={sciPickerOpen}
            onClose={() => setSciPickerOpen(false)}
            onInsertSnippet={handleInsertScientificOnCanvas}
            onInsertCustomChem={(p) =>
              addElement({
                kind: 'text',
                x: 140,
                y: 160,
                width: 280,
                height: 46,
                text: p.slideText,
                fontSize: 22,
                bold: true,
                fill: activeSlide.background === '#0f172a' ? '#38bdf8' : '#0f172a',
                stroke: 'transparent',
              })
            }
            testIdPrefix="slides-sci-picker"
          />
        </div>
      )}

      {notice && (
        <div
          data-testid="slides-poster-notice"
          className="flex items-center justify-between border border-amber-200 bg-amber-50 px-3 py-1 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}

      {/* Main 3-Pane Canvas Studio */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Left Slide Thumbnails with Visual Mini-SVG Previews */}
        <aside className="flex flex-col gap-2 border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950 lg:col-span-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-300">
            <span>{t('slidesPoster.pagesHeader')}</span>
            <button
              type="button"
              data-testid="slides-add-page-btn"
              onClick={handleAddSlide}
              className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
            >
              + {t('slidesPoster.addPageBtn')}
            </button>
          </div>
          <div className="max-h-[460px] space-y-2 overflow-y-auto">
            {slides.map((s, idx) => (
              <div
                key={s.id}
                className={`border p-1.5 text-[11px] transition-colors ${
                  idx === activeSlideIdx
                    ? 'border-blue-600 bg-blue-50/80 dark:border-cyan-400 dark:bg-cyan-950/40'
                    : 'border-slate-200 bg-white hover:border-slate-400 dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveSlideIdx(idx);
                    setSelectedId(null);
                    setEditingTextId(null);
                  }}
                  className="block w-full text-left"
                >
                  {/* Visual Mini Thumbnail */}
                  <div
                    style={{ aspectRatio: `${s.width} / ${s.height}`, backgroundColor: s.background }}
                    className="pointer-events-none mb-1.5 w-full overflow-hidden border border-slate-200 [&>svg]:h-full [&>svg]:w-full"
                    dangerouslySetInnerHTML={{ __html: renderCanvasPageToSvg(s) }}
                  />
                  <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                    {s.title}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                    {s.elements.length} {t('slidesPoster.objectsUnit')}
                  </div>
                </button>
                <div className="mt-1 flex items-center justify-between text-[10px]">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveSlide(idx, -1)}
                      className="border border-slate-200 px-1 text-slate-500 disabled:opacity-30"
                      title="Move up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={idx === slides.length - 1}
                      onClick={() => handleMoveSlide(idx, 1)}
                      className="border border-slate-200 px-1 text-slate-500 disabled:opacity-30"
                      title="Move down"
                    >
                      ↓
                    </button>
                  </div>
                  {slides.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSlide(idx)}
                      className="text-rose-600 hover:underline"
                    >
                      {t('slidesPoster.deleteBtn')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={handleDuplicateSlide}
            className="border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {t('slidesPoster.duplicateBtn')}
          </button>
        </aside>

        {/* Center Interactive 2D Vector Canvas */}
        <div className="flex flex-col items-center justify-start overflow-auto border border-slate-200 bg-slate-200/70 p-4 dark:border-slate-800 dark:bg-slate-950 lg:col-span-7">
          <div className="mb-1.5 flex w-full items-center justify-between text-[11px] text-slate-500">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {activeSlide.title} · {t('slidesPoster.dblClickHint')}
            </span>
            <span className="font-mono">{LAYOUT_PRESET_SPECS[preset].aspectLabel}</span>
          </div>

          <div
            ref={stageRef}
            data-testid="slides-canvas-stage"
            onClick={() => {
              setSelectedId(null);
              setEditingTextId(null);
            }}
            style={{
              aspectRatio: `${activeSlide.width} / ${activeSlide.height}`,
              backgroundColor: activeSlide.background,
            }}
            className="relative w-full max-w-[780px] select-none overflow-hidden border border-slate-400 shadow-md"
          >
            {/* Vector SVG Visual Base */}
            <div
              className="pointer-events-none absolute inset-0 [&>svg]:h-full [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: svgMarkup }}
            />

            {/* Smart Center Alignment Crosshair Guides */}
            {guideLines.vCenter && (
              <div className="pointer-events-none absolute inset-y-0 left-1/2 z-50 w-px border-l border-dashed border-cyan-500" />
            )}
            {guideLines.hCenter && (
              <div className="pointer-events-none absolute inset-x-0 top-1/2 z-50 h-px border-t border-dashed border-cyan-500" />
            )}

            {/* Interactive Hitboxes for Drag, 4-Corner Resize & Double-Click Inline Text Edit */}
            {sortedElements.map((el) => {
              const isSelected = el.id === selectedId;
              const canEditInline =
                el.kind === 'text' || el.kind === 'panel_label' || el.kind === 'asset';
              return (
                <div
                  key={el.id}
                  data-testid={`canvas-el-${el.id}`}
                  onPointerDown={(e) => startDragElement(e, el, 'move')}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedId(el.id);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (canEditInline) {
                      setSelectedId(el.id);
                      setEditingTextId(el.id);
                    }
                  }}
                  style={{
                    left: `${(el.x / activeSlide.width) * 100}%`,
                    top: `${(el.y / activeSlide.height) * 100}%`,
                    width: `${(el.width / activeSlide.width) * 100}%`,
                    height: `${(el.height / activeSlide.height) * 100}%`,
                    transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                    zIndex: el.zIndex,
                  }}
                  className={`absolute cursor-move transition-shadow ${
                    isSelected
                      ? 'ring-2 ring-blue-600'
                      : 'hover:ring-1 hover:ring-cyan-500/70'
                  }`}
                >
                  {isSelected && editingTextId !== el.id && (
                    <>
                      <span
                        onPointerDown={(e) => startDragElement(e, el, 'nw')}
                        className="absolute -left-1.5 -top-1.5 h-2.5 w-2.5 cursor-nwse-resize border border-white bg-blue-600"
                      />
                      <span
                        onPointerDown={(e) => startDragElement(e, el, 'ne')}
                        className="absolute -right-1.5 -top-1.5 h-2.5 w-2.5 cursor-nesw-resize border border-white bg-blue-600"
                      />
                      <span
                        onPointerDown={(e) => startDragElement(e, el, 'sw')}
                        className="absolute -bottom-1.5 -left-1.5 h-2.5 w-2.5 cursor-nesw-resize border border-white bg-blue-600"
                      />
                      <span
                        onPointerDown={(e) => startDragElement(e, el, 'se')}
                        className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize border border-white bg-blue-600"
                      />
                    </>
                  )}
                </div>
              );
            })}

            {/* Direct Inline Text Editing Overlay right on Canvas */}
            {editingEl && (
              <textarea
                data-testid="slides-inline-text-editor"
                autoFocus
                value={editingEl.text ?? ''}
                onChange={(e) => updateElement(editingEl.id, { text: e.target.value }, false)}
                onBlur={() => setEditingTextId(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
                    setEditingTextId(null);
                  }
                }}
                onClick={(e) => e.stopPropagation()}
                style={{
                  left: `${(editingEl.x / activeSlide.width) * 100}%`,
                  top: `${(editingEl.y / activeSlide.height) * 100}%`,
                  width: `${Math.max(18, (editingEl.width / activeSlide.width) * 100)}%`,
                  height: `${Math.max(10, (editingEl.height / activeSlide.height) * 100)}%`,
                  zIndex: 999,
                }}
                className="absolute resize-none border-2 border-blue-600 bg-white/95 p-1.5 text-xs font-medium text-slate-900 shadow-lg focus:outline-none"
              />
            )}
          </div>
        </div>

        {/* Right Layer & Object Inspector */}
        <aside className="flex flex-col gap-2.5 border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-3">
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {t('slidesPoster.inspectorTitle')}
          </div>

          {selectedEl ? (
            <div className="space-y-2.5">
              <div className="font-mono text-[10px] uppercase text-slate-500">
                {selectedEl.kind} · ({selectedEl.x}, {selectedEl.y}) · {selectedEl.width}×{selectedEl.height}
              </div>

              {(selectedEl.kind === 'text' ||
                selectedEl.kind === 'panel_label' ||
                selectedEl.kind === 'asset') && (
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-500">{t('slidesPoster.textContent')}</span>
                  <textarea
                    rows={3}
                    value={selectedEl.text ?? ''}
                    onChange={(e) => updateElement(selectedEl.id, { text: e.target.value })}
                    className="w-full border border-slate-300 bg-slate-50 p-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              )}

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-500">{t('slidesPoster.fillColor')}</span>
                  <input
                    type="color"
                    value={selectedEl.fill.startsWith('#') ? selectedEl.fill : '#0f172a'}
                    onChange={(e) => updateElement(selectedEl.id, { fill: e.target.value })}
                    className="h-7 w-full cursor-pointer border border-slate-300"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-500">{t('slidesPoster.strokeColor')}</span>
                  <input
                    type="color"
                    value={selectedEl.stroke.startsWith('#') ? selectedEl.stroke : '#334155'}
                    onChange={(e) => updateElement(selectedEl.id, { stroke: e.target.value })}
                    className="h-7 w-full cursor-pointer border border-slate-300"
                  />
                </label>
                {selectedEl.fontSize !== undefined && (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-500">{t('slidesPoster.fontSize')}</span>
                    <input
                      type="number"
                      min={10}
                      max={48}
                      value={selectedEl.fontSize}
                      onChange={(e) =>
                        updateElement(selectedEl.id, {
                          fontSize: Number(e.target.value) || 14,
                        })
                      }
                      className="w-full border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                )}
                {selectedEl.fontSize !== undefined && (
                  <label className="flex items-end pb-1 text-[11px] text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedEl.bold)}
                      onChange={(e) => updateElement(selectedEl.id, { bold: e.target.checked })}
                      className="mr-1.5"
                    />
                    {t('slidesPoster.boldLabel')}
                  </label>
                )}
              </div>

              {/* Rotation (0°-360°) & Opacity (10%-100%) */}
              <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>{t('slidesPoster.rotationLabel')}</span>
                    <span className="font-mono text-[10px]">{selectedEl.rotation ?? 0}°</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={5}
                    data-testid="slides-rotation-input"
                    value={selectedEl.rotation ?? 0}
                    onChange={(e) =>
                      updateElement(selectedEl.id, { rotation: Number(e.target.value) })
                    }
                    className="w-full accent-blue-600"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>{t('slidesPoster.opacityLabel')}</span>
                    <span className="font-mono text-[10px]">
                      {Math.round((selectedEl.opacity ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    data-testid="slides-opacity-input"
                    value={Math.round((selectedEl.opacity ?? 1) * 100)}
                    onChange={(e) =>
                      updateElement(selectedEl.id, { opacity: Number(e.target.value) / 100 })
                    }
                    className="w-full accent-blue-600"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleZOrder('front')}
                  className="border border-slate-300 bg-white px-2 py-1 text-[11px] hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                >
                  {t('slidesPoster.bringFront')}
                </button>
                <button
                  type="button"
                  onClick={() => handleZOrder('back')}
                  className="border border-slate-300 bg-white px-2 py-1 text-[11px] hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                >
                  {t('slidesPoster.sendBack')}
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  className="border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                >
                  {t('slidesPoster.deleteBtn')}
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {t('slidesPoster.selectObjectHint')}
            </p>
          )}

          {/* Layer List (Easy selection of overlapping elements) */}
          <div className="mt-2 border-t border-slate-200 pt-2 dark:border-slate-800">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {t('slidesPoster.layersHeader')} ({sortedElements.length})
            </div>
            <div className="max-h-[180px] space-y-1 overflow-y-auto">
              {[...sortedElements].reverse().map((el) => (
                <button
                  key={el.id}
                  type="button"
                  onClick={() => setSelectedId(el.id)}
                  className={`flex w-full items-center justify-between gap-1 border px-2 py-1 text-left text-[11px] ${
                    el.id === selectedId
                      ? 'border-blue-600 bg-blue-50 font-semibold text-blue-900 dark:border-cyan-400 dark:bg-cyan-950/40 dark:text-cyan-200'
                      : 'border-slate-100 bg-slate-50/70 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                  }`}
                >
                  <span className="truncate">
                    {el.text ? el.text.split('\n')[0] : `${el.kind} #${el.zIndex}`}
                  </span>
                  <span className="shrink-0 font-mono text-[9px] uppercase text-slate-400">
                    {el.kind}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Fullscreen Presentation Mode Overlay */}
      {presentMode && (
        <div
          data-testid="slides-present-overlay"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/95 p-6"
        >
          <div className="mb-3 flex w-full max-w-[1100px] items-center justify-between text-xs text-slate-300">
            <span className="font-semibold">
              {activeSlide.title} ({activeSlideIdx + 1} / {slides.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={activeSlideIdx === 0}
                onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                className="border border-slate-600 px-3 py-1 hover:bg-slate-800 disabled:opacity-40"
              >
                ←
              </button>
              <button
                type="button"
                disabled={activeSlideIdx === slides.length - 1}
                onClick={() => setActiveSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
                className="border border-slate-600 px-3 py-1 hover:bg-slate-800 disabled:opacity-40"
              >
                →
              </button>
              <button
                type="button"
                data-testid="slides-exit-present-btn"
                onClick={() => setPresentMode(false)}
                className="bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700"
              >
                ESC
              </button>
            </div>
          </div>
          <div
            style={{
              aspectRatio: `${activeSlide.width} / ${activeSlide.height}`,
              backgroundColor: activeSlide.background,
            }}
            className="max-h-[82vh] w-full max-w-[1100px] overflow-hidden border border-slate-700 shadow-2xl [&>svg]:h-full [&>svg]:w-full"
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        </div>
      )}
      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={`labflow_slides_${preset}.lfslides.json`}
        extension=".lfslides.json"
        defaultFolderPath="/文書與發表"
        studioToolId="slides_poster"
        mimeType="application/json"
        defaultTags={['Slides', preset]}
        getPayload={() => ({
          content: JSON.stringify(
            {
              schema: 'labflow.slides.v16',
              preset,
              activeSlideIdx,
              slides,
            },
            null,
            2
          ),
          thumbnailUrl: svgMarkup
            ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`
            : undefined,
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

export default SlidesPosterWindow;
