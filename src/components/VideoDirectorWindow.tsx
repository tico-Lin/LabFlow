// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addClipToTrack,
  AnnotationKind,
  createBlankVideoProject,
  createSampleVideoProject,
  createTimelapseClip,
  createTimelineClip,
  deleteClip,
  deserializeVideoProject,
  exportSrtSubtitles,
  findClipInProject,
  formatTimecode,
  makeVideoId,
  MediaPoolAsset,
  MediaRenderSource,
  moveClip,
  parseSrtSubtitles,
  parseTelemetryCsv,
  renderTimelineFrame,
  rippleDeleteClip,
  sampleTelemetryAtTime,
  serializeVideoProject,
  splitClipAtTime,
  TelemetrySeries,
  TimelineClip,
  trimClipEdge,
  updateClipProps,
  VIDEO_PROJECT_PRESETS,
  VideoProject,
  VideoProjectPreset,
  VideoTransitionType,
} from '../engines/videoDirectorEngine';
import {
  getFileExtension,
  importBrowserFilesToVault,
  LabVaultFile,
  registerVaultFiles,
} from '../engines/labFileVault';
import {
  assetToRenderableDataUrl,
  getLabAssets,
  LabSharedAsset,
  publishLabAsset,
  subscribeLabAssets,
} from '../engines/labAssetBus';
import { decodeRasterTiff } from '../engines/microscopyProEngine';
import { useI18n } from '../i18n/I18nContext';
import { WorkspaceFilePickerModal } from './WorkspaceFilePickerModal';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';
import { VideoClipInspector } from './VideoClipInspector';
import { VideoTimelinePanel } from './VideoTimelinePanel';

interface VideoDirectorWindowProps {
  compactCanvasMode?: boolean;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}

type LeftBinTab = 'media' | 'effects' | 'subtitles_hud';

const MAX_HISTORY = 30;

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function uint8ToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

