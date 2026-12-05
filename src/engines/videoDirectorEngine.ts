// SPDX-License-Identifier: GPL-3.0-or-later
// Pure TypeScript Multi-Track Non-Linear Video Editing (NLE) & Canvas 2D Compositor Engine
// Zero FFmpeg WASM / COOP-COEP dependencies; 100% deterministic & unit-testable.

export type VideoTrackKind = 'video' | 'overlay_pip' | 'annotation' | 'subtitle' | 'audio';

export type VideoTransitionType = 'none' | 'crossfade' | 'wipe_left' | 'slide_up' | 'zoom_in';

export type MediaPoolAssetKind = 'video' | 'image' | 'image_sequence' | 'audio' | 'lab_asset';

export type TimelineClipKind =
  | 'video'
  | 'image'
  | 'image_sequence'
  | 'overlay_pip'
  | 'annotation'
  | 'subtitle'
  | 'audio';

export type AnnotationKind = 'timecode' | 'scale_bar' | 'arrow' | 'text_box' | 'telemetry_hud';

export interface ClipColorAdjust {
  brightness: number; // 0..200 (100 neutral)
  contrast: number; // 0..200 (100 neutral)
  saturation: number; // 0..200 (100 neutral)
}

export interface ClipTransform {
  x: number; // normalized offset from center (-0.5..0.5)
  y: number; // normalized offset from center (-0.5..0.5)
  scale: number; // 0.1..3.0
  rotationDeg: number; // -180..180
}

export interface ClipKenBurns {
  enabled: boolean;
  startScale: number;
  endScale: number;
  startX: number;
  endX: number;
  startY: number;
  endY: number;
}

export interface ClipAnnotationSpec {
  kind: AnnotationKind;
  text?: string;
  prefix?: string;
  unit?: string;
  scaleBarLengthLabel?: string;
  scaleBarWidthPct?: number;
  xPct: number; // 0..1
  yPct: number; // 0..1
  endXPct?: number;
  endYPct?: number;
  fontSize: number;
  color: string;
  bgColor?: string;
  telemetrySeriesId?: string;
}

export interface TelemetryPoint {
  timeSec: number;
  value: number;
  secondaryValue?: number;
}

export interface TelemetrySeries {
  id: string;
  title: string;
  xLabel: string;
  yLabel: string;
  yUnit: string;
  secondaryLabel?: string;
  secondaryUnit?: string;
  points: TelemetryPoint[];
  sourceFileName?: string;
}

export interface TelemetrySample {
  timeSec: number;
  value: number;
  secondaryValue?: number;
  progress: number; // 0..1
  minValue: number;
  maxValue: number;
  pointIndex: number;
}

export interface MediaPoolAsset {
  id: string;
  name: string;
  kind: MediaPoolAssetKind;
  durationSec: number;
  width?: number;
  height?: number;
  srcUrl?: string;
  frameUrls?: string[];
  fps?: number;
  mimeType?: string;
  vaultFileId?: string;
  labAssetId?: string;
  addedAt: string;
}

export interface TimelineClip {
  id: string;
  trackId: string;
  mediaId?: string;
  kind: TimelineClipKind;
  name: string;
  startSec: number;
  durationSec: number;
  trimInSec: number;
  trimOutSec: number;
  speed: number; // 0.25..8
  opacity: number; // 0..1
  volume: number; // 0..1
  fadeInSec: number;
  fadeOutSec: number;
  transitionIn: VideoTransitionType;
  transitionDurationSec: number;
  colorAdjust: ClipColorAdjust;
  transform: ClipTransform;
  kenBurns: ClipKenBurns;
  annotationSpec?: ClipAnnotationSpec;
  subtitleText?: string;
  subtitleFontSize?: number;
  subtitleColor?: string;
  fps?: number;
  frameMediaIds?: string[];
}

export interface VideoTrack {
  id: string;
  kind: VideoTrackKind;
  label: string;
  visible: boolean;
  muted: boolean;
  locked: boolean;
  clips: TimelineClip[];
}

export interface VideoProject {
  version: '1.0';
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  backgroundColor: string;
  tracks: VideoTrack[];
  mediaPool: MediaPoolAsset[];
  telemetrySeries: TelemetrySeries[];
}

export interface VideoProjectPreset {
  id: '1080p_30' | '720p_30' | 'square_1080' | 'si_journal_480';
  label: string;
  width: number;
  height: number;
  fps: number;
}

export const VIDEO_PROJECT_PRESETS: VideoProjectPreset[] = [
  { id: '1080p_30', label: '1920×1080 · 30 fps (Full HD)', width: 1920, height: 1080, fps: 30 },
  { id: '720p_30', label: '1280×720 · 30 fps (HD)', width: 1280, height: 720, fps: 30 },
  { id: 'square_1080', label: '1080×1080 · 30 fps (1:1 Social/Cover)', width: 1080, height: 1080, fps: 30 },
  { id: 'si_journal_480', label: '854×480 · 24 fps (SI Journal)', width: 854, height: 480, fps: 24 },
];

export type MediaRenderSource =
  | HTMLImageElement
  | HTMLVideoElement
  | HTMLCanvasElement;

