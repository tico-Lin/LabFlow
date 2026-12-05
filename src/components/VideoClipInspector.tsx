// SPDX-License-Identifier: GPL-3.0-or-later
import React from 'react';
import {
  TimelineClip,
  VideoTransitionType,
} from '../engines/videoDirectorEngine';
import { useI18n } from '../i18n/I18nContext';

interface VideoClipInspectorProps {
  clip: TimelineClip | null;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
}

const TRANSITION_OPTIONS: { id: VideoTransitionType; key: string }[] = [
  { id: 'none', key: 'videoDirector.transitionNone' },
  { id: 'crossfade', key: 'videoDirector.transitionCrossfade' },
  { id: 'wipe_left', key: 'videoDirector.transitionWipeLeft' },
  { id: 'slide_up', key: 'videoDirector.transitionSlideUp' },
  { id: 'zoom_in', key: 'videoDirector.transitionZoomIn' },
];

export const VideoClipInspector: React.FC<VideoClipInspectorProps> = ({
  clip,
  onUpdateClip,
}) => {
  const { t } = useI18n();

  if (!clip) {
    return (
      <aside
        data-testid="vd-inspector-panel"
        className="flex h-full flex-col border-l border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div className="mb-2 text-[11px] font-semibold tracking-wide text-slate-700 uppercase dark:text-slate-200">
          {t('videoDirector.inspectorTitle')}
        </div>
        <div className="flex flex-1 items-center justify-center border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {t('videoDirector.noClipSelected')}
        </div>
      </aside>
    );
  }

  const isVisual =
    clip.kind === 'video' ||
    clip.kind === 'image' ||
    clip.kind === 'image_sequence' ||
    clip.kind === 'overlay_pip';
  const isAudio = clip.kind === 'audio' || clip.kind === 'video';
  const isAnnotation = clip.kind === 'annotation' && clip.annotationSpec;
  const isSubtitle = clip.kind === 'subtitle';

  return (
    <aside
      data-testid="vd-inspector-panel"
      className="flex h-full flex-col overflow-y-auto border-l border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/70"
    >
      <div className="mb-2 flex items-center justify-between border-b border-slate-200 pb-1.5 dark:border-slate-800">
        <span className="text-[11px] font-semibold tracking-wide text-slate-700 uppercase dark:text-slate-200">
          {t('videoDirector.inspectorTitle')}
        </span>
        <span className="font-mono text-[10px] text-slate-500 uppercase dark:text-slate-400">
          {clip.kind}
        </span>
      </div>

      <div className="space-y-2.5">
        {/* Clip Name */}
        <div>
          <label className="mb-0.5 block text-[10px] font-medium text-slate-500 dark:text-slate-400">
            {t('videoDirector.propName')}
          </label>
          <input
            type="text"
            data-testid="vd-inspector-name"
            value={clip.name}
            onChange={(e) => onUpdateClip(clip.id, { name: e.target.value })}
            className="w-full border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        {/* Timing: Start & Duration */}
        <div>
          <label className="mb-0.5 block text-[10px] font-medium text-slate-500 dark:text-slate-400">
            {t('videoDirector.propTiming')}
          </label>
          <div className="grid grid-cols-2 gap-1.5 font-mono">
            <input
              type="number"
              step={0.1}
              min={0}
              aria-label="Start seconds"
              value={Number(clip.startSec.toFixed(2))}
              onChange={(e) =>
                onUpdateClip(clip.id, { startSec: Math.max(0, parseFloat(e.target.value) || 0) })
              }
              className="w-full border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <input
              type="number"
              step={0.1}
              min={0.1}
              aria-label="Duration seconds"
              value={Number(clip.durationSec.toFixed(2))}
              onChange={(e) =>
                onUpdateClip(clip.id, {
                  durationSec: Math.max(0.1, parseFloat(e.target.value) || 0.1),
                })
              }
              className="w-full border border-slate-300 bg-white px-1.5 py-1 text-[11px] tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Subtitle Text */}
        {isSubtitle && (
          <div className="space-y-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
            <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {t('videoDirector.propSubtitleText')}
            </label>
            <textarea
              rows={3}
              data-testid="vd-inspector-subtitle-text"
              value={clip.subtitleText ?? ''}
              onChange={(e) =>
                onUpdateClip(clip.id, {
                  subtitleText: e.target.value,
                  name: e.target.value.split('\n')[0].slice(0, 28) || clip.name,
                })
              }
              className="w-full border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <span className="block text-[10px] text-slate-500">{t('videoDirector.propFontSize')}</span>
                <input
                  type="number"
                  min={14}
                  max={72}
                  value={clip.subtitleFontSize ?? 34}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      subtitleFontSize: Math.max(14, Math.min(72, Number(e.target.value) || 34)),
                    })
                  }
                  className="w-full border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <span className="block text-[10px] text-slate-500">{t('videoDirector.propColorHex')}</span>
                <input
                  type="color"
                  value={clip.subtitleColor ?? '#ffffff'}
                  onChange={(e) => onUpdateClip(clip.id, { subtitleColor: e.target.value })}
                  className="h-6 w-full cursor-pointer border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
          </div>
        )}

        {/* Annotation Spec */}
        {isAnnotation && clip.annotationSpec && (
          <div className="space-y-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
            {(clip.annotationSpec.kind === 'text_box' || clip.annotationSpec.kind === 'arrow') && (
              <div>
                <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  {t('videoDirector.propAnnotationText')}
                </label>
                <input
                  type="text"
                  value={clip.annotationSpec.text ?? ''}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      annotationSpec: { ...clip.annotationSpec!, text: e.target.value },
                    })
                  }
                  className="w-full border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            )}
            {clip.annotationSpec.kind === 'scale_bar' && (
              <div>
                <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  {t('videoDirector.propScaleBarLabel')}
                </label>
                <input
                  type="text"
                  value={clip.annotationSpec.scaleBarLengthLabel ?? '20 µm'}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      annotationSpec: {
                        ...clip.annotationSpec!,
                        scaleBarLengthLabel: e.target.value,
                      },
                    })
                  }
                  className="w-full border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            )}
            <div>
              <span className="block text-[10px] text-slate-500">
                {t('videoDirector.propPositionPct')}
              </span>
              <div className="grid grid-cols-2 gap-1.5 font-mono">
                <input
                  type="number"
                  min={0}
                  max={95}
                  value={Math.round(clip.annotationSpec.xPct * 100)}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      annotationSpec: {
                        ...clip.annotationSpec!,
                        xPct: Math.max(0, Math.min(0.95, (Number(e.target.value) || 0) / 100)),
                      },
                    })
                  }
                  className="w-full border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="number"
                  min={0}
                  max={95}
                  value={Math.round(clip.annotationSpec.yPct * 100)}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      annotationSpec: {
                        ...clip.annotationSpec!,
                        yPct: Math.max(0, Math.min(0.95, (Number(e.target.value) || 0) / 100)),
                      },
                    })
                  }
                  className="w-full border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <span className="block text-[10px] text-slate-500">{t('videoDirector.propFontSize')}</span>
                <input
                  type="number"
                  min={12}
                  max={72}
                  value={clip.annotationSpec.fontSize}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      annotationSpec: {
                        ...clip.annotationSpec!,
                        fontSize: Math.max(12, Math.min(72, Number(e.target.value) || 24)),
                      },
                    })
                  }
                  className="w-full border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <span className="block text-[10px] text-slate-500">{t('videoDirector.propColorHex')}</span>
                <input
                  type="color"
                  value={clip.annotationSpec.color}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      annotationSpec: { ...clip.annotationSpec!, color: e.target.value },
                    })
                  }
                  className="h-6 w-full cursor-pointer border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
          </div>
        )}

        {/* Speed & Opacity */}
        <div className="space-y-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
          {isVisual && (
            <div>
              <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                <span>{t('videoDirector.propSpeed')}</span>
                <span className="font-mono font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                  {clip.speed.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={4}
                step={0.25}
                data-testid="vd-inspector-speed"
                value={clip.speed}
                onChange={(e) => onUpdateClip(clip.id, { speed: parseFloat(e.target.value) })}
                className="w-full accent-blue-600"
              />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
              <span>{t('videoDirector.propOpacity')}</span>
              <span className="font-mono font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                {Math.round(clip.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={clip.opacity}
              onChange={(e) => onUpdateClip(clip.id, { opacity: parseFloat(e.target.value) })}
              className="w-full accent-blue-600"
            />
          </div>

          {isAudio && (
            <div>
              <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                <span>{t('videoDirector.propVolume')}</span>
                <span className="font-mono font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                  {Math.round(clip.volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={clip.volume}
                onChange={(e) => onUpdateClip(clip.id, { volume: parseFloat(e.target.value) })}
                className="w-full accent-blue-600"
              />
            </div>
          )}
        </div>

        {/* Visual-only: Transition, Transform, Ken Burns & Color */}
        {isVisual && (
          <>
            <div className="space-y-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="mb-0.5 block text-[10px] text-slate-500 dark:text-slate-400">
                    {t('videoDirector.propTransition')}
                  </label>
                  <select
                    data-testid="vd-inspector-transition"
                    value={clip.transitionIn}
                    onChange={(e) =>
                      onUpdateClip(clip.id, {
                        transitionIn: e.target.value as VideoTransitionType,
                      })
                    }
                    className="w-full border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  >
                    {TRANSITION_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {t(opt.key as Parameters<typeof t>[0])}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] text-slate-500 dark:text-slate-400">
                    {t('videoDirector.propTransitionDur')}
                  </label>
                  <input
                    type="number"
                    min={0.1}
                    max={3}
                    step={0.1}
                    value={clip.transitionDurationSec}
                    onChange={(e) =>
                      onUpdateClip(clip.id, {
                        transitionDurationSec: Math.max(
                          0.1,
                          Math.min(3, parseFloat(e.target.value) || 0.5)
                        ),
                      })
                    }
                    className="w-full border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
            </div>

            {/* Transform */}
            <div className="space-y-1 border-t border-slate-200 pt-2 dark:border-slate-800">
              <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                {t('videoDirector.propTransform')}
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                <label className="flex items-center justify-between border border-slate-200 bg-white px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-950">
                  <span className="text-slate-400">X</span>
                  <input
                    type="number"
                    step={0.05}
                    min={-0.5}
                    max={0.5}
                    value={Number(clip.transform.x.toFixed(2))}
                    onChange={(e) =>
                      onUpdateClip(clip.id, {
                        transform: { ...clip.transform, x: parseFloat(e.target.value) || 0 },
                      })
                    }
                    className="w-12 bg-transparent text-right focus:outline-none"
                  />
                </label>
                <label className="flex items-center justify-between border border-slate-200 bg-white px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-950">
                  <span className="text-slate-400">Y</span>
                  <input
                    type="number"
                    step={0.05}
                    min={-0.5}
                    max={0.5}
                    value={Number(clip.transform.y.toFixed(2))}
                    onChange={(e) =>
                      onUpdateClip(clip.id, {
                        transform: { ...clip.transform, y: parseFloat(e.target.value) || 0 },
                      })
                    }
                    className="w-12 bg-transparent text-right focus:outline-none"
                  />
                </label>
                <label className="flex items-center justify-between border border-slate-200 bg-white px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-950">
                  <span className="text-slate-400">S</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0.2}
                    max={2.5}
                    value={Number(clip.transform.scale.toFixed(2))}
                    onChange={(e) =>
                      onUpdateClip(clip.id, {
                        transform: {
                          ...clip.transform,
                          scale: Math.max(0.2, parseFloat(e.target.value) || 1),
                        },
                      })
                    }
                    className="w-12 bg-transparent text-right focus:outline-none"
                  />
                </label>
                <label className="flex items-center justify-between border border-slate-200 bg-white px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-950">
                  <span className="text-slate-400">°</span>
                  <input
                    type="number"
                    step={5}
                    min={-180}
                    max={180}
                    value={clip.transform.rotationDeg}
                    onChange={(e) =>
                      onUpdateClip(clip.id, {
                        transform: {
                          ...clip.transform,
                          rotationDeg: parseFloat(e.target.value) || 0,
                        },
                      })
                    }
                    className="w-12 bg-transparent text-right focus:outline-none"
                  />
                </label>
              </div>
            </div>

            {/* Ken Burns */}
            <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
              <label className="flex cursor-pointer items-center justify-between text-[11px] font-medium text-slate-700 dark:text-slate-200">
                <span>{t('videoDirector.propKenBurns')}</span>
                <input
                  type="checkbox"
                  checked={clip.kenBurns.enabled}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      kenBurns: { ...clip.kenBurns, enabled: e.target.checked },
                    })
                  }
                  className="accent-blue-600"
                />
              </label>
            </div>

            {/* Color Adjust */}
            <div className="space-y-1 border-t border-slate-200 pt-2 dark:border-slate-800">
              <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                {t('videoDirector.propColor')}
              </div>
              {(['brightness', 'contrast', 'saturation'] as const).map((field) => (
                <div key={field} className="flex items-center gap-2 text-[10px]">
                  <span className="w-7 font-mono uppercase text-slate-400">{field.slice(0, 3)}</span>
                  <input
                    type="range"
                    min={30}
                    max={180}
                    value={clip.colorAdjust[field]}
                    onChange={(e) =>
                      onUpdateClip(clip.id, {
                        colorAdjust: { ...clip.colorAdjust, [field]: Number(e.target.value) },
                      })
                    }
                    className="flex-1 accent-blue-600"
                  />
                  <span className="w-8 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {clip.colorAdjust[field]}%
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
