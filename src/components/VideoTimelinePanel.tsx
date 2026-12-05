// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useRef, useState } from 'react';
import {
  TimelineClip,
  VideoProject,
  VideoTrack,
  VideoTrackKind,
} from '../engines/videoDirectorEngine';
import { useI18n } from '../i18n/I18nContext';

interface VideoTimelinePanelProps {
  project: VideoProject;
  playheadSec: number;
  selectedClipId: string | null;
  snapEnabled: boolean;
  zoomPxPerSec: number;
  compactMode?: boolean;
  onSeek: (sec: number) => void;
  onSelectClip: (clipId: string | null) => void;
  onSplitAtPlayhead: () => void;
  onDeleteSelected: () => void;
  onRippleDeleteSelected: () => void;
  onToggleSnap: () => void;
  onChangeZoom: (pxPerSec: number) => void;
  onMoveClip: (clipId: string, nextTrackId: string, nextStartSec: number) => void;
  onTrimClip: (clipId: string, edge: 'left' | 'right', newTimeSec: number) => void;
  onToggleTrackFlag: (trackId: string, flag: 'visible' | 'muted' | 'locked') => void;
  onQuickAddAnnotation: () => void;
  onQuickAddSubtitle: () => void;
}

const TRACK_COLORS: Record<VideoTrackKind, { badge: string; clip: string; clipSelected: string }> = {
  video: {
    badge: 'border-l-blue-500 text-blue-700 dark:text-blue-300',
    clip: 'border-blue-500/70 bg-blue-600/85 text-white',
    clipSelected: 'border-amber-300 bg-blue-600 text-white ring-2 ring-amber-400',
  },
  overlay_pip: {
    badge: 'border-l-cyan-500 text-cyan-700 dark:text-cyan-300',
    clip: 'border-cyan-500/70 bg-cyan-600/85 text-white',
    clipSelected: 'border-amber-300 bg-cyan-600 text-white ring-2 ring-amber-400',
  },
  annotation: {
    badge: 'border-l-amber-500 text-amber-700 dark:text-amber-300',
    clip: 'border-amber-500/70 bg-amber-600/85 text-white',
    clipSelected: 'border-white bg-amber-600 text-white ring-2 ring-white',
  },
  subtitle: {
    badge: 'border-l-emerald-500 text-emerald-700 dark:text-emerald-300',
    clip: 'border-emerald-500/70 bg-emerald-600/85 text-white',
    clipSelected: 'border-amber-300 bg-emerald-600 text-white ring-2 ring-amber-400',
  },
  audio: {
    badge: 'border-l-violet-500 text-violet-700 dark:text-violet-300',
    clip: 'border-violet-500/70 bg-violet-600/85 text-white',
    clipSelected: 'border-amber-300 bg-violet-600 text-white ring-2 ring-amber-400',
  },
};

function computeTrackSubLanes(clips: TimelineClip[]): { laneCount: number; laneMap: Map<string, number> } {
  const laneEnds: number[] = [];
  const laneMap = new Map<string, number>();
  const ordered = [...clips].sort((a, b) => a.startSec - b.startSec);
  for (const clip of ordered) {
    let placedLane = -1;
    for (let i = 0; i < laneEnds.length; i += 1) {
      if (clip.startSec >= laneEnds[i] - 0.02) {
        placedLane = i;
        laneEnds[i] = clip.startSec + clip.durationSec;
        break;
      }
    }
    if (placedLane < 0) {
      placedLane = laneEnds.length;
      laneEnds.push(clip.startSec + clip.durationSec);
    }
    laneMap.set(clip.id, placedLane);
  }
  return { laneCount: Math.max(1, laneEnds.length), laneMap };
}