let idSeq = 1;
export function makeVideoId(prefix: string): string {
  idSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeq.toString(36)}`;
}

export function createDefaultColorAdjust(): ClipColorAdjust {
  return { brightness: 100, contrast: 100, saturation: 100 };
}

export function createDefaultTransform(): ClipTransform {
  return { x: 0, y: 0, scale: 1, rotationDeg: 0 };
}

export function createDefaultKenBurns(): ClipKenBurns {
  return {
    enabled: false,
    startScale: 1.0,
    endScale: 1.15,
    startX: 0,
    endX: 0,
    startY: 0,
    endY: 0,
  };
}

export function createDefaultTracks(): VideoTrack[] {
  return [
    { id: 'track-v1', kind: 'video', label: 'V1 Main Video', visible: true, muted: false, locked: false, clips: [] },
    { id: 'track-v2', kind: 'overlay_pip', label: 'V2 Overlay / PiP', visible: true, muted: false, locked: false, clips: [] },
    { id: 'track-fx', kind: 'annotation', label: 'FX Annotations / HUD', visible: true, muted: false, locked: false, clips: [] },
    { id: 'track-t1', kind: 'subtitle', label: 'T1 Subtitles', visible: true, muted: false, locked: false, clips: [] },
    { id: 'track-a1', kind: 'audio', label: 'A1 Audio / Narration', visible: true, muted: false, locked: false, clips: [] },
  ];
}

export function createBlankVideoProject(
  presetId: VideoProjectPreset['id'] = '1080p_30',
  name = 'Untitled Lab Video'
): VideoProject {
  const preset = VIDEO_PROJECT_PRESETS.find((p) => p.id === presetId) ?? VIDEO_PROJECT_PRESETS[0];
  return {
    version: '1.0',
    id: makeVideoId('vidproj'),
    name,
    width: preset.width,
    height: preset.height,
    fps: preset.fps,
    durationSec: 12,
    backgroundColor: '#0b0e17',
    tracks: createDefaultTracks(),
    mediaPool: [],
    telemetrySeries: [],
  };
}

export function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function roundTime(sec: number): number {
  return Math.round(sec * 1000) / 1000;
}

export function recomputeProjectDuration(project: VideoProject): VideoProject {
  let maxEnd = 0;
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      const end = clip.startSec + clip.durationSec;
      if (end > maxEnd) maxEnd = end;
    }
  }
  const durationSec = roundTime(Math.max(4, maxEnd));
  return { ...project, durationSec };
}

export function findClipInProject(
  project: VideoProject,
  clipId: string
): { track: VideoTrack; clip: TimelineClip; trackIndex: number; clipIndex: number } | null {
  for (let ti = 0; ti < project.tracks.length; ti += 1) {
    const track = project.tracks[ti];
    for (let ci = 0; ci < track.clips.length; ci += 1) {
      if (track.clips[ci].id === clipId) {
        return { track, clip: track.clips[ci], trackIndex: ti, clipIndex: ci };
      }
    }
  }
  return null;
}

export function createTimelineClip(
  partial: Partial<TimelineClip> & Pick<TimelineClip, 'trackId' | 'kind' | 'name' | 'startSec' | 'durationSec'>
): TimelineClip {
  const durationSec = Math.max(0.1, roundTime(partial.durationSec));
  const speed = clampNum(partial.speed ?? 1, 0.25, 8);
  const trimInSec = Math.max(0, roundTime(partial.trimInSec ?? 0));
  const trimOutSec = roundTime(partial.trimOutSec ?? trimInSec + durationSec * speed);
  return {
    id: partial.id ?? makeVideoId('clip'),
    trackId: partial.trackId,
    mediaId: partial.mediaId,
    kind: partial.kind,
    name: partial.name,
    startSec: Math.max(0, roundTime(partial.startSec)),
    durationSec,
    trimInSec,
    trimOutSec,
    speed,
    opacity: clampNum(partial.opacity ?? 1, 0, 1),
    volume: clampNum(partial.volume ?? 1, 0, 1),
    fadeInSec: Math.max(0, roundTime(partial.fadeInSec ?? 0)),
    fadeOutSec: Math.max(0, roundTime(partial.fadeOutSec ?? 0)),
    transitionIn: partial.transitionIn ?? 'none',
    transitionDurationSec: clampNum(partial.transitionDurationSec ?? 0.5, 0.1, 3),
    colorAdjust: partial.colorAdjust ? { ...partial.colorAdjust } : createDefaultColorAdjust(),
    transform: partial.transform ? { ...partial.transform } : createDefaultTransform(),
    kenBurns: partial.kenBurns ? { ...partial.kenBurns } : createDefaultKenBurns(),
    annotationSpec: partial.annotationSpec ? { ...partial.annotationSpec } : undefined,
    subtitleText: partial.subtitleText,
    subtitleFontSize: partial.subtitleFontSize ?? 34,
    subtitleColor: partial.subtitleColor ?? '#ffffff',
    fps: partial.fps,
    frameMediaIds: partial.frameMediaIds ? [...partial.frameMediaIds] : undefined,
  };
}

export function addClipToTrack(project: VideoProject, trackId: string, clip: TimelineClip): VideoProject {
  const nextTracks = project.tracks.map((tr) => {
    if (tr.id !== trackId || tr.locked) return tr;
    const nextClips = [...tr.clips, { ...clip, trackId }].sort((a, b) => a.startSec - b.startSec);
    return { ...tr, clips: nextClips };
  });
  return recomputeProjectDuration({ ...project, tracks: nextTracks });
}

export function updateClipProps(
  project: VideoProject,
  clipId: string,
  patch: Partial<TimelineClip>
): VideoProject {
  const nextTracks = project.tracks.map((tr) => {
    if (tr.locked) return tr;
    let changed = false;
    const nextClips = tr.clips.map((c) => {
      if (c.id !== clipId) return c;
      changed = true;
      const merged: TimelineClip = {
        ...c,
        ...patch,
        colorAdjust: patch.colorAdjust ? { ...c.colorAdjust, ...patch.colorAdjust } : c.colorAdjust,
        transform: patch.transform ? { ...c.transform, ...patch.transform } : c.transform,
        kenBurns: patch.kenBurns ? { ...c.kenBurns, ...patch.kenBurns } : c.kenBurns,
        annotationSpec: patch.annotationSpec
          ? { ...(c.annotationSpec ?? { kind: 'text_box', xPct: 0.1, yPct: 0.1, fontSize: 28, color: '#ffffff' }), ...patch.annotationSpec }
          : c.annotationSpec,
      };
      if (patch.speed !== undefined && patch.speed !== c.speed && patch.durationSec === undefined) {
        const clampedSpeed = clampNum(patch.speed, 0.25, 8);
        const sourceSpan = Math.max(0.1, c.trimOutSec - c.trimInSec);
        merged.speed = clampedSpeed;
        merged.durationSec = Math.max(0.1, roundTime(sourceSpan / clampedSpeed));
      } else if (patch.durationSec !== undefined) {
        merged.durationSec = Math.max(0.1, roundTime(patch.durationSec));
      }
      if (patch.startSec !== undefined) {
        merged.startSec = Math.max(0, roundTime(patch.startSec));
      }
      return merged;
    });
    return changed ? { ...tr, clips: nextClips.sort((a, b) => a.startSec - b.startSec) } : tr;
  });
  return recomputeProjectDuration({ ...project, tracks: nextTracks });
}

/**
 * Pure NLE Op: Split a clip precisely at playheadSec into left and right segments.
 * Total timeline duration and source trim offsets are strictly conserved.
 */
export function splitClipAtTime(
  project: VideoProject,
  clipId: string,
  playheadSec: number
): { project: VideoProject; leftClipId: string; rightClipId: string } | null {
  const found = findClipInProject(project, clipId);
  if (!found || found.track.locked) return null;
  const { clip, trackIndex } = found;
  const minSeg = 0.05;
  const clipEnd = clip.startSec + clip.durationSec;
  if (playheadSec <= clip.startSec + minSeg || playheadSec >= clipEnd - minSeg) {
    return null;
  }

  const leftDur = roundTime(playheadSec - clip.startSec);
  const rightDur = roundTime(clip.durationSec - leftDur);
  const splitSourceOffset = roundTime(leftDur * clip.speed);
  const midTrim = roundTime(clip.trimInSec + splitSourceOffset);

  const leftClip: TimelineClip = {
    ...clip,
    durationSec: leftDur,
    trimOutSec: midTrim,
    fadeOutSec: Math.min(clip.fadeOutSec, leftDur * 0.5),
  };

  const rightClipId = makeVideoId('clip');
  const rightClip: TimelineClip = {
    ...clip,
    id: rightClipId,
    name: `${clip.name} (2)`,
    startSec: roundTime(clip.startSec + leftDur),
    durationSec: rightDur,
    trimInSec: midTrim,
    trimOutSec: clip.trimOutSec,
    transitionIn: 'none',
    fadeInSec: 0,
    colorAdjust: { ...clip.colorAdjust },
    transform: { ...clip.transform },
    kenBurns: { ...clip.kenBurns },
    annotationSpec: clip.annotationSpec ? { ...clip.annotationSpec } : undefined,
    frameMediaIds: clip.frameMediaIds ? [...clip.frameMediaIds] : undefined,
  };

  const nextTracks = project.tracks.map((tr, idx) => {
    if (idx !== trackIndex) return tr;
    const nextClips = tr.clips
      .flatMap((c) => (c.id === clipId ? [leftClip, rightClip] : [c]))
      .sort((a, b) => a.startSec - b.startSec);
    return { ...tr, clips: nextClips };
  });

  return {
    project: recomputeProjectDuration({ ...project, tracks: nextTracks }),
    leftClipId: leftClip.id,
    rightClipId,
  };
}

/**
 * Pure NLE Op: Trim either the left or right edge of a clip to newTimeSec.
 */
export function trimClipEdge(
  project: VideoProject,
  clipId: string,
  edge: 'left' | 'right',
  newTimeSec: number
): VideoProject {
  const found = findClipInProject(project, clipId);
  if (!found || found.track.locked) return project;
  const { clip, trackIndex } = found;
  const minDur = 0.1;
  const oldEnd = clip.startSec + clip.durationSec;

  let nextClip = clip;
  if (edge === 'left') {
    const clampedStart = roundTime(clampNum(newTimeSec, 0, oldEnd - minDur));
    const deltaTimeline = roundTime(clampedStart - clip.startSec);
    const nextTrimIn = Math.max(0, roundTime(clip.trimInSec + deltaTimeline * clip.speed));
    const nextDuration = roundTime(oldEnd - clampedStart);
    nextClip = {
      ...clip,
      startSec: clampedStart,
      durationSec: Math.max(minDur, nextDuration),
      trimInSec: nextTrimIn,
    };
  } else {
    const clampedEnd = roundTime(Math.max(clip.startSec + minDur, newTimeSec));
    const nextDuration = roundTime(clampedEnd - clip.startSec);
    const nextTrimOut = roundTime(clip.trimInSec + nextDuration * clip.speed);
    nextClip = {
      ...clip,
      durationSec: Math.max(minDur, nextDuration),
      trimOutSec: nextTrimOut,
    };
  }

  const nextTracks = project.tracks.map((tr, idx) => {
    if (idx !== trackIndex) return tr;
    return {
      ...tr,
      clips: tr.clips.map((c) => (c.id === clipId ? nextClip : c)).sort((a, b) => a.startSec - b.startSec),
    };
  });
  return recomputeProjectDuration({ ...project, tracks: nextTracks });
}

/**
 * Pure NLE Op: Move a clip in time (and optionally across compatible tracks) with magnetic snapping.
 */
export function moveClip(
  project: VideoProject,
  clipId: string,
  nextTrackId: string,
  nextStartSec: number,
  snapEnabled = true,
  playheadSec?: number,
  snapThresholdSec = 0.25
): VideoProject {
  const found = findClipInProject(project, clipId);
  if (!found || found.track.locked) return project;
  const targetTrack = project.tracks.find((t) => t.id === nextTrackId);
  if (!targetTrack || targetTrack.locked) return project;

  let candidateStart = Math.max(0, roundTime(nextStartSec));
  if (snapEnabled) {
    const snapTargets: number[] = [0];
    if (typeof playheadSec === 'number' && Number.isFinite(playheadSec)) {
      snapTargets.push(playheadSec);
    }
    for (const tr of project.tracks) {
      for (const other of tr.clips) {
        if (other.id === clipId) continue;
        snapTargets.push(other.startSec);
        snapTargets.push(other.startSec + other.durationSec);
      }
    }

    let bestDist = snapThresholdSec;
    let snappedStart = candidateStart;
    const candidateEnd = candidateStart + found.clip.durationSec;

    for (const pt of snapTargets) {
      const distStart = Math.abs(candidateStart - pt);
      if (distStart < bestDist) {
        bestDist = distStart;
        snappedStart = pt;
      }
      const distEnd = Math.abs(candidateEnd - pt);
      if (distEnd < bestDist) {
        bestDist = distEnd;
        snappedStart = Math.max(0, pt - found.clip.durationSec);
      }
    }
    candidateStart = roundTime(snappedStart);
  }

  const movedClip: TimelineClip = {
    ...found.clip,
    trackId: nextTrackId,
    startSec: candidateStart,
  };

  const nextTracks = project.tracks.map((tr) => {
    const without = tr.clips.filter((c) => c.id !== clipId);
    if (tr.id === nextTrackId) {
      return {
        ...tr,
        clips: [...without, movedClip].sort((a, b) => a.startSec - b.startSec),
      };
    }
    return { ...tr, clips: without };
  });

  return recomputeProjectDuration({ ...project, tracks: nextTracks });
}

export function deleteClip(project: VideoProject, clipId: string): VideoProject {
  const found = findClipInProject(project, clipId);
  if (!found || found.track.locked) return project;
  const nextTracks = project.tracks.map((tr, idx) =>
    idx === found.trackIndex ? { ...tr, clips: tr.clips.filter((c) => c.id !== clipId) } : tr
  );
  return recomputeProjectDuration({ ...project, tracks: nextTracks });
}

/**
 * Pure NLE Op: Ripple delete — removes clip and shifts all subsequent clips on the same track
 * earlier by the removed clip's duration to automatically close the gap.
 */
export function rippleDeleteClip(project: VideoProject, clipId: string): VideoProject {
  const found = findClipInProject(project, clipId);
  if (!found || found.track.locked) return project;
  const removedEnd = found.clip.startSec + found.clip.durationSec;
  const shift = found.clip.durationSec;

  const nextTracks = project.tracks.map((tr, idx) => {
    if (idx !== found.trackIndex) return tr;
    const updatedClips = tr.clips
      .filter((c) => c.id !== clipId)
      .map((c) => {
        if (c.startSec >= removedEnd - 1e-4) {
          return { ...c, startSec: Math.max(0, roundTime(c.startSec - shift)) };
        }
        return c;
      })
      .sort((a, b) => a.startSec - b.startSec);
    return { ...tr, clips: updatedClips };
  });

  return recomputeProjectDuration({ ...project, tracks: nextTracks });
}

/**
 * Package multiple ordered image asset IDs into a single adjustable-FPS time-lapse clip.
 */
export function createTimelapseClip(
  assetIds: string[],
  fps: number,
  name: string,
  trackId = 'track-v1',
  startSec = 0
): TimelineClip {
  const clampedFps = clampNum(fps, 1, 60);
  const frameCount = Math.max(1, assetIds.length);
  const durationSec = roundTime(Math.max(0.2, frameCount / clampedFps));
  return createTimelineClip({
    trackId,
    mediaId: assetIds[0],
    kind: 'image_sequence',
    name: name || `Timelapse (${frameCount} frames @ ${clampedFps} fps)`,
    startSec,
    durationSec,
    trimInSec: 0,
    trimOutSec: durationSec,
    fps: clampedFps,
    frameMediaIds: [...assetIds],
  });
}

// ============================================================================
// SRT Subtitles Bidirectional Parser & Exporter
// ============================================================================

export function formatSrtTimestamp(sec: number): string {
  const safe = Math.max(0, sec);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function parseSrtTimestamp(ts: string): number {
  const m = ts.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return 0;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const sec = parseInt(m[3], 10);
  const msStr = m[4].padEnd(3, '0').slice(0, 3);
  const ms = parseInt(msStr, 10);
  return roundTime(h * 3600 + min * 60 + sec + ms / 1000);
}

export function parseSrtSubtitles(srtText: string, trackId = 'track-t1'): TimelineClip[] {
  const normalized = srtText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const clips: TimelineClip[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0);
    if (lines.length < 2) continue;

    // Support both SRT (index line + time line) and WebVTT (optional header + time line)
    let timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx < 0) continue;

    const timeLine = lines[timeLineIdx];
    const parts = timeLine.split('-->');
    if (parts.length < 2) continue;

    const startSec = parseSrtTimestamp(parts[0].trim());
    const endSec = parseSrtTimestamp(parts[1].trim().split(/\s+/)[0]);
    const durationSec = roundTime(Math.max(0.1, endSec - startSec));
    const text = lines
      .slice(timeLineIdx + 1)
      .join('\n')
      .trim();
    if (!text) continue;

    clips.push(
      createTimelineClip({
        trackId,
        kind: 'subtitle',
        name: text.split('\n')[0].slice(0, 28),
        startSec,
        durationSec,
        subtitleText: text,
        subtitleFontSize: 34,
        subtitleColor: '#ffffff',
      })
    );
  }

  return clips.sort((a, b) => a.startSec - b.startSec);
}

export function exportSrtSubtitles(clips: TimelineClip[]): string {
  const subClips = clips
    .filter((c) => c.kind === 'subtitle' && (c.subtitleText ?? '').trim().length > 0)
    .sort((a, b) => a.startSec - b.startSec);

  return subClips
    .map((clip, idx) => {
      const startTs = formatSrtTimestamp(clip.startSec);
      const endTs = formatSrtTimestamp(clip.startSec + clip.durationSec);
      const body = (clip.subtitleText ?? '').trim();
      return `${idx + 1}\n${startTs} --> ${endTs}\n${body}`;
    })
    .join('\n\n');
}

// ============================================================================
// Scientific CSV Telemetry Parser & Linear Interpolator
// ============================================================================

export function parseTelemetryCsv(
  csvText: string,
  title = 'In-Situ Telemetry',
  sourceFileName?: string
): TelemetrySeries | null {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length < 2) return null;

  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const splitRow = (row: string) => row.split(sep).map((s) => s.trim().replace(/^"|"$/g, ''));

  const firstCells = splitRow(lines[0]);
  const hasHeader = firstCells.some((c) => Number.isNaN(Number(c)));
  const headers = hasHeader ? firstCells : ['Time (s)', 'Signal', 'Secondary'];
  const startRow = hasHeader ? 1 : 0;

  const extractUnit = (colName: string, fallback: string): string => {
    const match = colName.match(/\(([^)]+)\)/);
    return match ? match[1].trim() : fallback;
  };

  const points: TelemetryPoint[] = [];
  for (let i = startRow; i < lines.length; i += 1) {
    const cells = splitRow(lines[i]);
    if (cells.length < 2) continue;
    const t = Number(cells[0]);
    const v = Number(cells[1]);
    if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
    const v2 = cells.length >= 3 && cells[2] !== '' ? Number(cells[2]) : undefined;
    points.push({
      timeSec: t,
      value: v,
      secondaryValue: v2 !== undefined && Number.isFinite(v2) ? v2 : undefined,
    });
  }

  if (points.length < 2) return null;
  points.sort((a, b) => a.timeSec - b.timeSec);

  const yHeader = headers[1] || 'Signal';
  const secHeader = headers[2];

  return {
    id: makeVideoId('telemetry'),
    title,
    xLabel: headers[0] || 'Time (s)',
    yLabel: yHeader.replace(/\s*\([^)]*\)/, '').trim() || yHeader,
    yUnit: extractUnit(yHeader, ''),
    secondaryLabel: secHeader ? secHeader.replace(/\s*\([^)]*\)/, '').trim() || secHeader : undefined,
    secondaryUnit: secHeader ? extractUnit(secHeader, '') : undefined,
    points,
    sourceFileName,
  };
}

export function sampleTelemetryAtTime(series: TelemetrySeries, tSec: number): TelemetrySample {
  const pts = series.points;
  if (!pts.length) {
    return { timeSec: tSec, value: 0, progress: 0, minValue: 0, maxValue: 0, pointIndex: 0 };
  }

  let minValue = pts[0].value;
  let maxValue = pts[0].value;
  for (let i = 1; i < pts.length; i += 1) {
    if (pts[i].value < minValue) minValue = pts[i].value;
    if (pts[i].value > maxValue) maxValue = pts[i].value;
  }

  const first = pts[0];
  const last = pts[pts.length - 1];
  const totalSpan = Math.max(1e-9, last.timeSec - first.timeSec);
  const progress = clampNum((tSec - first.timeSec) / totalSpan, 0, 1);

  if (tSec <= first.timeSec) {
    return {
      timeSec: tSec,
      value: first.value,
      secondaryValue: first.secondaryValue,
      progress: 0,
      minValue,
      maxValue,
      pointIndex: 0,
    };
  }
  if (tSec >= last.timeSec) {
    return {
      timeSec: tSec,
      value: last.value,
      secondaryValue: last.secondaryValue,
      progress: 1,
      minValue,
      maxValue,
      pointIndex: pts.length - 1,
    };
  }

  // Binary search bracketing interval
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].timeSec <= tSec) lo = mid;
    else hi = mid;
  }

  const p0 = pts[lo];
  const p1 = pts[hi];
  const segSpan = Math.max(1e-9, p1.timeSec - p0.timeSec);
  const alpha = clampNum((tSec - p0.timeSec) / segSpan, 0, 1);
  const value = p0.value + (p1.value - p0.value) * alpha;
  const secondaryValue =
    p0.secondaryValue !== undefined && p1.secondaryValue !== undefined
      ? p0.secondaryValue + (p1.secondaryValue - p0.secondaryValue) * alpha
      : p0.secondaryValue;

  return {
    timeSec: tSec,
    value,
    secondaryValue,
    progress,
    minValue,
    maxValue,
    pointIndex: lo,
  };
}

// ============================================================================
// Timecode Formatter
// ============================================================================

export function formatTimecode(sec: number, fps = 30): string {
  const safe = Math.max(0, sec);
  const wholeSec = Math.floor(safe);
  const frac = safe - wholeSec;
  const frames = Math.min(Math.max(1, fps) - 1, Math.floor(frac * fps));
  const s = wholeSec % 60;
  const totalMin = Math.floor(wholeSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(frames).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(frames).padStart(2, '0')}`;
}