async function decodeTiffBytesToDataUrl(bytes: Uint8Array): Promise<{ url: string; width: number; height: number } | null> {
  try {
    const decoded = await decodeRasterTiff(bytes);
    if (!decoded.ok || decoded.width <= 0 || decoded.height <= 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = decoded.width;
    canvas.height = decoded.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const imgData = new ImageData(new Uint8ClampedArray(decoded.rgba), decoded.width, decoded.height);
    ctx.putImageData(imgData, 0, 0);
    return { url: canvas.toDataURL('image/png'), width: decoded.width, height: decoded.height };
  } catch {
    return null;
  }
}

export const VideoDirectorWindow: React.FC<VideoDirectorWindowProps> = ({
  compactCanvasMode = false,
  incomingVaultFile = null,
}) => {
  const { t } = useI18n();

  // Clean Real-Data-First state: starts at clean 4-card stage until user opens/creates/loads project
  const [hasActiveProject, setHasActiveProject] = useState(false);
  const [project, setProject] = useState<VideoProject>(() => createBlankVideoProject('720p_30'));
  const [undoStack, setUndoStack] = useState<VideoProject[]>([]);
  const [redoStack, setRedoStack] = useState<VideoProject[]>([]);

  // Transport & Editor UI State
  const [playheadSec, setPlayheadSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopEnabled, setLoopEnabled] = useState(true);
  const [muted, setMuted] = useState(false);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>([]);
  const [timelapseFps, setTimelapseFps] = useState(2);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [zoomPxPerSec, setZoomPxPerSec] = useState(55);
  const [leftTab, setLeftTab] = useState<LeftBinTab>('media');
  const [showLeftBin, setShowLeftBin] = useState(!compactCanvasMode);
  const [showInspector, setShowInspector] = useState(!compactCanvasMode);

  // Dropdowns, Modals & Progress
  const [blankPresetId, setBlankPresetId] = useState<VideoProjectPreset['id']>('1080p_30');
  const [sampleMenuOpen, setSampleMenuOpen] = useState(false);
  const [assetMenuOpen, setAssetMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportMenuAlign, setExportMenuAlign] = useState<'left' | 'right'>('right');
  const [vaultPickerOpen, setVaultPickerOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardFrames, setWizardFrames] = useState<{ name: string; url: string }[]>([]);
  const [wizardCsv, setWizardCsv] = useState<TelemetrySeries | null>(null);
  const [wizardFps, setWizardFps] = useState(2);
  const [exportProgressPct, setExportProgressPct] = useState<number | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [labAssets, setLabAssets] = useState<LabSharedAsset[]>(() =>
    getLabAssets().filter((a) => a.kind !== 'table_html')
  );
  const [mediaLoadTick, setMediaLoadTick] = useState(0);

  // Refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaCacheRef = useRef<Map<string, MediaRenderSource>>(new Map());
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const wizardImgInputRef = useRef<HTMLInputElement | null>(null);
  const wizardCsvInputRef = useRef<HTMLInputElement | null>(null);
  const lastHandledVaultNonceRef = useRef<number>(0);
  const playheadRef = useRef<number>(0);
  playheadRef.current = playheadSec;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  // Auto-collapse side panes when entering Tile 2-Up compact mode (preserves all editor state!)
  useEffect(() => {
    if (compactCanvasMode) {
      setShowInspector(false);
      setShowLeftBin(false);
    }
  }, [compactCanvasMode]);

  // Subscribe to Global LabAssetBus
  useEffect(() => {
    return subscribeLabAssets((assets) => {
      setLabAssets(assets.filter((a) => a.kind !== 'table_html'));
    });
  }, []);

  // Commit project mutation with 30-step Undo/Redo
  const commitProject = useCallback((updater: (prev: VideoProject) => VideoProject) => {
    setProject((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      setUndoStack((hist) => [...hist.slice(-(MAX_HISTORY - 1)), prev]);
      setRedoStack([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((hist) => {
      if (hist.length === 0) return hist;
      const previous = hist[hist.length - 1];
      setProject((cur) => {
        setRedoStack((r) => [...r.slice(-(MAX_HISTORY - 1)), cur]);
        return previous;
      });
      return hist.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((hist) => {
      if (hist.length === 0) return hist;
      const restored = hist[hist.length - 1];
      setProject((cur) => {
        setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), cur]);
        return restored;
      });
      return hist.slice(0, -1);
    });
  }, []);

  // Hydrate image/video elements into mediaCacheRef whenever mediaPool changes
  useEffect(() => {
    const cache = mediaCacheRef.current;
    const ensureImage = (key: string, url: string) => {
      if (cache.has(key)) return;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        cache.set(key, img);
        setMediaLoadTick((n) => n + 1);
      };
      img.src = url;
    };

    for (const asset of project.mediaPool) {
      if (asset.kind === 'image_sequence' && asset.frameUrls) {
        asset.frameUrls.forEach((url, idx) => ensureImage(`${asset.id}#${idx}`, url));
        if (asset.frameUrls[0]) ensureImage(asset.id, asset.frameUrls[0]);
      } else if ((asset.kind === 'image' || asset.kind === 'lab_asset') && asset.srcUrl) {
        ensureImage(asset.id, asset.srcUrl);
      } else if (asset.kind === 'video' && asset.srcUrl && !cache.has(asset.id)) {
        const vid = document.createElement('video');
        vid.src = asset.srcUrl;
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        vid.onloadeddata = () => {
          cache.set(asset.id, vid);
          setMediaLoadTick((n) => n + 1);
        };
        cache.set(asset.id, vid);
      }
    }
  }, [project.mediaPool]);

  // Deterministic Canvas 2D Program Monitor render
  useEffect(() => {
    if (!hasActiveProject) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderTimelineFrame(ctx, project, playheadSec, mediaCacheRef.current);
  }, [hasActiveProject, project, playheadSec, mediaLoadTick]);

  // Playback loop via requestAnimationFrame
  useEffect(() => {
    if (!isPlaying || !hasActiveProject) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setPlayheadSec((prev) => {
        const next = prev + dt;
        if (next >= project.durationSec) {
          if (loopEnabled) return 0;
          setIsPlaying(false);
          return project.durationSec;
        }
        return Math.round(next * 1000) / 1000;
      });
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, hasActiveProject, project.durationSec, loopEnabled]);

  // Selected clip lookup
  const selectedClip = useMemo(() => {
    if (!selectedClipId) return null;
    return findClipInProject(project, selectedClipId)?.clip ?? null;
  }, [project, selectedClipId]);

  const subtitleClips = useMemo(() => {
    const t1 = project.tracks.find((tr) => tr.kind === 'subtitle');
    return t1 ? [...t1.clips].sort((a, b) => a.startSec - b.startSec) : [];
  }, [project.tracks]);

  // NLE Actions
  const handleSplitAtPlayhead = useCallback(() => {
    // If selectedClipId is not under playhead, fall back to any active clip on V1 or any track under playhead
    let targetId = selectedClipId;
    if (targetId) {
      const found = findClipInProject(project, targetId);
      if (
        !found ||
        playheadSec <= found.clip.startSec + 0.05 ||
        playheadSec >= found.clip.startSec + found.clip.durationSec - 0.05
      ) {
        targetId = null;
      }
    }
    if (!targetId) {
      for (const tr of project.tracks) {
        if (tr.locked) continue;
        const active = tr.clips.find(
          (c) => playheadSec > c.startSec + 0.05 && playheadSec < c.startSec + c.durationSec - 0.05
        );
        if (active) {
          targetId = active.id;
          break;
        }
      }
    }
    if (!targetId) {
      showToast(t('videoDirector.toastSplitNeedClip'));
      return;
    }

    const res = splitClipAtTime(project, targetId, playheadSec);
    if (!res) {
      showToast(t('videoDirector.toastSplitNeedClip'));
      return;
    }
    commitProject(() => res.project);
    setSelectedClipId(res.rightClipId);
    showToast(t('videoDirector.toastSplitDone', { time: playheadSec.toFixed(2) }));
  }, [selectedClipId, project, playheadSec, commitProject, showToast, t]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedClipId) return;
    commitProject((prev) => deleteClip(prev, selectedClipId));
    setSelectedClipId(null);
  }, [selectedClipId, commitProject]);

  const handleRippleDeleteSelected = useCallback(() => {
    if (!selectedClipId) return;
    commitProject((prev) => rippleDeleteClip(prev, selectedClipId));
    setSelectedClipId(null);
    showToast(t('videoDirector.toastRippleDone'));
  }, [selectedClipId, commitProject, showToast, t]);

  // Keyboard shortcuts: Space (play/pause), S (split), Ctrl+Z / Ctrl+Y
  useEffect(() => {
    if (!hasActiveProject) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditing) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasActiveProject, handleSplitAtPlayhead, handleUndo, handleRedo]);

  // Real File Ingestion (Local / Vault / Dispatch)
  const ingestVaultFiles = useCallback(
    async (vaultFiles: LabVaultFile[]) => {
      if (vaultFiles.length === 0) return;

      const addedAssets: MediaPoolAsset[] = [];
      const importedSubtitles: TimelineClip[] = [];
      let loadedProject: VideoProject | null = null;
      let boundTelemetry: TelemetrySeries | null = null;

      // Sort filenames naturally so multi-frame image sequences order chronologically
      const sorted = [...vaultFiles].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      );

      for (const vf of sorted) {
        const lower = vf.name.toLowerCase();
        const ext = getFileExtension(vf.name);

        if ((lower.endsWith('.lfvid.json') || lower.endsWith('.lfvid')) && vf.textContent) {
          try {
            loadedProject = deserializeVideoProject(vf.textContent);
          } catch {
            // ignore malformed
          }
          continue;
        }

        if ((ext === 'srt' || ext === 'vtt') && vf.textContent) {
          importedSubtitles.push(...parseSrtSubtitles(vf.textContent, 'track-t1'));
          continue;
        }

        if ((ext === 'csv' || ext === 'tsv' || ext === 'txt') && vf.textContent) {
          const parsed = parseTelemetryCsv(vf.textContent, vf.name.replace(/\.[^.]+$/, ''), vf.name);
          if (parsed) boundTelemetry = parsed;
          continue;
        }

        if (ext === 'tif' || ext === 'tiff') {
          if (vf.bytes) {
            const decoded = await decodeTiffBytesToDataUrl(vf.bytes);
            if (decoded) {
              addedAssets.push({
                id: makeVideoId('media'),
                name: vf.name,
                kind: 'image',
                durationSec: 4,
                width: decoded.width,
                height: decoded.height,
                srcUrl: decoded.url,
                mimeType: 'image/png',
                vaultFileId: vf.id,
                addedAt: new Date().toISOString(),
              });
            }
          }
          continue;
        }

        if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'svg'].includes(ext)) {
          let srcUrl = vf.thumbnailUrl;
          if (!srcUrl && vf.bytes) {
            const mime =
              ext === 'jpg' || ext === 'jpeg'
                ? 'image/jpeg'
                : ext === 'svg'
                  ? 'image/svg+xml'
                  : `image/${ext}`;
            srcUrl = uint8ToDataUrl(vf.bytes, mime);
          } else if (!srcUrl && ext === 'svg' && vf.textContent) {
            srcUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(vf.textContent)}`;
          }
          if (srcUrl) {
            addedAssets.push({
              id: makeVideoId('media'),
              name: vf.name,
              kind: 'image',
              durationSec: 4,
              srcUrl,
              mimeType: ext === 'svg' ? 'image/svg+xml' : `image/${ext}`,
              vaultFileId: vf.id,
              addedAt: new Date().toISOString(),
            });
          }
          continue;
        }

        if (['mp4', 'webm', 'mov'].includes(ext) && vf.bytes) {
          const mime = ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4';
          const blob = new Blob([new Uint8Array(vf.bytes)], { type: mime });
          const srcUrl = URL.createObjectURL(blob);
          addedAssets.push({
            id: makeVideoId('media'),
            name: vf.name,
            kind: 'video',
            durationSec: 8,
            srcUrl,
            mimeType: mime,
            vaultFileId: vf.id,
            addedAt: new Date().toISOString(),
          });
          continue;
        }

        if (['mp3', 'wav', 'ogg'].includes(ext) && vf.bytes) {
          const mime = ext === 'wav' ? 'audio/wav' : ext === 'ogg' ? 'audio/ogg' : 'audio/mpeg';
          const blob = new Blob([new Uint8Array(vf.bytes)], { type: mime });
          const srcUrl = URL.createObjectURL(blob);
          addedAssets.push({
            id: makeVideoId('media'),
            name: vf.name,
            kind: 'audio',
            durationSec: 10,
            srcUrl,
            mimeType: mime,
            vaultFileId: vf.id,
            addedAt: new Date().toISOString(),
          });
        }
      }

      if (loadedProject) {
        setHasActiveProject(true);
        setProject(loadedProject);
        setUndoStack([]);
        setRedoStack([]);
        setPlayheadSec(0);
        setSelectedClipId(loadedProject.tracks[0]?.clips[0]?.id ?? null);
        showToast(t('videoDirector.toastLoadedProject', { name: loadedProject.name }));
        return;
      }

      if (addedAssets.length > 0 || importedSubtitles.length > 0 || boundTelemetry) {
        setHasActiveProject(true);
        commitProject((prev) => {
          let next: VideoProject = {
            ...prev,
            mediaPool: [...prev.mediaPool, ...addedAssets],
            telemetrySeries: boundTelemetry
              ? [...prev.telemetrySeries, boundTelemetry]
              : prev.telemetrySeries,
          };

          // Auto-place multiple images as a ready-to-play timelapse on V1 if V1 is empty
          const imageAssets = addedAssets.filter((a) => a.kind === 'image');
          const v1 = next.tracks.find((tr) => tr.kind === 'video');
          if (imageAssets.length >= 2 && v1 && v1.clips.length === 0) {
            const tlClip = createTimelapseClip(
              imageAssets.map((a) => a.id),
              timelapseFps,
              `Timelapse (${imageAssets.length}f)`,
              v1.id,
              0
            );
            next = addClipToTrack(next, v1.id, tlClip);
          } else if (addedAssets.length === 1 && v1 && v1.clips.length === 0) {
            const first = addedAssets[0];
            const targetTrackId = first.kind === 'audio' ? 'track-a1' : v1.id;
            const clip = createTimelineClip({
              trackId: targetTrackId,
              mediaId: first.id,
              kind: first.kind === 'audio' ? 'audio' : first.kind === 'video' ? 'video' : 'image',
              name: first.name,
              startSec: 0,
              durationSec: first.durationSec,
            });
            next = addClipToTrack(next, targetTrackId, clip);
          }

          if (boundTelemetry) {
            const hudClip = createTimelineClip({
              trackId: 'track-fx',
              kind: 'annotation',
              name: `HUD: ${boundTelemetry.title}`,
              startSec: 0,
              durationSec: Math.max(8, next.durationSec),
              annotationSpec: {
                kind: 'telemetry_hud',
                xPct: 0.68,
                yPct: 0.04,
                fontSize: 22,
                color: '#38bdf8',
                telemetrySeriesId: boundTelemetry.id,
              },
            });
            next = addClipToTrack(next, 'track-fx', hudClip);
          }

          for (const sub of importedSubtitles) {
            next = addClipToTrack(next, 'track-t1', sub);
          }
          return next;
        });

        if (importedSubtitles.length > 0) {
          showToast(t('videoDirector.toastImportedSrt', { count: importedSubtitles.length }));
        } else if (boundTelemetry) {
          showToast(
            t('videoDirector.toastCsvBound', {
              name: boundTelemetry.title,
              points: boundTelemetry.points.length,
            })
          );
        } else {
          showToast(t('videoDirector.toastImportedMedia', { count: addedAssets.length }));
        }
      }
    },
    [commitProject, showToast, t, timelapseFps]
  );

  // Handle incoming vault dispatch from Left Project Explorer
  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastHandledVaultNonceRef.current) return;
    lastHandledVaultNonceRef.current = incomingVaultFile.nonce;
    void ingestVaultFiles([incomingVaultFile.file]);
  }, [incomingVaultFile, ingestVaultFiles]);

  const handleLocalFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const registered = await importBrowserFilesToVault(fileList, 'local-upload');
    await ingestVaultFiles(registered);
  };

  // Load Sample Project (Secondary dropdown only)
  const handleLoadSample = (preset: 'insitu_timelapse') => {
    const sample = createSampleVideoProject(preset);
    setHasActiveProject(true);
    setProject(sample);
    setUndoStack([]);
    setRedoStack([]);
    setPlayheadSec(3.5);
    setSelectedClipId(sample.tracks[0]?.clips[0]?.id ?? null);
    setSampleMenuOpen(false);
    showToast(t('videoDirector.toastSampleLoaded'));
  };

  // Create Blank Project Timeline
  const handleCreateBlankProject = (presetId: VideoProjectPreset['id']) => {
    const fresh = createBlankVideoProject(presetId, 'LabFlow Timeline Project');
    setHasActiveProject(true);
    setProject(fresh);
    setUndoStack([]);
    setRedoStack([]);
    setPlayheadSec(0);
    setSelectedClipId(null);
  };

  // Add Media Pool item onto appropriate timeline track
  const handleAddMediaToTimeline = (asset: MediaPoolAsset) => {
    const trackId =
      asset.kind === 'audio'
        ? 'track-a1'
        : asset.kind === 'lab_asset'
          ? 'track-v2'
          : 'track-v1';
    const track = project.tracks.find((tr) => tr.id === trackId);
    const tailEnd = track
      ? track.clips.reduce((acc, c) => Math.max(acc, c.startSec + c.durationSec), 0)
      : 0;
    const clip = createTimelineClip({
      trackId,
      mediaId: asset.id,
      kind:
        asset.kind === 'audio'
          ? 'audio'
          : asset.kind === 'video'
            ? 'video'
            : asset.kind === 'image_sequence'
              ? 'image_sequence'
              : asset.kind === 'lab_asset'
                ? 'overlay_pip'
                : 'image',
      name: asset.name,
      startSec: tailEnd,
      durationSec: asset.durationSec || 4,
      fps: asset.fps,
      transform:
        asset.kind === 'lab_asset'
          ? { x: -0.25, y: 0.22, scale: 0.85, rotationDeg: 0 }
          : { x: 0, y: 0, scale: 1, rotationDeg: 0 },
    });
    commitProject((prev) => addClipToTrack(prev, trackId, clip));
    setSelectedClipId(clip.id);
  };

  // Combine selected images in Media Pool into a single Time-lapse clip
  const handleBuildTimelapseFromSelected = () => {
    const imgIds = selectedMediaIds.filter((id) =>
      project.mediaPool.some((m) => m.id === id && (m.kind === 'image' || m.kind === 'lab_asset'))
    );
    const idsToUse =
      imgIds.length >= 2
        ? imgIds
        : project.mediaPool
            .filter((m) => m.kind === 'image' || m.kind === 'lab_asset')
            .map((m) => m.id);
    if (idsToUse.length === 0) return;

    const v1 = project.tracks.find((tr) => tr.kind === 'video');
    const tailEnd = v1 ? v1.clips.reduce((acc, c) => Math.max(acc, c.startSec + c.durationSec), 0) : 0;
    const clip = createTimelapseClip(
      idsToUse,
      timelapseFps,
      `Timelapse (${idsToUse.length}f @ ${timelapseFps}fps)`,
      'track-v1',
      tailEnd
    );
    commitProject((prev) => addClipToTrack(prev, 'track-v1', clip));
    setSelectedClipId(clip.id);
  };

  // Pull Global LabAssetBus asset into Media Pool & V2 Overlay
  const handleInsertLabAsset = (asset: LabSharedAsset) => {
    const dataUrl = assetToRenderableDataUrl(asset);
    if (!dataUrl) return;
    const mediaItem: MediaPoolAsset = {
      id: makeVideoId('labmedia'),
      name: asset.title,
      kind: 'lab_asset',
      durationSec: 6,
      srcUrl: dataUrl,
      labAssetId: asset.id,
      mimeType: asset.kind === 'image_dataurl' ? 'image/png' : 'image/svg+xml',
      addedAt: new Date().toISOString(),
    };
    const pipClip = createTimelineClip({
      trackId: 'track-v2',
      mediaId: mediaItem.id,
      kind: 'overlay_pip',
      name: asset.title,
      startSec: Math.max(0, Math.round(playheadSec * 10) / 10),
      durationSec: 6,
      opacity: 0.94,
      transitionIn: 'slide_up',
      transitionDurationSec: 0.4,
      transform: { x: 0.25, y: 0.22, scale: 0.82, rotationDeg: 0 },
    });
    setHasActiveProject(true);
    commitProject((prev) =>
      addClipToTrack({ ...prev, mediaPool: [...prev.mediaPool, mediaItem] }, 'track-v2', pipClip)
    );
    setSelectedClipId(pipClip.id);
    setAssetMenuOpen(false);
    showToast(t('videoDirector.toastAssetAdded', { name: asset.title }));
  };

  // Add Scientific Overlay onto FX Track
  const handleAddAnnotation = (kind: AnnotationKind) => {
    const start = Math.round(playheadSec * 10) / 10;
    const duration = Math.min(6, Math.max(3, project.durationSec - start));
    const defaults: Record<AnnotationKind, { name: string; spec: NonNullable<TimelineClip['annotationSpec']> }> = {
      timecode: {
        name: 'Dynamic Timecode',
        spec: { kind: 'timecode', prefix: 't = ', unit: 's', xPct: 0.03, yPct: 0.04, fontSize: 30, color: '#f8fafc' },
      },
      scale_bar: {
        name: 'Scale Bar 10 µm',
        spec: { kind: 'scale_bar', scaleBarLengthLabel: '10 µm', scaleBarWidthPct: 0.14, xPct: 0.8, yPct: 0.84, fontSize: 22, color: '#ffffff' },
      },
      arrow: {
        name: 'Callout Arrow',
        spec: { kind: 'arrow', text: 'Reaction Interface', xPct: 0.25, yPct: 0.35, endXPct: 0.45, endYPct: 0.55, fontSize: 24, color: '#facc15' },
      },
      text_box: {
        name: 'Title Callout',
        spec: { kind: 'text_box', text: 'In-Situ Operando Observation', xPct: 0.06, yPct: 0.16, fontSize: 30, color: '#ffffff' },
      },
      telemetry_hud: {
        name: 'Live Telemetry HUD',
        spec: {
          kind: 'telemetry_hud',
          xPct: 0.68,
          yPct: 0.04,
          fontSize: 22,
          color: '#38bdf8',
          telemetrySeriesId: project.telemetrySeries[0]?.id,
        },
      },
    };
    const preset = defaults[kind];
    const clip = createTimelineClip({
      trackId: 'track-fx',
      kind: 'annotation',
      name: preset.name,
      startSec: start,
      durationSec: duration,
      annotationSpec: preset.spec,
    });
    commitProject((prev) => addClipToTrack(prev, 'track-fx', clip));
    setSelectedClipId(clip.id);
  };

  // Add Subtitle on T1 Track
  const handleAddSubtitle = () => {
    const start = Math.round(playheadSec * 10) / 10;
    const clip = createTimelineClip({
      trackId: 'track-t1',
      kind: 'subtitle',
      name: 'New Subtitle',
      startSec: start,
      durationSec: 3.5,
      subtitleText: 'Operando observation caption',
      subtitleFontSize: 34,
      subtitleColor: '#ffffff',
    });
    commitProject((prev) => addClipToTrack(prev, 'track-t1', clip));
    setSelectedClipId(clip.id);
  };

  // Apply transition to selected clip
  const handleApplyTransition = (transitionIn: VideoTransitionType) => {
    const targetId = selectedClipId ?? project.tracks[0]?.clips[0]?.id;
    if (!targetId) return;
    commitProject((prev) => updateClipProps(prev, targetId, { transitionIn }));
    setSelectedClipId(targetId);
  };

  // Publish current Program Monitor frame to Global LabAssetBus
  const handlePublishKeyframe = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) renderTimelineFrame(ctx, project, playheadSec, mediaCacheRef.current);
    const dataUrl = canvas.toDataURL('image/png');
    publishLabAsset({
      id: `video-frame-${project.id}`,
      kind: 'image_dataurl',
      title: `${project.name} (${formatTimecode(playheadSec, project.fps)})`,
      sourceTool: 'Video Director',
      content: dataUrl,
    });
    showToast(t('videoDirector.toastPublishedAsset'));
  };

  // Exports: PNG, SRT, LFVID.JSON, Vault Save, and real MediaRecorder WebM
  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) renderTimelineFrame(ctx, project, playheadSec, mediaCacheRef.current);
    canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, `${project.name.replace(/\s+/g, '_')}_frame.png`);
    }, 'image/png');
    setExportMenuOpen(false);
    showToast(t('videoDirector.toastExportedPng'));
  };

  const handleExportSrt = () => {
    const srt = exportSrtSubtitles(subtitleClips);
    const blob = new Blob([srt || '1\n00:00:00,000 --> 00:00:03,000\nLabFlow Video\n'], {
      type: 'text/plain;charset=utf-8',
    });
    downloadBlob(blob, `${project.name.replace(/\s+/g, '_')}.srt`);
    setExportMenuOpen(false);
    showToast(t('videoDirector.toastExportedSrt'));
  };

  const handleExportProjectJson = () => {
    const json = serializeVideoProject(project);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `${project.name.replace(/\s+/g, '_')}.lfvid.json`);
    setExportMenuOpen(false);
    showToast(t('videoDirector.toastExportedProject'));
  };

  const handleSaveToVault = () => {
    const json = serializeVideoProject(project);
    const fileName = `${project.name.replace(/[^\w\-.]+/g, '_')}.lfvid.json`;
    registerVaultFiles([
      {
        name: fileName,
        textContent: json,
        source: 'local-upload',
        metaSummary: `${project.width}×${project.height} · ${project.durationSec.toFixed(1)}s`,
      },
    ]);
    setExportMenuOpen(false);
    showToast(t('videoDirector.toastSavedVault'));
  };

  const handleExportWebm = async () => {
    setExportMenuOpen(false);
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      handleExportPng();
      showToast(t('videoDirector.toastWebmUnsupported'));
      return;
    }

    const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    if (!mimeType) {
      handleExportPng();
      showToast(t('videoDirector.toastWebmUnsupported'));
      return;
    }

    try {
      setIsPlaying(false);
      setExportProgressPct(1);
      const exportFps = Math.min(30, Math.max(12, project.fps));
      const stream = canvas.captureStream(exportFps);
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_500_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const finished = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      recorder.start();
      const ctx = canvas.getContext('2d');
      const totalDur = Math.max(1, project.durationSec);
      const totalFrames = Math.max(10, Math.min(360, Math.ceil(totalDur * Math.min(15, exportFps))));
      const dt = totalDur / totalFrames;

      for (let i = 0; i <= totalFrames; i += 1) {
        const tCur = Math.min(totalDur, i * dt);
        if (ctx) renderTimelineFrame(ctx, project, tCur, mediaCacheRef.current);
        setPlayheadSec(Math.round(tCur * 100) / 100);
        setExportProgressPct(Math.min(99, Math.round((i / totalFrames) * 100)));
        await new Promise((r) => setTimeout(r, Math.max(16, Math.round(1000 / Math.min(20, exportFps)))));
      }

      recorder.stop();
      const blob = await finished;
      stream.getTracks().forEach((tr) => tr.stop());
      downloadBlob(blob, `${project.name.replace(/\s+/g, '_')}.webm`);
      setExportProgressPct(null);
      showToast(t('videoDirector.toastExportedWebm'));
    } catch {
      setExportProgressPct(null);
      handleExportPng();
      showToast(t('videoDirector.toastWebmUnsupported'));
    }
  };

  // In-Situ Sync Wizard file handlers
  const handleWizardImagesUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const sorted = Array.from(files).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
    const loaded: { name: string; url: string }[] = [];
    for (const file of sorted) {
      const ext = getFileExtension(file.name);
      const buf = new Uint8Array(await file.arrayBuffer());
      if (ext === 'tif' || ext === 'tiff') {
        const dec = await decodeTiffBytesToDataUrl(buf);
        if (dec) loaded.push({ name: file.name, url: dec.url });
      } else {
        const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext || 'png'}`;
        loaded.push({ name: file.name, url: uint8ToDataUrl(buf, mime) });
      }
    }
    setWizardFrames(loaded);
  };

  const handleWizardCsvUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const f = files[0];
    const text = await f.text();
    const parsed = parseTelemetryCsv(text, f.name.replace(/\.[^.]+$/, ''), f.name);
    if (parsed) setWizardCsv(parsed);
  };

  const handleWizardBuild = () => {
    if (wizardFrames.length === 0 && !wizardCsv) return;
    const base = createBlankVideoProject('720p_30', 'In-Situ Synced Timelapse');
    const nowIso = new Date().toISOString();
    const seqId = makeVideoId('seq');
    const fpsClamped = Math.max(1, Math.min(60, wizardFps));
    const seqDur = Math.max(4, wizardFrames.length / fpsClamped);

    let next: VideoProject = {
      ...base,
      mediaPool:
        wizardFrames.length > 0
          ? [
              {
                id: seqId,
                name: `InSitu_Seq (${wizardFrames.length}f)`,
                kind: 'image_sequence',
                durationSec: seqDur,
                srcUrl: wizardFrames[0].url,
                frameUrls: wizardFrames.map((f) => f.url),
                fps: fpsClamped,
                addedAt: nowIso,
              },
            ]
          : [],
      telemetrySeries: wizardCsv ? [wizardCsv] : [],
    };

    if (wizardFrames.length > 0) {
      next = addClipToTrack(
        next,
        'track-v1',
        createTimelineClip({
          trackId: 'track-v1',
          mediaId: seqId,
          kind: 'image_sequence',
          name: `In-Situ Timelapse (${wizardFrames.length}f)`,
          startSec: 0,
          durationSec: seqDur,
          fps: fpsClamped,
        })
      );
    }

    next = addClipToTrack(
      next,
      'track-fx',
      createTimelineClip({
        trackId: 'track-fx',
        kind: 'annotation',
        name: 'Dynamic Timecode',
        startSec: 0,
        durationSec: seqDur,
        annotationSpec: { kind: 'timecode', prefix: 't = ', unit: 's', xPct: 0.03, yPct: 0.04, fontSize: 30, color: '#f8fafc' },
      })
    );

    if (wizardCsv) {
      next = addClipToTrack(
        next,
        'track-fx',
        createTimelineClip({
          trackId: 'track-fx',
          kind: 'annotation',
          name: `HUD: ${wizardCsv.title}`,
          startSec: 0,
          durationSec: seqDur,
          annotationSpec: {
            kind: 'telemetry_hud',
            xPct: 0.68,
            yPct: 0.04,
            fontSize: 22,
            color: '#38bdf8',
            telemetrySeriesId: wizardCsv.id,
          },
        })
      );
    }

    setProject(next);
    setHasActiveProject(true);
    setWizardOpen(false);
    setPlayheadSec(0);
    setSelectedClipId(next.tracks[0]?.clips[0]?.id ?? null);
  };

  const activeTelemetry = project.telemetrySeries[0] ?? null;
  const liveTelemetrySample = useMemo(
    () => (activeTelemetry ? sampleTelemetryAtTime(activeTelemetry, playheadSec) : null),
    [activeTelemetry, playheadSec]
  );

  // =========================================================================
  // Shared Hidden File Inputs & Modals
  // =========================================================================
  const sharedInputsAndModals = (
    <>
      <input
        ref={localFileInputRef}
        type="file"
        multiple
        accept=".mp4,.webm,.mov,.mp3,.wav,.ogg,.png,.jpg,.jpeg,.webp,.bmp,.svg,.tif,.tiff,.srt,.vtt,.csv,.lfvid.json"
        className="hidden"
        onChange={(e) => {
          void handleLocalFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={srtInputRef}
        type="file"
        accept=".srt,.vtt"
        className="hidden"
        onChange={(e) => {
          void handleLocalFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv,.tsv,.txt"
        className="hidden"
        onChange={(e) => {
          void handleLocalFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      <WorkspaceFilePickerModal
        open={vaultPickerOpen}
        title={t('videoDirector.vaultBtn')}
        acceptKinds={['media', 'microscopy', 'tabular']}
        onClose={() => setVaultPickerOpen(false)}
        onSelectFiles={(files) => {
          setVaultPickerOpen(false);
          void ingestVaultFiles(files);
        }}
      />

      {/* In-Situ Timelapse + CSV Sync Wizard Modal */}
      {wizardOpen && (
        <div
          data-testid="vd-sync-wizard-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg border border-slate-300 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('videoDirector.wizardTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                &times;
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="border border-slate-200 p-3 dark:border-slate-800">
                <div className="mb-1.5 font-medium text-slate-700 dark:text-slate-200">
                  {t('videoDirector.wizardStepImages')}
                </div>
                <input
                  ref={wizardImgInputRef}
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.svg"
                  onChange={(e) => void handleWizardImagesUpload(e.target.files)}
                  className="block w-full text-[11px] text-slate-600 file:mr-2 file:border file:border-slate-300 file:bg-slate-100 file:px-2 file:py-1 file:text-[11px] dark:text-slate-300 dark:file:border-slate-700 dark:file:bg-slate-800"
                />
                {wizardFrames.length > 0 && (
                  <div className="mt-1 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                    {t('videoDirector.wizardImagesCount', { count: wizardFrames.length })}
                  </div>
                )}
              </div>

              <div className="border border-slate-200 p-3 dark:border-slate-800">
                <div className="mb-1.5 font-medium text-slate-700 dark:text-slate-200">
                  {t('videoDirector.wizardStepCsv')}
                </div>
                <input
                  ref={wizardCsvInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt"
                  onChange={(e) => void handleWizardCsvUpload(e.target.files)}
                  className="block w-full text-[11px] text-slate-600 file:mr-2 file:border file:border-slate-300 file:bg-slate-100 file:px-2 file:py-1 file:text-[11px] dark:text-slate-300 dark:file:border-slate-700 dark:file:bg-slate-800"
                />
                {wizardCsv && (
                  <div className="mt-1 font-mono text-[11px] text-sky-600 dark:text-sky-400">
                    {t('videoDirector.wizardCsvReady', {
                      name: wizardCsv.title,
                      points: wizardCsv.points.length,
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between border border-slate-200 px-3 py-2 dark:border-slate-800">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {t('videoDirector.wizardFpsLabel')}
                </span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={wizardFps}
                  onChange={(e) => setWizardFps(Math.max(1, Math.min(60, Number(e.target.value) || 2)))}
                  className="w-20 border border-slate-300 bg-white px-2 py-0.5 text-right font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                className="border border-slate-300 px-3 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {t('videoDirector.wizardCancelBtn')}
              </button>
              <button
                type="button"
                disabled={wizardFrames.length === 0 && !wizardCsv}
                onClick={handleWizardBuild}
                className="bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
              >
                {t('videoDirector.wizardCreateBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  // =========================================================================
  // VIEW A: Real-Data-First Clean 4-Card Startup Stage
  // =========================================================================
  if (!hasActiveProject) {
    return (
      <div
        data-testid="video-director-window"
        className="flex min-h-[560px] flex-col bg-white text-slate-800 dark:bg-slate-950 dark:text-slate-100"
      >
        {sharedInputsAndModals}

        {/* Minimal Top Header Bar with Secondary Sample Dropdown */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <span className="text-base" aria-hidden="true">
              🎬
            </span>
            <div>
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {t('videoDirector.title')}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('videoDirector.subtitle')}
              </p>
            </div>
          </div>

        </div>

        {/* Clean 4-Card Startup Stage */}
        <div
          data-testid="vd-startup-stage"
          className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center p-6"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Card 1: Local Media / Sequence */}
            <div
              data-testid="vd-start-card-local"
              className="flex flex-col justify-between border border-slate-200 bg-slate-50/70 p-4 transition-colors hover:border-blue-500 dark:border-slate-800 dark:bg-slate-900/60"
            >
              <div>
                <div className="mb-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  1. {t('videoDirector.startCardLocalTitle')}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {t('videoDirector.startCardLocalDesc')}
                </p>
              </div>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => localFileInputRef.current?.click()}
                  className="bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  {t('videoDirector.startCardLocalBtn')}
                </button>
              </div>
            </div>

            {/* Card 2: Vault / LabAssetBus */}
            <div
              data-testid="vd-start-card-vault"
              className="flex flex-col justify-between border border-slate-200 bg-slate-50/70 p-4 transition-colors hover:border-cyan-500 dark:border-slate-800 dark:bg-slate-900/60"
            >
              <div>
                <div className="mb-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  2. {t('videoDirector.startCardVaultTitle')}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {t('videoDirector.startCardVaultDesc')}
                </p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setVaultPickerOpen(true)}
                  className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {t('videoDirector.startCardVaultBtn')}
                </button>
              </div>
            </div>

            {/* Card 3: In-Situ Timelapse + CSV Sync Wizard */}
            <div
              data-testid="vd-start-card-wizard"
              className="flex flex-col justify-between border border-slate-200 bg-slate-50/70 p-4 transition-colors hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/60"
            >
              <div>
                <div className="mb-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  3. {t('videoDirector.startCardWizardTitle')}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {t('videoDirector.startCardWizardDesc')}
                </p>
              </div>
              <div className="mt-4">
                <button
                  type="button"
                  data-testid="vd-open-wizard-btn"
                  onClick={() => setWizardOpen(true)}
                  className="border border-emerald-600 bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                >
                  {t('videoDirector.startCardWizardBtn')}
                </button>
              </div>
            </div>

            {/* Card 4: Blank Timeline Project */}
            <div
              data-testid="vd-start-card-blank"
              className="flex flex-col justify-between border border-slate-200 bg-slate-50/70 p-4 transition-colors hover:border-slate-400 dark:border-slate-800 dark:bg-slate-900/60"
            >
              <div>
                <div className="mb-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  4. {t('videoDirector.startCardBlankTitle')}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {t('videoDirector.startCardBlankDesc')}
                </p>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <select
                  aria-label="Project resolution preset"
                  value={blankPresetId}
                  onChange={(e) => setBlankPresetId(e.target.value as VideoProjectPreset['id'])}
                  className="border border-slate-300 bg-white px-2 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                >
                  {VIDEO_PROJECT_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="vd-create-blank-btn"
                  onClick={() => handleCreateBlankProject(blankPresetId)}
                  className="border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:border-slate-200 dark:bg-slate-100 dark:text-slate-900"
                >
                  {t('videoDirector.startCardBlankBtn')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW B: PowerDirector-Style Multi-Track Workstation
  // =========================================================================
  const upperHeightClass = compactCanvasMode ? 'h-[260px]' : 'h-[360px]';

  return (
    <div
      data-testid="video-director-window"
      className="flex flex-col bg-white text-slate-800 dark:bg-slate-950 dark:text-slate-100"
    >
      {sharedInputsAndModals}

      {/* Compact Top Studio Toolbar */}
      <div className="relative flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => localFileInputRef.current?.click()}
            className="border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('videoDirector.importMediaBtn')}
          </button>
          <button
            type="button"
            onClick={() => setVaultPickerOpen(true)}
            className="border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('videoDirector.vaultBtn')}
          </button>

          {/* Global LabAssetBus Dropdown */}
          <div className="relative">
            <button
              type="button"
              data-testid="vd-asset-bus-btn"
              onClick={() => {
                setAssetMenuOpen((v) => !v);
                setSampleMenuOpen(false);
                setExportMenuOpen(false);
              }}
              className="border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t('videoDirector.assetBusBtn')}
            </button>
            {assetMenuOpen && (
              <div className="absolute left-0 z-30 mt-1 max-h-60 w-72 overflow-y-auto border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                {labAssets.length === 0 ? (
                  <div className="px-3 py-2 text-[11px] text-slate-500">
                    {t('videoDirector.noLabAssetsHint')}
                  </div>
                ) : (
                  labAssets.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      data-testid={`vd-lab-asset-item-${a.id}`}
                      onClick={() => handleInsertLabAsset(a)}
                      className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] hover:bg-blue-50 dark:hover:bg-slate-800"
                    >
                      <span className="truncate font-medium">{a.title}</span>
                      <span className="ml-2 shrink-0 font-mono text-[10px] text-slate-400">
                        {a.sourceTool}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => srtInputRef.current?.click()}
            className="border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('videoDirector.importSrtBtn')}
          </button>

        </div>

        {/* Right Toolbar Controls: Undo/Redo, Specs, Publish, Export, Pane Toggles */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="Ctrl+Z"
            className="border border-slate-300 bg-white px-1.5 py-0.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            ↶ {t('videoDirector.undoBtn')}
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title="Ctrl+Y"
            className="border border-slate-300 bg-white px-1.5 py-0.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            ↷ {t('videoDirector.redoBtn')}
          </button>

          <span className="hidden px-1.5 font-mono text-[10px] text-slate-500 xl:inline dark:text-slate-400">
            {project.width}×{project.height} · {project.fps}fps
          </span>

          <button
            type="button"
            data-testid="vd-publish-keyframe-btn"
            onClick={handlePublishKeyframe}
            className="border border-cyan-600/40 bg-cyan-50 px-2 py-0.5 font-medium text-cyan-800 hover:bg-cyan-100 dark:border-cyan-500/40 dark:bg-cyan-950/60 dark:text-cyan-200"
          >
            {t('videoDirector.publishKeyframeBtn')}
          </button>

          <button
            type="button"
            data-testid="video-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="border border-emerald-600 bg-emerald-600 px-2 py-0.5 font-semibold text-white hover:bg-emerald-700"
          >
            💾 {t('fileManager.saveBtn')}
          </button>

          {/* Export Dropdown */}
          <div className="relative">
            <button
              type="button"
              data-testid="vd-export-btn"
              onClick={(e) => {
                const btnRect = e.currentTarget.getBoundingClientRect();
                const panel = e.currentTarget.closest('[class*="overflow-hidden"]');
                const panelLeft = panel ? panel.getBoundingClientRect().left : 0;
                setExportMenuAlign(btnRect.right - panelLeft >= 240 ? 'right' : 'left');
                setExportMenuOpen((v) => !v);
                setSampleMenuOpen(false);
                setAssetMenuOpen(false);
              }}
              className="bg-blue-600 px-2.5 py-0.5 font-medium text-white hover:bg-blue-700"
            >
              {t('videoDirector.exportBtn')}
            </button>
            {exportMenuOpen && (
              <div
                className={`absolute ${exportMenuAlign === 'right' ? 'right-0' : 'left-0'} z-30 mt-1 w-56 border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900`}
              >
                <button
                  type="button"
                  data-testid="vd-export-webm"
                  onClick={() => void handleExportWebm()}
                  className="block w-full px-3 py-1.5 text-left text-xs font-medium text-blue-700 hover:bg-blue-50 dark:text-cyan-300 dark:hover:bg-slate-800"
                >
                  {t('videoDirector.exportWebm')}
                </button>
                <button
                  type="button"
                  data-testid="vd-export-png"
                  onClick={handleExportPng}
                  className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {t('videoDirector.exportPng')}
                </button>
                <button
                  type="button"
                  data-testid="vd-export-srt"
                  onClick={handleExportSrt}
                  className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {t('videoDirector.exportSrt')}
                </button>
                <button
                  type="button"
                  data-testid="vd-export-project"
                  onClick={handleExportProjectJson}
                  className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {t('videoDirector.exportProject')}
                </button>
                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                <button
                  type="button"
                  data-testid="vd-save-vault"
                  onClick={handleSaveToVault}
                  className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {t('videoDirector.saveToVault')}
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowLeftBin((v) => !v)}
            className={`border px-1.5 py-0.5 ${
              showLeftBin
                ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-200'
                : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {t('videoDirector.toggleBinBtn')}
          </button>
          <button
            type="button"
            data-testid="vd-toggle-inspector-btn"
            onClick={() => setShowInspector((v) => !v)}
            className={`border px-1.5 py-0.5 ${
              showInspector
                ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-200'
                : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {t('videoDirector.toggleInspectorBtn')}
          </button>
        </div>
      </div>

      {/* Live WebM Export Progress Bar or Status Toast */}
      {exportProgressPct !== null && (
        <div className="flex items-center gap-3 border-b border-blue-200 bg-blue-50 px-3 py-1 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-200">
          <span className="font-mono font-medium">
            {t('videoDirector.renderingProgress', { pct: exportProgressPct })}
          </span>
          <div className="h-1.5 flex-1 bg-blue-200 dark:bg-blue-900">
            <div className="h-full bg-blue-600 transition-all" style={{ width: `${exportProgressPct}%` }} />
          </div>
        </div>
      )}
      {toastMsg && (
        <div
          data-testid="vd-toast"
          className="border-b border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          {toastMsg}
        </div>
      )}

      {/* UPPER 3-PANE WORKSTATION: Media/FX/Subtitles Bin + Program Monitor + Clip Inspector */}
      <div className={`flex min-w-0 ${upperHeightClass}`}>
        {/* Left Pane: 3-Tab Media / Transitions & FX / Subtitles & HUD Bin */}
        {showLeftBin && (
          <aside
            data-testid="vd-left-bin"
            className="flex w-72 shrink-0 flex-col border-r border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/70"
          >
            {/* 3 Tabs */}
            <div className="grid grid-cols-3 border-b border-slate-200 text-[11px] font-medium dark:border-slate-800">
              {(
                [
                  { id: 'media', label: t('videoDirector.tabMedia') },
                  { id: 'effects', label: t('videoDirector.tabEffects') },
                  { id: 'subtitles_hud', label: t('videoDirector.tabSubtitlesHud') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`vd-tab-${tab.id}`}
                  onClick={() => setLeftTab(tab.id)}
                  className={`truncate border-b-2 px-1.5 py-1.5 transition-colors ${
                    leftTab === tab.id
                      ? 'border-blue-600 bg-white text-blue-700 dark:border-cyan-400 dark:bg-slate-950 dark:text-cyan-300'
                      : 'border-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-2.5 text-xs">
              {leftTab === 'media' && (
                <div className="space-y-2">
                  {project.mediaPool.length === 0 ? (
                    <div className="border border-dashed border-slate-300 p-3 text-center text-[11px] text-slate-500 dark:border-slate-700">
                      {t('videoDirector.noMediaHint')}
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-1 border-b border-slate-200 pb-1.5 dark:border-slate-800">
                        <div className="flex items-center gap-1 font-mono text-[10px]">
                          <span>{t('videoDirector.timelapseFpsLabel')}</span>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={timelapseFps}
                            onChange={(e) =>
                              setTimelapseFps(Math.max(1, Math.min(60, Number(e.target.value) || 2)))
                            }
                            className="w-12 border border-slate-300 bg-white px-1 py-0.5 text-right dark:border-slate-700 dark:bg-slate-950"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleBuildTimelapseFromSelected}
                          className="border border-blue-600/40 bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-200"
                        >
                          {t('videoDirector.buildTimelapseBtn')}
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {project.mediaPool.map((item) => {
                          const checked = selectedMediaIds.includes(item.id);
                          return (
                            <div
                              key={item.id}
                              className="flex items-center gap-2 border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-950"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedMediaIds((prev) =>
                                    e.target.checked
                                      ? [...prev, item.id]
                                      : prev.filter((id) => id !== item.id)
                                  )
                                }
                                className="accent-blue-600"
                              />
                              <div className="h-9 w-12 shrink-0 overflow-hidden border border-slate-200 bg-slate-900 dark:border-slate-700">
                                {item.srcUrl && item.kind !== 'audio' && item.kind !== 'video' ? (
                                  <img
                                    src={item.srcUrl}
                                    alt={item.name}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center font-mono text-[9px] text-slate-300 uppercase">
                                    {item.kind.slice(0, 3)}
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[11px] font-medium" title={item.name}>
                                  {item.name}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                                  {item.durationSec.toFixed(1)}s
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleAddMediaToTimeline(item)}
                                className="shrink-0 border border-slate-300 px-1.5 py-0.5 text-[10px] hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                              >
                                {t('videoDirector.addToTimelineBtn')}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}

              {leftTab === 'effects' && (
                <div className="space-y-3">
                  <div>
                    <div className="mb-1.5 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                      {t('videoDirector.transitionsHeading')}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'none', label: t('videoDirector.transitionNone') },
                          { id: 'crossfade', label: t('videoDirector.transitionCrossfade') },
                          { id: 'wipe_left', label: t('videoDirector.transitionWipeLeft') },
                          { id: 'slide_up', label: t('videoDirector.transitionSlideUp') },
                          { id: 'zoom_in', label: t('videoDirector.transitionZoomIn') },
                        ] as const
                      ).map((tr) => (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => handleApplyTransition(tr.id)}
                          className={`border px-2 py-1 text-left text-[11px] ${
                            selectedClip?.transitionIn === tr.id
                              ? 'border-blue-600 bg-blue-50 font-medium text-blue-700 dark:border-cyan-400 dark:bg-cyan-950/60 dark:text-cyan-200'
                              : 'border-slate-200 bg-white hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:hover:bg-slate-800'
                          }`}
                        >
                          {tr.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-2.5 dark:border-slate-800">
                    <div className="mb-1.5 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                      {t('videoDirector.annotationsHeading')}
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleAddAnnotation('timecode')}
                        className="border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] hover:border-blue-500 dark:border-slate-800 dark:bg-slate-950"
                      >
                        {t('videoDirector.addTimecodeBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddAnnotation('scale_bar')}
                        className="border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] hover:border-blue-500 dark:border-slate-800 dark:bg-slate-950"
                      >
                        {t('videoDirector.addScaleBarBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddAnnotation('arrow')}
                        className="border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] hover:border-blue-500 dark:border-slate-800 dark:bg-slate-950"
                      >
                        {t('videoDirector.addArrowBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddAnnotation('text_box')}
                        className="border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] hover:border-blue-500 dark:border-slate-800 dark:bg-slate-950"
                      >
                        {t('videoDirector.addTextBoxBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddAnnotation('telemetry_hud')}
                        className="border border-sky-500/40 bg-sky-50 px-2.5 py-1.5 text-left text-[11px] font-medium text-sky-800 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-200"
                      >
                        {t('videoDirector.addTelemetryHudBtn')}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {leftTab === 'subtitles_hud' && (
                <div className="space-y-3" data-testid="vd-subtitles-hud-panel">
                  {/* Telemetry CSV Section */}
                  <div className="border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-950">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[10px] font-semibold tracking-wide text-slate-600 uppercase dark:text-slate-300">
                        {t('videoDirector.telemetryHeading')}
                      </span>
                      <button
                        type="button"
                        onClick={() => csvInputRef.current?.click()}
                        className="border border-sky-600/40 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-200"
                      >
                        {t('videoDirector.importCsvBtn')}
                      </button>
                    </div>
                    {activeTelemetry && liveTelemetrySample ? (
                      <div
                        data-testid="vd-telemetry-readout"
                        className="space-y-1 font-mono text-[11px]"
                      >
                        <div className="truncate font-sans text-[11px] font-medium text-slate-800 dark:text-slate-200">
                          {activeTelemetry.title}
                        </div>
                        <div className="flex items-center justify-between text-sky-700 dark:text-sky-300">
                          <span>{activeTelemetry.yLabel}</span>
                          <span className="font-bold tabular-nums">
                            {liveTelemetrySample.value.toFixed(2)} {activeTelemetry.yUnit}
                          </span>
                        </div>
                        {liveTelemetrySample.secondaryValue !== undefined &&
                          activeTelemetry.secondaryLabel && (
                            <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300">
                              <span>{activeTelemetry.secondaryLabel}</span>
                              <span className="font-bold tabular-nums">
                                {liveTelemetrySample.secondaryValue.toFixed(2)}{' '}
                                {activeTelemetry.secondaryUnit ?? ''}
                              </span>
                            </div>
                          )}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500">
                        {t('videoDirector.noTelemetryHint')}
                      </div>
                    )}
                  </div>

                  {/* Subtitles List Section */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                        {t('videoDirector.subtitlesHeading')}
                      </span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          data-testid="vd-add-subtitle-btn"
                          onClick={handleAddSubtitle}
                          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                        >
                          {t('videoDirector.addSubtitleBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={handleExportSrt}
                          className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                        >
                          {t('videoDirector.exportSrtShort')}
                        </button>
                      </div>
                    </div>

                    {subtitleClips.length === 0 ? (
                      <div className="border border-dashed border-slate-300 p-2.5 text-center text-[11px] text-slate-500 dark:border-slate-700">
                        {t('videoDirector.noSubtitlesHint')}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {subtitleClips.map((sub) => (
                          <div
                            key={sub.id}
                            onClick={() => {
                              setSelectedClipId(sub.id);
                              setPlayheadSec(sub.startSec + 0.1);
                            }}
                            className={`cursor-pointer border p-1.5 ${
                              selectedClipId === sub.id
                                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                                : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950'
                            }`}
                          >
                            <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                              <span>
                                {sub.startSec.toFixed(1)}s → {(sub.startSec + sub.durationSec).toFixed(1)}s
                              </span>
                            </div>
                            <input
                              type="text"
                              data-testid={`vd-subtitle-input-${sub.id}`}
                              value={sub.subtitleText ?? ''}
                              onChange={(e) =>
                                commitProject((prev) =>
                                  updateClipProps(prev, sub.id, {
                                    subtitleText: e.target.value,
                                    name: e.target.value.slice(0, 28) || sub.name,
                                  })
                                )
                              }
                              className="w-full border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Center Pane: Live Program Monitor */}
        <main className="flex min-w-0 flex-1 flex-col bg-[#0b0e17]">
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2">
            <canvas
              ref={canvasRef}
              data-testid="vd-program-canvas"
              width={project.width}
              height={project.height}
              className="max-h-full max-w-full border border-slate-800 bg-black shadow-lg"
            />
          </div>

          {/* Transport Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950 px-3 py-1.5 text-[11px] text-slate-200">
            <div
              data-testid="vd-timecode-display"
              className="font-mono text-xs font-semibold text-cyan-300 tabular-nums"
            >
              {formatTimecode(playheadSec, project.fps)}{' '}
              <span className="text-slate-500">/ {formatTimecode(project.durationSec, project.fps)}</span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                title={t('videoDirector.jumpStartBtn')}
                onClick={() => {
                  setIsPlaying(false);
                  setPlayheadSec(0);
                }}
                className="border border-slate-700 bg-slate-900 px-2 py-0.5 hover:bg-slate-800"
              >
                ⏮
              </button>
              <button
                type="button"
                title={t('videoDirector.stepBackBtn')}
                onClick={() => {
                  setIsPlaying(false);
                  setPlayheadSec((s) => Math.max(0, Math.round((s - 1 / project.fps) * 1000) / 1000));
                }}
                className="border border-slate-700 bg-slate-900 px-2 py-0.5 hover:bg-slate-800"
              >
                ◀
              </button>
              <button
                type="button"
                data-testid="vd-play-toggle-btn"
                onClick={() => setIsPlaying((p) => !p)}
                className="border border-blue-500 bg-blue-600 px-3 py-0.5 font-medium text-white hover:bg-blue-700"
              >
                {isPlaying ? `⏸ ${t('videoDirector.pauseBtn')}` : `▶ ${t('videoDirector.playBtn')}`}
              </button>
              <button
                type="button"
                title={t('videoDirector.stepForwardBtn')}
                onClick={() => {
                  setIsPlaying(false);
                  setPlayheadSec((s) =>
                    Math.min(project.durationSec, Math.round((s + 1 / project.fps) * 1000) / 1000)
                  );
                }}
                className="border border-slate-700 bg-slate-900 px-2 py-0.5 hover:bg-slate-800"
              >
                ▶
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-[10px]">
              <button
                type="button"
                onClick={() => setLoopEnabled((v) => !v)}
                className={`border px-1.5 py-0.5 ${
                  loopEnabled
                    ? 'border-cyan-500/70 bg-cyan-950/70 text-cyan-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                🔁 {t('videoDirector.loopBtn')}
              </button>
              <button
                type="button"
                onClick={() => setMuted((v) => !v)}
                className={`border px-1.5 py-0.5 ${
                  muted
                    ? 'border-rose-500/70 bg-rose-950/70 text-rose-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                {muted ? '🔇' : '🔊'}
              </button>
            </div>
          </div>
        </main>

        {/* Right Pane: Clip Inspector */}
        {showInspector && (
          <div className="w-64 shrink-0">
            <VideoClipInspector
              clip={selectedClip}
              onUpdateClip={(clipId, patch) =>
                commitProject((prev) => updateClipProps(prev, clipId, patch))
              }
            />
          </div>
        )}
      </div>

      {/* LOWER 5-TRACK INTERACTIVE TIMELINE */}
      <VideoTimelinePanel
        project={project}
        playheadSec={playheadSec}
        selectedClipId={selectedClipId}
        snapEnabled={snapEnabled}
        zoomPxPerSec={zoomPxPerSec}
        compactMode={compactCanvasMode}
        onSeek={(sec) => {
          setIsPlaying(false);
          setPlayheadSec(sec);
        }}
        onSelectClip={setSelectedClipId}
        onSplitAtPlayhead={handleSplitAtPlayhead}
        onDeleteSelected={handleDeleteSelected}
        onRippleDeleteSelected={handleRippleDeleteSelected}
        onToggleSnap={() => setSnapEnabled((v) => !v)}
        onChangeZoom={setZoomPxPerSec}
        onMoveClip={(clipId, nextTrackId, nextStartSec) =>
          commitProject((prev) =>
            moveClip(prev, clipId, nextTrackId, nextStartSec, snapEnabled, playheadRef.current)
          )
        }
        onTrimClip={(clipId, edge, newTimeSec) =>
          commitProject((prev) => trimClipEdge(prev, clipId, edge, newTimeSec))
        }
        onToggleTrackFlag={(trackId, flag) =>
          commitProject((prev) => ({
            ...prev,
            tracks: prev.tracks.map((tr) =>
              tr.id === trackId ? { ...tr, [flag]: !tr[flag] } : tr
            ),
          }))
        }
        onQuickAddAnnotation={() => handleAddAnnotation('text_box')}
        onQuickAddSubtitle={handleAddSubtitle}
      />
      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={`${project.name.replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.lfvid.json`}
        extension=".lfvid.json"
        defaultFolderPath="/專業設計與影音"
        studioToolId="video_director"
        mimeType="application/json"
        defaultTags={['VideoDirector', `${project.width}x${project.height}`]}
        getPayload={() => ({
          content: serializeVideoProject(project),
          thumbnailUrl: canvasRef.current ? canvasRef.current.toDataURL('image/png') : undefined,
        })}
        onSaved={(saved) => {
          setSaveToast(
            t('fileManager.savedSuccess', {
              name: saved.name,
              folder: saved.folderPath ?? '/專業設計與影音',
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