export const VideoTimelinePanel: React.FC<VideoTimelinePanelProps> = ({
  project,
  playheadSec,
  selectedClipId,
  snapEnabled,
  zoomPxPerSec,
  compactMode = false,
  onSeek,
  onSelectClip,
  onSplitAtPlayhead,
  onDeleteSelected,
  onRippleDeleteSelected,
  onToggleSnap,
  onChangeZoom,
  onMoveClip,
  onTrimClip,
  onToggleTrackFlag,
  onQuickAddAnnotation,
  onQuickAddSubtitle,
}) => {
  const { t } = useI18n();
  const tracksAreaRef = useRef<HTMLDivElement | null>(null);
  const [dragState, setDragState] = useState<{
    mode: 'scrub' | 'move' | 'trim-left' | 'trim-right';
    clipId?: string;
    trackId?: string;
    startClientX: number;
    origStartSec: number;
    origEndSec: number;
  } | null>(null);

  const totalTimelineSec = Math.max(project.durationSec + 2, 14);
  const timelineWidthPx = Math.max(640, Math.ceil(totalTimelineSec * zoomPxPerSec));
  const baseRowPx = compactMode ? 26 : 34;
  const subLanePx = compactMode ? 17 : 22;

  const trackLayouts = project.tracks.map((tr) => {
    const packed = computeTrackSubLanes(tr.clips);
    const visibleLanes = compactMode ? Math.min(2, packed.laneCount) : Math.min(4, packed.laneCount);
    const heightPx = packed.laneCount > 1 ? visibleLanes * subLanePx + 4 : baseRowPx;
    return { track: tr, packed, visibleLanes, heightPx };
  });

  const getTrackDisplayLabel = (track: VideoTrack): string => {
    switch (track.kind) {
      case 'video':
        return t('videoDirector.trackV1');
      case 'overlay_pip':
        return t('videoDirector.trackV2');
      case 'annotation':
        return t('videoDirector.trackFX');
      case 'subtitle':
        return t('videoDirector.trackT1');
      case 'audio':
        return t('videoDirector.trackA1');
    }
  };

  useEffect(() => {
    if (!dragState) return;
    const handlePointerMove = (e: PointerEvent) => {
      const dxPx = e.clientX - dragState.startClientX;
      const dxSec = dxPx / Math.max(10, zoomPxPerSec);
      if (dragState.mode === 'scrub' && tracksAreaRef.current) {
        const rect = tracksAreaRef.current.getBoundingClientRect();
        const relX = e.clientX - rect.left + tracksAreaRef.current.scrollLeft;
        const nextSec = Math.max(0, Math.min(project.durationSec, relX / zoomPxPerSec));
        onSeek(Math.round(nextSec * 100) / 100);
      } else if (dragState.mode === 'move' && dragState.clipId && dragState.trackId) {
        onMoveClip(dragState.clipId, dragState.trackId, Math.max(0, dragState.origStartSec + dxSec));
      } else if (dragState.mode === 'trim-left' && dragState.clipId) {
        onTrimClip(dragState.clipId, 'left', Math.max(0, dragState.origStartSec + dxSec));
      } else if (dragState.mode === 'trim-right' && dragState.clipId) {
        onTrimClip(dragState.clipId, 'right', Math.max(0.1, dragState.origEndSec + dxSec));
      }
    };
    const handlePointerUp = () => setDragState(null);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [dragState, zoomPxPerSec, project.durationSec, onSeek, onMoveClip, onTrimClip]);

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!tracksAreaRef.current) return;
    const rect = tracksAreaRef.current.getBoundingClientRect();
    const relX = e.clientX - rect.left + tracksAreaRef.current.scrollLeft;
    const nextSec = Math.max(0, Math.min(project.durationSec, relX / zoomPxPerSec));
    onSeek(Math.round(nextSec * 100) / 100);
    setDragState({
      mode: 'scrub',
      startClientX: e.clientX,
      origStartSec: nextSec,
      origEndSec: nextSec,
    });
  };

  const tickStepSec = zoomPxPerSec >= 80 ? 1 : zoomPxPerSec >= 40 ? 2 : 5;
  const ticks: number[] = [];
  for (let s = 0; s <= totalTimelineSec; s += tickStepSec) {
    ticks.push(s);
  }

  return (
    <section
      data-testid="vd-timeline-panel"
      className="flex flex-col border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950"
    >
      {/* Timeline Edit Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="vd-timeline-split-btn"
            onClick={onSplitAtPlayhead}
            disabled={!selectedClipId}
            className="border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            ✂ {t('videoDirector.timelineSplitBtn')}
          </button>
          <button
            type="button"
            data-testid="vd-timeline-delete-btn"
            onClick={onDeleteSelected}
            disabled={!selectedClipId}
            className="border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('videoDirector.timelineDeleteBtn')}
          </button>
          <button
            type="button"
            data-testid="vd-timeline-ripple-btn"
            onClick={onRippleDeleteSelected}
            disabled={!selectedClipId}
            className="border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            ⚡ {t('videoDirector.timelineRippleBtn')}
          </button>
          <button
            type="button"
            data-testid="vd-timeline-snap-btn"
            onClick={onToggleSnap}
            className={`border px-2 py-0.5 font-medium ${
              snapEnabled
                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-cyan-400 dark:bg-cyan-950/60 dark:text-cyan-200'
                : 'border-slate-300 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            🧲 {t('videoDirector.timelineSnapLabel')}
          </button>
          <span className="mx-1 h-3.5 w-px bg-slate-300 dark:bg-slate-700" />
          <button
            type="button"
            onClick={onQuickAddAnnotation}
            className="border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('videoDirector.timelineAddTextBtn')}
          </button>
          <button
            type="button"
            data-testid="vd-timeline-add-sub-btn"
            onClick={onQuickAddSubtitle}
            className="border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('videoDirector.timelineAddSubBtn')}
          </button>
        </div>

        <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
          <span>{t('videoDirector.timelineZoomLabel')}</span>
          <input
            type="range"
            min={25}
            max={140}
            step={5}
            aria-label="Timeline zoom"
            value={zoomPxPerSec}
            onChange={(e) => onChangeZoom(Number(e.target.value))}
            className="w-20 accent-blue-600"
          />
          <span className="tabular-nums">{zoomPxPerSec}px/s</span>
        </div>
      </div>

      {/* 5-Track Timeline Grid */}
      <div className="flex min-w-0">
        {/* Left Track Headers */}
        <div className="w-40 shrink-0 border-r border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
          {/* Ruler Header Corner */}
          <div className="flex h-6 items-center justify-between border-b border-slate-200 px-2 font-mono text-[10px] font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>TRACKS</span>
            <span className="tabular-nums">{playheadSec.toFixed(2)}s</span>
          </div>
          {trackLayouts.map(({ track, heightPx }) => (
            <div
              key={track.id}
              data-testid={`vd-track-header-${track.id}`}
              style={{ height: `${heightPx}px` }}
              className={`flex items-center justify-between border-b border-l-2 border-slate-200 px-1.5 text-[10px] dark:border-slate-800 ${TRACK_COLORS[track.kind].badge}`}
            >
              <span className="truncate font-semibold" title={getTrackDisplayLabel(track)}>
                {getTrackDisplayLabel(track)}
              </span>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  title="Toggle visibility"
                  onClick={() => onToggleTrackFlag(track.id, 'visible')}
                  className={`px-0.5 text-[10px] ${
                    track.visible ? 'opacity-100' : 'opacity-30 line-through'
                  }`}
                >
                  👁
                </button>
                <button
                  type="button"
                  title="Toggle mute"
                  onClick={() => onToggleTrackFlag(track.id, 'muted')}
                  className={`px-0.5 text-[10px] ${
                    track.muted ? 'text-rose-500 opacity-100' : 'opacity-45'
                  }`}
                >
                  🔇
                </button>
                <button
                  type="button"
                  title="Toggle lock"
                  onClick={() => onToggleTrackFlag(track.id, 'locked')}
                  className={`px-0.5 text-[10px] ${
                    track.locked ? 'text-amber-500 opacity-100' : 'opacity-40'
                  }`}
                >
                  🔒
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Right Scrollable Ruler & Lanes */}
        <div
          ref={tracksAreaRef}
          className="relative min-w-0 flex-1 overflow-x-auto bg-slate-100/50 dark:bg-slate-950"
        >
          <div className="relative" style={{ width: `${timelineWidthPx}px` }}>
            {/* Interactive Time Ruler */}
            <div
              data-testid="vd-timeline-ruler"
              onPointerDown={handleRulerPointerDown}
              className="relative h-6 cursor-ew-resize select-none border-b border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-900"
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: `${sec * zoomPxPerSec}px` }}
                  className="pointer-events-none absolute top-0 bottom-0 border-l border-slate-300 pl-1 font-mono text-[9px] text-slate-500 tabular-nums dark:border-slate-700 dark:text-slate-400"
                >
                  {sec}s
                </div>
              ))}
            </div>

            {/* Track Lanes */}
            {trackLayouts.map(({ track, packed, visibleLanes, heightPx }) => (
              <div
                key={track.id}
                data-testid={`vd-track-lane-${track.id}`}
                style={{ height: `${heightPx}px` }}
                onClick={(e) => {
                  if (e.target === e.currentTarget) onSelectClip(null);
                }}
                className={`relative border-b border-slate-200/80 dark:border-slate-800/80 ${
                  track.locked ? 'bg-slate-200/40 dark:bg-slate-900/60' : ''
                }`}
              >
                {track.clips.map((clip: TimelineClip) => {
                  const leftPx = clip.startSec * zoomPxPerSec;
                  const widthPx = Math.max(24, clip.durationSec * zoomPxPerSec);
                  const isSelected = clip.id === selectedClipId;
                  const palette = TRACK_COLORS[track.kind];
                  const laneIdx = Math.min(visibleLanes - 1, packed.laneMap.get(clip.id) ?? 0);
                  const clipTopPx = packed.laneCount > 1 ? 2 + laneIdx * subLanePx : 2;
                  const clipHeightPx = packed.laneCount > 1 ? subLanePx - 2 : baseRowPx - 5;

                  return (
                    <div
                      key={clip.id}
                      data-testid={`vd-clip-${clip.id}`}
                      data-clip-track={track.id}
                      style={{
                        left: `${leftPx}px`,
                        width: `${widthPx}px`,
                        top: `${clipTopPx}px`,
                        height: `${clipHeightPx}px`,
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectClip(clip.id);
                      }}
                      onPointerDown={(e) => {
                        if (track.locked) return;
                        e.stopPropagation();
                        onSelectClip(clip.id);
                        setDragState({
                          mode: 'move',
                          clipId: clip.id,
                          trackId: track.id,
                          startClientX: e.clientX,
                          origStartSec: clip.startSec,
                          origEndSec: clip.startSec + clip.durationSec,
                        });
                      }}
                      className={`group absolute flex cursor-grab select-none items-center overflow-hidden border px-1.5 text-[10px] font-medium active:cursor-grabbing ${
                        isSelected ? palette.clipSelected : palette.clip
                      }`}
                    >
                      {/* Left Trim Handle */}
                      <div
                        data-testid={`vd-clip-trim-left-${clip.id}`}
                        onPointerDown={(e) => {
                          if (track.locked) return;
                          e.stopPropagation();
                          onSelectClip(clip.id);
                          setDragState({
                            mode: 'trim-left',
                            clipId: clip.id,
                            trackId: track.id,
                            startClientX: e.clientX,
                            origStartSec: clip.startSec,
                            origEndSec: clip.startSec + clip.durationSec,
                          });
                        }}
                        className="absolute top-0 bottom-0 left-0 w-1.5 cursor-col-resize bg-black/20 hover:bg-amber-300"
                      />

                      <span className="truncate pl-1 pr-1">
                        {clip.kind === 'subtitle'
                          ? clip.subtitleText || clip.name
                          : clip.name}
                      </span>
                      <span className="ml-auto shrink-0 font-mono text-[9px] opacity-80 tabular-nums">
                        {clip.durationSec.toFixed(1)}s
                      </span>

                      {/* Right Trim Handle */}
                      <div
                        data-testid={`vd-clip-trim-right-${clip.id}`}
                        onPointerDown={(e) => {
                          if (track.locked) return;
                          e.stopPropagation();
                          onSelectClip(clip.id);
                          setDragState({
                            mode: 'trim-right',
                            clipId: clip.id,
                            trackId: track.id,
                            startClientX: e.clientX,
                            origStartSec: clip.startSec,
                            origEndSec: clip.startSec + clip.durationSec,
                          });
                        }}
                        className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize bg-black/20 hover:bg-amber-300"
                      />
                    </div>
                  );
                })}
              </div>
            ))}

            {/* Playhead Indicator Line */}
            <div
              data-testid="vd-playhead"
              style={{ left: `${playheadSec * zoomPxPerSec}px` }}
              className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 bg-rose-500"
            >
              <div className="absolute -top-0.5 -left-1.5 h-2.5 w-3.5 bg-rose-500 [clip-path:polygon(0_0,100%_0,50%_100%)]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