// ============================================================================
// Deterministic Canvas 2D Multi-Track Compositor
// ============================================================================

function getActiveClipsOnTrack(track: VideoTrack, playheadSec: number): TimelineClip[] {
  if (!track.visible) return [];
  return track.clips.filter(
    (c) => playheadSec >= c.startSec - 1e-6 && playheadSec < c.startSec + c.durationSec - 1e-6
  );
}

function computeClipEnvelopeOpacity(clip: TimelineClip, localSec: number): number {
  let alpha = clampNum(clip.opacity, 0, 1);
  if (clip.fadeInSec > 0 && localSec < clip.fadeInSec) {
    alpha *= clampNum(localSec / clip.fadeInSec, 0, 1);
  }
  const remaining = clip.durationSec - localSec;
  if (clip.fadeOutSec > 0 && remaining < clip.fadeOutSec) {
    alpha *= clampNum(remaining / clip.fadeOutSec, 0, 1);
  }
  return clampNum(alpha, 0, 1);
}

function getSourceDimensions(src: MediaRenderSource): { w: number; h: number } {
  if (typeof HTMLVideoElement !== 'undefined' && src instanceof HTMLVideoElement) {
    return { w: src.videoWidth || 1280, h: src.videoHeight || 720 };
  }
  if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
    return { w: src.naturalWidth || src.width || 640, h: src.naturalHeight || src.height || 480 };
  }
  return { w: (src as HTMLCanvasElement).width || 640, h: (src as HTMLCanvasElement).height || 480 };
}

function resolveVisualMediaSource(
  clip: TimelineClip,
  localSec: number,
  project: VideoProject,
  mediaCache: Map<string, MediaRenderSource>
): MediaRenderSource | null {
  if (clip.kind === 'image_sequence') {
    const sourceTime = clip.trimInSec + localSec * clip.speed;
    if (clip.frameMediaIds && clip.frameMediaIds.length > 0) {
      const seqFps = clampNum(clip.fps ?? 2, 1, 60);
      const frameIdx = clampNum(
        Math.floor(sourceTime * seqFps),
        0,
        clip.frameMediaIds.length - 1
      );
      const targetId = clip.frameMediaIds[frameIdx];
      return mediaCache.get(targetId) ?? mediaCache.get(clip.frameMediaIds[0]) ?? null;
    }
    if (clip.mediaId) {
      const asset = project.mediaPool.find((m) => m.id === clip.mediaId);
      if (asset?.frameUrls && asset.frameUrls.length > 0) {
        const seqFps = clampNum(clip.fps ?? asset.fps ?? 2, 1, 60);
        const frameIdx = clampNum(
          Math.floor(sourceTime * seqFps),
          0,
          asset.frameUrls.length - 1
        );
        return (
          mediaCache.get(`${asset.id}#${frameIdx}`) ??
          mediaCache.get(asset.id) ??
          null
        );
      }
    }
  }
  if (clip.mediaId) {
    return mediaCache.get(clip.mediaId) ?? null;
  }
  return null;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function renderVisualClip(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localSec: number,
  project: VideoProject,
  mediaCache: Map<string, MediaRenderSource>,
  isPip: boolean
): void {
  const W = project.width;
  const H = project.height;
  const source = resolveVisualMediaSource(clip, localSec, project, mediaCache);

  const transDur = clip.transitionIn !== 'none' ? Math.min(clip.transitionDurationSec, clip.durationSec * 0.6) : 0;
  const transProgress = transDur > 0 ? clampNum(localSec / transDur, 0, 1) : 1;

  let alpha = computeClipEnvelopeOpacity(clip, localSec);
  if (clip.transitionIn === 'crossfade') {
    alpha *= transProgress;
  }

  ctx.save();
  ctx.globalAlpha = alpha;

  // Transition spatial effects
  if (clip.transitionIn === 'wipe_left' && transProgress < 1) {
    ctx.beginPath();
    ctx.rect(0, 0, W * transProgress, H);
    ctx.clip();
  }

  let slideOffsetY = 0;
  let zoomMult = 1;
  if (clip.transitionIn === 'slide_up' && transProgress < 1) {
    slideOffsetY = (1 - transProgress) * H * 0.35;
  } else if (clip.transitionIn === 'zoom_in' && transProgress < 1) {
    zoomMult = 0.72 + 0.28 * transProgress;
  }

  // Ken Burns interpolation
  const clipProgress = clampNum(localSec / Math.max(0.001, clip.durationSec), 0, 1);
  const kbScale = clip.kenBurns.enabled
    ? clip.kenBurns.startScale + (clip.kenBurns.endScale - clip.kenBurns.startScale) * clipProgress
    : 1;
  const kbX = clip.kenBurns.enabled
    ? clip.kenBurns.startX + (clip.kenBurns.endX - clip.kenBurns.startX) * clipProgress
    : 0;
  const kbY = clip.kenBurns.enabled
    ? clip.kenBurns.startY + (clip.kenBurns.endY - clip.kenBurns.startY) * clipProgress
    : 0;

  const { brightness, contrast, saturation } = clip.colorAdjust;
  if (brightness !== 100 || contrast !== 100 || saturation !== 100) {
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
  }

  const cx = W * (0.5 + clip.transform.x + kbX);
  const cy = H * (0.5 + clip.transform.y + kbY) + slideOffsetY;
  const totalScale = clip.transform.scale * kbScale * zoomMult;

  ctx.translate(cx, cy);
  if (clip.transform.rotationDeg !== 0) {
    ctx.rotate((clip.transform.rotationDeg * Math.PI) / 180);
  }
  ctx.scale(totalScale, totalScale);

  if (source) {
    const { w: sw, h: sh } = getSourceDimensions(source);
    const fitBoxW = isPip ? W * 0.42 : W;
    const fitBoxH = isPip ? H * 0.42 : H;
    const aspectSrc = sw / Math.max(1, sh);
    const aspectBox = fitBoxW / Math.max(1, fitBoxH);
    let drawW = fitBoxW;
    let drawH = fitBoxH;
    if (aspectSrc > aspectBox) {
      drawH = fitBoxW / aspectSrc;
    } else {
      drawW = fitBoxH * aspectSrc;
    }

    if (isPip) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 18;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      drawRoundedRectPath(ctx, -drawW / 2 - 6, -drawH / 2 - 6, drawW + 12, drawH + 12, 10);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, -drawW / 2 - 6, -drawH / 2 - 6, drawW + 12, drawH + 12, 10);
      ctx.stroke();
    }

    try {
      ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
    } catch {
      // Video element not ready yet; fall back cleanly without crashing
    }
  } else {
    // Graceful placeholder card if clip media has no decoded raster yet
    const boxW = isPip ? W * 0.36 : W * 0.72;
    const boxH = isPip ? H * 0.3 : H * 0.55;
    ctx.fillStyle = '#111827';
    drawRoundedRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 12);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 ${Math.round(H * 0.028)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(clip.name, 0, 0);
  }

  ctx.restore();
}

function renderAnnotationClip(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  playheadSec: number,
  localSec: number,
  project: VideoProject
): void {
  const spec = clip.annotationSpec;
  if (!spec) return;
  const W = project.width;
  const H = project.height;
  const scaleFactor = H / 1080;
  const fontSize = Math.max(12, Math.round(spec.fontSize * scaleFactor));
  const x = spec.xPct * W;
  const y = spec.yPct * H;
  const alpha = computeClipEnvelopeOpacity(clip, localSec);

  ctx.save();
  ctx.globalAlpha = alpha;

  if (spec.kind === 'timecode') {
    const prefix = spec.prefix ?? 't = ';
    const unit = spec.unit ?? 's';
    const label = `${prefix}${playheadSec.toFixed(1)} ${unit}`;
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const metrics = ctx.measureText(label);
    const padX = Math.round(14 * scaleFactor);
    const padY = Math.round(9 * scaleFactor);
    const bw = metrics.width + padX * 2;
    const bh = fontSize + padY * 2;
    ctx.fillStyle = spec.bgColor ?? 'rgba(15, 23, 42, 0.82)';
    drawRoundedRectPath(ctx, x, y, bw, bh, 8 * scaleFactor);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = Math.max(1, 1.5 * scaleFactor);
    ctx.stroke();
    ctx.fillStyle = spec.color || '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + padX, y + bh / 2);
  } else if (spec.kind === 'scale_bar') {
    const barW = Math.max(40, (spec.scaleBarWidthPct ?? 0.14) * W);
    const barH = Math.max(4, Math.round(6 * scaleFactor));
    const label = spec.scaleBarLengthLabel ?? spec.text ?? '20 µm';
    const pad = Math.round(10 * scaleFactor);
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const boxW = Math.max(barW + pad * 2, ctx.measureText(label).width + pad * 2);
    const boxH = fontSize + barH + pad * 2.6;
    ctx.fillStyle = spec.bgColor ?? 'rgba(15, 23, 42, 0.72)';
    drawRoundedRectPath(ctx, x, y, boxW, boxH, 6 * scaleFactor);
    ctx.fill();

    const barX = x + (boxW - barW) / 2;
    const barY = y + boxH - pad - barH;
    ctx.fillStyle = spec.color || '#ffffff';
    ctx.fillRect(barX, barY, barW, barH);
    // End ticks
    ctx.fillRect(barX, barY - barH, Math.max(2, 2.5 * scaleFactor), barH * 2);
    ctx.fillRect(barX + barW - Math.max(2, 2.5 * scaleFactor), barY - barH, Math.max(2, 2.5 * scaleFactor), barH * 2);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label, x + boxW / 2, y + pad * 0.7);
  } else if (spec.kind === 'arrow') {
    const x2 = (spec.endXPct ?? Math.min(0.95, spec.xPct + 0.12)) * W;
    const y2 = (spec.endYPct ?? Math.min(0.95, spec.yPct + 0.1)) * H;
    const angle = Math.atan2(y2 - y, x2 - x);
    const headLen = Math.max(12, 20 * scaleFactor);
    ctx.strokeStyle = spec.color || '#facc15';
    ctx.fillStyle = spec.color || '#facc15';
    ctx.lineWidth = Math.max(2.5, 4 * scaleFactor);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();

    if (spec.text) {
      ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
      const tw = ctx.measureText(spec.text).width;
      const padX = Math.round(10 * scaleFactor);
      const padY = Math.round(6 * scaleFactor);
      ctx.fillStyle = spec.bgColor ?? 'rgba(15, 23, 42, 0.8)';
      drawRoundedRectPath(ctx, x - padX, y - fontSize - padY * 2, tw + padX * 2, fontSize + padY * 1.6, 6 * scaleFactor);
      ctx.fill();
      ctx.fillStyle = spec.color || '#facc15';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(spec.text, x, y - padY * 0.8);
    }
  } else if (spec.kind === 'text_box') {
    const label = spec.text || clip.name;
    ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
    const lines = label.split('\n');
    const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const lineH = fontSize * 1.3;
    const padX = Math.round(16 * scaleFactor);
    const padY = Math.round(10 * scaleFactor);
    const bw = maxW + padX * 2;
    const bh = lines.length * lineH + padY * 2;
    ctx.fillStyle = spec.bgColor ?? 'rgba(15, 23, 42, 0.78)';
    drawRoundedRectPath(ctx, x, y, bw, bh, 8 * scaleFactor);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = Math.max(1, 1.5 * scaleFactor);
    ctx.stroke();
    ctx.fillStyle = spec.color || '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((line, idx) => {
      ctx.fillText(line, x + padX, y + padY + idx * lineH);
    });
  } else if (spec.kind === 'telemetry_hud') {
    const series =
      project.telemetrySeries.find((s) => s.id === spec.telemetrySeriesId) ??
      project.telemetrySeries[0];
    const cardW = Math.round(370 * scaleFactor);
    const cardH = Math.round(212 * scaleFactor);
    const safeX = Math.max(8 * scaleFactor, Math.min(x, W - cardW - 14 * scaleFactor));
    const safeY = Math.max(8 * scaleFactor, Math.min(y, H - cardH - 14 * scaleFactor));
    ctx.fillStyle = spec.bgColor ?? 'rgba(10, 15, 28, 0.9)';
    drawRoundedRectPath(ctx, safeX, safeY, cardW, cardH, 10 * scaleFactor);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = Math.max(1, 1.5 * scaleFactor);
    ctx.stroke();

    const pad = Math.round(14 * scaleFactor);
    const titleFont = Math.max(10, Math.round(16 * scaleFactor));
    const numFont = Math.max(14, Math.round(26 * scaleFactor));
    const secFont = Math.max(11, Math.round(18 * scaleFactor));

    if (!series || series.points.length < 2) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = `600 ${titleFont}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('Telemetry HUD · No CSV Bound', safeX + pad, safeY + pad);
    } else {
      const sample = sampleTelemetryAtTime(series, playheadSec);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = `600 ${titleFont}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(series.title.slice(0, 32), safeX + pad, safeY + pad * 0.85);

      // Live primary value readout
      ctx.fillStyle = spec.color || '#38bdf8';
      ctx.font = `700 ${numFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const mainReadout = `${series.yLabel}: ${sample.value.toFixed(2)} ${series.yUnit}`.trim();
      ctx.fillText(mainReadout, safeX + pad, safeY + Math.round(36 * scaleFactor));

      // Live secondary value readout
      if (sample.secondaryValue !== undefined && series.secondaryLabel) {
        ctx.fillStyle = '#34d399';
        ctx.font = `600 ${secFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillText(
          `${series.secondaryLabel}: ${sample.secondaryValue.toFixed(2)} ${series.secondaryUnit ?? ''}`.trim(),
          safeX + pad,
          safeY + Math.round(70 * scaleFactor)
        );
      }

      // Mini real-time sparkline plot with clean top gap
      const plotX = safeX + pad;
      const plotY = safeY + Math.round(104 * scaleFactor);
      const plotW = cardW - pad * 2;
      const plotH = cardH - Math.round(118 * scaleFactor);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
      ctx.fillRect(plotX, plotY, plotW, plotH);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1;
      ctx.strokeRect(plotX, plotY, plotW, plotH);

      const tMin = series.points[0].timeSec;
      const tMax = series.points[series.points.length - 1].timeSec;
      const tSpan = Math.max(1e-6, tMax - tMin);
      const vSpan = Math.max(1e-6, sample.maxValue - sample.minValue);

      // Full curve (dimmed)
      ctx.beginPath();
      series.points.forEach((pt, idx) => {
        const px = plotX + ((pt.timeSec - tMin) / tSpan) * plotW;
        const py = plotY + plotH - ((pt.value - sample.minValue) / vSpan) * (plotH - 10) - 5;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
      ctx.lineWidth = Math.max(1, 1.5 * scaleFactor);
      ctx.stroke();

      // Elapsed curve (bright cyan)
      const curX = plotX + sample.progress * plotW;
      const curY = plotY + plotH - ((sample.value - sample.minValue) / vSpan) * (plotH - 10) - 5;
      ctx.beginPath();
      let started = false;
      for (const pt of series.points) {
        if (pt.timeSec > playheadSec) break;
        const px = plotX + ((pt.timeSec - tMin) / tSpan) * plotW;
        const py = plotY + plotH - ((pt.value - sample.minValue) / vSpan) * (plotH - 10) - 5;
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      if (started) {
        ctx.lineTo(curX, curY);
        ctx.strokeStyle = spec.color || '#38bdf8';
        ctx.lineWidth = Math.max(1.5, 2.5 * scaleFactor);
        ctx.stroke();
      }

      // Live playhead dot
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(curX, curY, Math.max(3, 4.5 * scaleFactor), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function renderSubtitleClip(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localSec: number,
  project: VideoProject
): void {
  const text = (clip.subtitleText ?? '').trim();
  if (!text) return;
  const W = project.width;
  const H = project.height;
  const scaleFactor = H / 1080;
  const fontSize = Math.max(14, Math.round((clip.subtitleFontSize ?? 34) * scaleFactor));
  const alpha = computeClipEnvelopeOpacity(clip, localSec);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  const lines = text.split('\n');
  const lineH = fontSize * 1.35;
  const maxW = Math.min(W * 0.88, Math.max(...lines.map((l) => ctx.measureText(l).width)));
  const padX = Math.round(24 * scaleFactor);
  const padY = Math.round(12 * scaleFactor);
  const boxW = maxW + padX * 2;
  const boxH = lines.length * lineH + padY * 2;
  const boxX = (W - boxW) / 2;
  const boxY = H - boxH - Math.round(42 * scaleFactor);

  ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
  drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, 8 * scaleFactor);
  ctx.fill();

  ctx.fillStyle = clip.subtitleColor || '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  lines.forEach((line, idx) => {
    ctx.fillText(line, W / 2, boxY + padY + idx * lineH, W * 0.88);
  });

  ctx.restore();
}

/**
 * Deterministic Canvas 2D multi-track frame renderer.
 * Composites bottom-to-top: V1 video/timelapse -> V2 overlay/PiP -> FX annotations/HUD -> T1 subtitles.
 */
export function renderTimelineFrame(
  ctx: CanvasRenderingContext2D,
  project: VideoProject,
  playheadSec: number,
  mediaCache: Map<string, MediaRenderSource>
): void {
  const W = project.width;
  const H = project.height;

  ctx.save();
  ctx.fillStyle = project.backgroundColor || '#0b0e17';
  ctx.fillRect(0, 0, W, H);

  const trackOrder: VideoTrackKind[] = ['video', 'overlay_pip', 'annotation', 'subtitle'];
  for (const kind of trackOrder) {
    const tracks = project.tracks.filter((t) => t.kind === kind && t.visible);
    for (const track of tracks) {
      const activeClips = getActiveClipsOnTrack(track, playheadSec);
      for (const clip of activeClips) {
        const localSec = Math.max(0, playheadSec - clip.startSec);
        if (kind === 'video') {
          renderVisualClip(ctx, clip, localSec, project, mediaCache, false);
        } else if (kind === 'overlay_pip') {
          renderVisualClip(ctx, clip, localSec, project, mediaCache, true);
        } else if (kind === 'annotation') {
          renderAnnotationClip(ctx, clip, playheadSec, localSec, project);
        } else if (kind === 'subtitle') {
          renderSubtitleClip(ctx, clip, localSec, project);
        }
      }
    }
  }

  ctx.restore();
}

// ============================================================================
// Project Lossless Serialization (.lfvid.json)
// ============================================================================

export function serializeVideoProject(project: VideoProject): string {
  return JSON.stringify(project, null, 2);
}

export function deserializeVideoProject(jsonText: string): VideoProject {
  const parsed = JSON.parse(jsonText) as Partial<VideoProject>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tracks)) {
    throw new Error('Invalid LabFlow Video Director (.lfvid.json) project file');
  }
  const base = createBlankVideoProject('1080p_30', parsed.name || 'Imported Video Project');
  const hydrated: VideoProject = {
    version: '1.0',
    id: typeof parsed.id === 'string' && parsed.id ? parsed.id : base.id,
    name: typeof parsed.name === 'string' && parsed.name ? parsed.name : base.name,
    width: typeof parsed.width === 'number' && parsed.width >= 160 ? parsed.width : base.width,
    height: typeof parsed.height === 'number' && parsed.height >= 120 ? parsed.height : base.height,
    fps: typeof parsed.fps === 'number' && parsed.fps >= 1 ? parsed.fps : base.fps,
    durationSec: typeof parsed.durationSec === 'number' && parsed.durationSec > 0 ? parsed.durationSec : base.durationSec,
    backgroundColor: typeof parsed.backgroundColor === 'string' ? parsed.backgroundColor : '#0b0e17',
    tracks: parsed.tracks.map((tr) => ({
      id: tr.id,
      kind: tr.kind,
      label: tr.label,
      visible: tr.visible ?? true,
      muted: tr.muted ?? false,
      locked: tr.locked ?? false,
      clips: Array.isArray(tr.clips) ? tr.clips.map((c) => createTimelineClip(c)) : [],
    })),
    mediaPool: Array.isArray(parsed.mediaPool) ? parsed.mediaPool.map((m) => ({ ...m })) : [],
    telemetrySeries: Array.isArray(parsed.telemetrySeries)
      ? parsed.telemetrySeries.map((s) => ({
          ...s,
          points: Array.isArray(s.points) ? s.points.map((p) => ({ ...p })) : [],
        }))
      : [],
  };
  return recomputeProjectDuration(hydrated);
}

// ============================================================================
// Sample Scientific Preset (Only exposed in secondary "Load Sample ▾" & tests)
// ============================================================================

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function buildOperandoMicroscopyFrameSvg(frameIdx: number, totalFrames: number): string {
  const progress = frameIdx / Math.max(1, totalFrames - 1);
  const potential = (0.2 + 1.05 * Math.sin(progress * Math.PI)).toFixed(2);
  const crystalCount = 5 + frameIdx * 4;
  const grains: string[] = [];
  for (let i = 0; i < crystalCount; i += 1) {
    const seed = (i * 97 + frameIdx * 23) % 1000;
    const cx = 140 + ((seed * 73) % 980);
    const cy = 120 + ((seed * 41) % 480);
    const r = 10 + ((seed * 19) % 24) * (0.55 + progress * 0.75);
    const lum = 145 + ((seed * 13) % 85);
    grains.push(
      `<circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="rgb(${lum},${lum + 10},${Math.min(255, lum + 25)})" opacity="${(0.42 + progress * 0.45).toFixed(2)}" />`
    );
  }
  const seiHeight = 36 + Math.round(progress * 95);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
    <defs>
      <radialGradient id="g${frameIdx}" cx="50%" cy="48%" r="65%">
        <stop offset="0%" stop-color="#1e293b"/>
        <stop offset="65%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#020617"/>
      </radialGradient>
    </defs>
    <rect width="1280" height="720" fill="url(#g${frameIdx})"/>
    <g stroke="#334155" stroke-width="1" opacity="0.25">
      <line x1="0" y1="180" x2="1280" y2="180"/><line x1="0" y1="360" x2="1280" y2="360"/><line x1="0" y1="540" x2="1280" y2="540"/>
      <line x1="320" y1="0" x2="320" y2="720"/><line x1="640" y1="0" x2="640" y2="720"/><line x1="960" y1="0" x2="960" y2="720"/>
    </g>
    <rect x="0" y="${720 - seiHeight}" width="1280" height="${seiHeight}" fill="#38bdf8" opacity="0.16"/>
    <line x1="0" y1="${720 - seiHeight}" x2="1280" y2="${720 - seiHeight}" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="8 6" opacity="0.7"/>
    ${grains.join('')}
    <text x="36" y="684" fill="#94a3b8" font-family="monospace" font-size="18">JEOL In-Situ EC-SEM · Frame ${frameIdx + 1}/${totalFrames} · E = ${potential} V vs. Ag/AgCl</text>
  </svg>`;
}

function buildSamplePipChartSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="320" viewBox="0 0 520 320">
    <rect width="520" height="320" rx="12" fill="#0f172a"/>
    <rect x="54" y="34" width="436" height="224" fill="#020617" stroke="#334155" stroke-width="1.5"/>
    <path d="M54 220 C125 190, 175 110, 265 76 C345 104, 410 175, 490 218" fill="none" stroke="#38bdf8" stroke-width="3.5"/>
    <path d="M54 236 C135 215, 195 162, 265 130 C350 158, 415 205, 490 232" fill="none" stroke="#34d399" stroke-width="2.5" stroke-dasharray="6 4"/>
    <text x="54" y="22" fill="#e2e8f0" font-family="sans-serif" font-size="15" font-weight="700">Operando CV / Sample_A (20 mV/s)</text>
    <text x="272" y="294" text-anchor="middle" fill="#94a3b8" font-family="monospace" font-size="13">Potential Ewe (V vs. Ag/AgCl)</text>
    <text x="18" y="150" transform="rotate(-90 18 150)" text-anchor="middle" fill="#94a3b8" font-family="monospace" font-size="13">Current (mA/cm²)</text>
  </svg>`;
}

export function createSampleVideoProject(preset: 'insitu_timelapse' = 'insitu_timelapse'): VideoProject {
  if (preset !== 'insitu_timelapse') {
    return createBlankVideoProject('720p_30', 'Untitled Lab Video');
  }

  const project = createBlankVideoProject('720p_30', 'In-Situ Sample_A Operando Timelapse');
  const nowIso = new Date().toISOString();

  // 6 operando microscopy frames
  const frameUrls = Array.from({ length: 6 }, (_, i) =>
    svgToDataUrl(buildOperandoMicroscopyFrameSvg(i, 6))
  );

  const seqAsset: MediaPoolAsset = {
    id: 'asset-sample-seq',
    name: 'Sample_A_Operando_SEM_Seq (6f)',
    kind: 'image_sequence',
    durationSec: 12,
    width: 1280,
    height: 720,
    srcUrl: frameUrls[0],
    frameUrls,
    fps: 0.5,
    mimeType: 'image/svg+xml',
    addedAt: nowIso,
  };

  const pipAsset: MediaPoolAsset = {
    id: 'asset-sample-pip',
    name: 'GraphStudio_CV_Overlay.svg',
    kind: 'lab_asset',
    durationSec: 8,
    width: 520,
    height: 320,
    srcUrl: svgToDataUrl(buildSamplePipChartSvg()),
    mimeType: 'image/svg+xml',
    addedAt: nowIso,
  };

  // Real-format CSV telemetry series (12 seconds electrochemical charge/discharge cycle)
  const csvSample = [
    'Time (s),Potential (V),Current (mA)',
    '0.0,0.20,0.40',
    '1.5,0.48,4.15',
    '3.0,0.82,7.80',
    '4.5,1.08,9.40',
    '6.0,1.25,6.20',
    '7.5,1.02,-5.60',
    '9.0,0.72,-7.90',
    '10.5,0.44,-4.80',
    '12.0,0.22,-0.60',
  ].join('\n');

  const telemetry = parseTelemetryCsv(csvSample, 'Sample_A Operando EC', 'Sample_A_Operando_EC.csv')!;
  telemetry.id = 'telemetry-sample-ec';

  project.mediaPool = [seqAsset, pipAsset];
  project.telemetrySeries = [telemetry];

  const mainClip = createTimelineClip({
    id: 'clip-sample-main',
    trackId: 'track-v1',
    mediaId: seqAsset.id,
    kind: 'image_sequence',
    name: 'Operando SEM Timelapse',
    startSec: 0,
    durationSec: 12,
    trimInSec: 0,
    trimOutSec: 12,
    fps: 0.5,
    transitionIn: 'crossfade',
    transitionDurationSec: 0.6,
    kenBurns: {
      enabled: true,
      startScale: 1.0,
      endScale: 1.08,
      startX: 0,
      endX: -0.02,
      startY: 0,
      endY: -0.01,
    },
  });

  const pipClip = createTimelineClip({
    id: 'clip-sample-pip',
    trackId: 'track-v2',
    mediaId: pipAsset.id,
    kind: 'overlay_pip',
    name: 'CV Curve PiP',
    startSec: 2,
    durationSec: 8,
    opacity: 0.94,
    transitionIn: 'slide_up',
    transitionDurationSec: 0.5,
    transform: { x: -0.28, y: 0.14, scale: 0.78, rotationDeg: 0 },
  });

  const timecodeClip = createTimelineClip({
    id: 'clip-sample-timecode',
    trackId: 'track-fx',
    kind: 'annotation',
    name: 'Dynamic Timecode',
    startSec: 0,
    durationSec: 12,
    annotationSpec: {
      kind: 'timecode',
      prefix: 't = ',
      unit: 's',
      xPct: 0.03,
      yPct: 0.04,
      fontSize: 32,
      color: '#f8fafc',
      bgColor: 'rgba(15, 23, 42, 0.84)',
    },
  });

  const scaleBarClip = createTimelineClip({
    id: 'clip-sample-scalebar',
    trackId: 'track-fx',
    kind: 'annotation',
    name: 'Scale Bar 20 µm',
    startSec: 0,
    durationSec: 12,
    annotationSpec: {
      kind: 'scale_bar',
      scaleBarLengthLabel: '20 µm',
      scaleBarWidthPct: 0.14,
      xPct: 0.82,
      yPct: 0.78,
      fontSize: 24,
      color: '#ffffff',
    },
  });

  const hudClip = createTimelineClip({
    id: 'clip-sample-hud',
    trackId: 'track-fx',
    kind: 'annotation',
    name: 'Live Telemetry HUD',
    startSec: 0,
    durationSec: 12,
    annotationSpec: {
      kind: 'telemetry_hud',
      xPct: 0.69,
      yPct: 0.04,
      fontSize: 22,
      color: '#38bdf8',
      telemetrySeriesId: telemetry.id,
    },
  });

  const arrowClip = createTimelineClip({
    id: 'clip-sample-arrow',
    trackId: 'track-fx',
    kind: 'annotation',
    name: 'Nucleation Arrow',
    startSec: 3.5,
    durationSec: 5.5,
    annotationSpec: {
      kind: 'arrow',
      text: 'Interfacial Nucleation Front',
      xPct: 0.34,
      yPct: 0.23,
      endXPct: 0.51,
      endYPct: 0.44,
      fontSize: 24,
      color: '#facc15',
    },
  });

  const sampleSrt = [
    '1',
    '00:00:00,200 --> 00:00:04,000',
    'Stage I: Initial open-circuit equilibrium of Sample_A electrode',
    '',
    '2',
    '00:00:04,200 --> 00:00:08,500',
    'Stage II: Anodic charging to 1.25 V triggers reversible interfacial nucleation',
    '',
    '3',
    '00:00:08,700 --> 00:00:11,800',
    'Stage III: Cathodic discharge restores baseline morphology (Rs = 0.52 Ω)',
  ].join('\n');

  const subtitleClips = parseSrtSubtitles(sampleSrt, 'track-t1');

  let out = addClipToTrack(project, 'track-v1', mainClip);
  out = addClipToTrack(out, 'track-v2', pipClip);
  out = addClipToTrack(out, 'track-fx', timecodeClip);
  out = addClipToTrack(out, 'track-fx', scaleBarClip);
  out = addClipToTrack(out, 'track-fx', hudClip);
  out = addClipToTrack(out, 'track-fx', arrowClip);
  for (const sub of subtitleClips) {
    out = addClipToTrack(out, 'track-t1', sub);
  }
  return recomputeProjectDuration(out);
}
