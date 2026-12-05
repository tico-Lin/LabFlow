// SPDX-License-Identifier: GPL-3.0-or-later
import React from 'react';
import { useI18n } from '../../i18n/I18nContext';
import type { TranslationKey } from '../../i18n/i18nEngine';

export type StudioTool =
  | 'select'
  | 'eraser'
  | 'single'
  | 'double'
  | 'triple'
  | 'wedge'
  | 'hash'
  | 'wavy'
  | 'dative'
  | 'delocalized'
  | 'benzene'
  | 'cyclohexane'
  | 'cyclopentane'
  | 'cyclobutane'
  | 'cyclopropane'
  | 'cyclopentadiene'
  | 'chair'
  | 'naphthalene'
  | 'text'
  | 'charge-plus'
  | 'charge-minus'
  | 'radical'
  | 'arrow-reaction'
  | 'arrow-equilibrium'
  | 'arrow-retro'
  | 'bracket'
  | 'element';

export type PaletteToolId = Exclude<StudioTool, 'element'>;

interface ToolItemSpec {
  id: PaletteToolId;
  labelKey: TranslationKey;
  shortcut?: string;
}

interface ToolGroupSpec {
  id: string;
  items: ToolItemSpec[];
}

export const CHEM_TOOL_GROUPS: ReadonlyArray<ToolGroupSpec> = [
  {
    id: 'selection-erase',
    items: [
      { id: 'select', labelKey: 'subtools.chem.tools.select', shortcut: 'V' },
      { id: 'eraser', labelKey: 'subtools.chem.tools.eraser', shortcut: 'E' },
    ],
  },
  {
    id: 'bonds-delocalized',
    items: [
      { id: 'single', labelKey: 'subtools.chem.tools.single', shortcut: '1' },
      { id: 'double', labelKey: 'subtools.chem.tools.double', shortcut: '2' },
      { id: 'triple', labelKey: 'subtools.chem.tools.triple', shortcut: '3' },
      { id: 'wedge', labelKey: 'subtools.chem.tools.wedge', shortcut: 'W' },
      { id: 'hash', labelKey: 'subtools.chem.tools.hash' },
      { id: 'wavy', labelKey: 'subtools.chem.tools.wavy' },
      { id: 'dative', labelKey: 'subtools.chem.tools.dative', shortcut: 'D' },
      { id: 'delocalized', labelKey: 'subtools.chem.tools.delocalized' },
    ],
  },
  {
    id: 'rings',
    items: [
      { id: 'benzene', labelKey: 'subtools.chem.tools.benzene', shortcut: 'B' },
      { id: 'cyclohexane', labelKey: 'subtools.chem.tools.cyclohexane', shortcut: '6' },
      { id: 'cyclopentane', labelKey: 'subtools.chem.tools.cyclopentane', shortcut: '5' },
      { id: 'cyclobutane', labelKey: 'subtools.chem.tools.cyclobutane', shortcut: '4' },
      { id: 'cyclopropane', labelKey: 'subtools.chem.tools.cyclopropane' },
      { id: 'chair', labelKey: 'subtools.chem.tools.chair' },
      { id: 'naphthalene', labelKey: 'subtools.chem.tools.naphthalene' },
      { id: 'cyclopentadiene', labelKey: 'subtools.chem.tools.cyclopentadiene' },
    ],
  },
  {
    id: 'charges-arrows',
    items: [
      { id: 'text', labelKey: 'subtools.chem.tools.text', shortcut: 'A' },
      { id: 'charge-plus', labelKey: 'subtools.chem.tools.chargePlus' },
      { id: 'charge-minus', labelKey: 'subtools.chem.tools.chargeMinus' },
      { id: 'radical', labelKey: 'subtools.chem.tools.radical' },
      { id: 'bracket', labelKey: 'subtools.chem.tools.bracket' },
      { id: 'arrow-reaction', labelKey: 'subtools.chem.tools.arrowReaction' },
      { id: 'arrow-equilibrium', labelKey: 'subtools.chem.tools.arrowEquilibrium' },
      { id: 'arrow-retro', labelKey: 'subtools.chem.tools.arrowRetro' },
    ],
  },
];

export const ToolGlyph: React.FC<{ tool: PaletteToolId }> = ({ tool }) => {
  switch (tool) {
    case 'select':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="3" y="3" width="10" height="10" strokeDasharray="2.5 2" />
          <path d="M11 11l6 2.5-2.5 1-1 2.5L11 11z" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'eraser':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M12.5 4.5l3 3-7 7H5.5l-2-2 9-8z" />
          <path d="M8.5 14.5h7" />
        </svg>
      );
    case 'single':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8">
          <line x1="4" y1="15" x2="16" y2="5" strokeLinecap="round" />
        </svg>
      );
    case 'double':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
          <line x1="3.5" y1="13.5" x2="14.5" y2="4.5" strokeLinecap="round" />
          <line x1="5.5" y1="16" x2="16.5" y2="7" strokeLinecap="round" />
        </svg>
      );
    case 'triple':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.4">
          <line x1="3" y1="12.5" x2="13.5" y2="3.5" />
          <line x1="4.8" y1="14.6" x2="15.3" y2="5.6" />
          <line x1="6.6" y1="16.7" x2="17.1" y2="7.7" />
        </svg>
      );
    case 'wedge':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor">
          <polygon points="4,15 14.5,3.5 17,6.8" />
        </svg>
      );
    case 'hash':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.4">
          <line x1="4.5" y1="14.5" x2="5.5" y2="15.5" />
          <line x1="7" y1="11.5" x2="9" y2="13.5" />
          <line x1="9.5" y1="8.5" x2="12.5" y2="11.5" />
          <line x1="12" y1="5.5" x2="16" y2="9.5" />
          <line x1="14" y1="3.5" x2="17.5" y2="7" />
        </svg>
      );
    case 'wavy':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M3 13c1.5-2.5 3-2.5 4.5 0s3 2.5 4.5 0 3-2.5 4.5 0" strokeLinecap="round" />
        </svg>
      );
    case 'dative':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
          <line x1="3" y1="14" x2="15" y2="6" strokeDasharray="3 2" />
          <path d="M12.5 5.2L16.5 5.2L14.5 8.6" />
        </svg>
      );
    case 'delocalized':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M3.5 14.5 A 7.5 7.5 0 0 1 16.5 14.5" strokeDasharray="2.8 2" strokeLinecap="round" />
          <path d="M4.5 11.5 L 10 5.5 L 15.5 11.5" strokeWidth="1.3" strokeOpacity="0.65" />
        </svg>
      );
    case 'benzene':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.4">
          <polygon points="10,2.5 16.5,6.2 16.5,13.8 10,17.5 3.5,13.8 3.5,6.2" />
          <circle cx="10" cy="10" r="3.8" />
        </svg>
      );
    case 'cyclohexane':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
          <polygon points="10,2.5 16.5,6.2 16.5,13.8 10,17.5 3.5,13.8 3.5,6.2" />
        </svg>
      );
    case 'cyclopentane':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
          <polygon points="10,2.8 17,8 14.3,16.5 5.7,16.5 3,8" />
        </svg>
      );
    case 'cyclopentadiene':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.4">
          <polygon points="10,2.8 17,8 14.3,16.5 5.7,16.5 3,8" />
          <line x1="6.8" y1="14.2" x2="5" y2="8.8" />
          <line x1="13.2" y1="14.2" x2="15" y2="8.8" />
        </svg>
      );
    case 'cyclobutane':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="4" y="4" width="12" height="12" />
        </svg>
      );
    case 'cyclopropane':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
          <polygon points="10,3.5 16.8,15.5 3.2,15.5" />
        </svg>
      );
    case 'chair':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
          <polygon points="2.5,12 7.5,7.5 14,9.5 17.5,6.5 12.5,13.5 6,11.5" />
        </svg>
      );
    case 'naphthalene':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.3">
          <polygon points="6,4 10,6.3 10,13.7 6,16 2,13.7 2,6.3" />
          <polygon points="14,4 18,6.3 18,13.7 14,16 10,13.7 10,6.3" />
        </svg>
      );
    case 'text':
      return <span className="font-serif text-xs font-bold leading-none">A</span>;
    case 'charge-plus':
      return <span className="font-mono text-xs font-bold leading-none">+</span>;
    case 'charge-minus':
      return <span className="font-mono text-sm font-bold leading-none">−</span>;
    case 'radical':
      return <span className="font-mono text-xs font-bold leading-none">:•</span>;
    case 'arrow-reaction':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
          <line x1="2.5" y1="10" x2="16.5" y2="10" />
          <path d="M13 6.5L17 10l-4 3.5" />
        </svg>
      );
    case 'arrow-equilibrium':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.4">
          <path d="M3 8.2h13.5l-2.5-2.5" />
          <path d="M17 11.8H3.5L6 14.3" />
        </svg>
      );
    case 'arrow-retro':
      return (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.4">
          <line x1="3" y1="8.2" x2="14.5" y2="8.2" />
          <line x1="3" y1="11.8" x2="14.5" y2="11.8" />
          <path d="M12.5 5.8L17 10l-4.5 4.2" />
        </svg>
      );
    case 'bracket':
      return <span className="font-mono text-[10px] font-bold leading-none">[ ]n</span>;
  }
};

export interface ChemToolPaletteProps {
  activeTool: StudioTool;
  onSelectTool: (tool: PaletteToolId) => void;
}

export const ChemToolPalette: React.FC<ChemToolPaletteProps> = React.memo(
  ({ activeTool, onSelectTool }) => {
    const { t } = useI18n();

    return (
      <aside
        aria-label="Molecular Sketcher Tool Palette"
        data-testid="chemdraw-left-toolbox"
        className="flex w-[66px] shrink-0 flex-col justify-between border-r border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-1">
          {CHEM_TOOL_GROUPS.map((group, gi) => (
            <div
              key={group.id}
              role="group"
              data-testid={`chem-tool-group-${group.id}`}
              className={`grid grid-cols-2 gap-0.5 ${
                gi > 0 ? 'border-t border-slate-200 pt-1 dark:border-slate-800' : ''
              }`}
            >
              {group.items.map((tool) => {
                const isActive = activeTool === tool.id;
                const label = t(tool.labelKey);
                const tooltip = tool.shortcut ? `${label} [${tool.shortcut}]` : label;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    data-testid={`chem-tool-${tool.id}`}
                    data-shortcut={tool.shortcut ?? undefined}
                    title={tooltip}
                    aria-label={label}
                    aria-pressed={isActive}
                    onClick={() => onSelectTool(tool.id)}
                    className={`relative flex h-6 w-7 items-center justify-center border transition-colors ${
                      isActive
                        ? 'border-blue-600 bg-blue-600 text-white dark:border-cyan-500 dark:bg-cyan-600'
                        : 'border-transparent bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <ToolGlyph tool={tool.id} />
                    {tool.shortcut && (
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute bottom-0 right-0.5 font-mono text-[7px] leading-none font-semibold ${
                          isActive
                            ? 'text-blue-100 dark:text-cyan-100'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {tool.shortcut}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </aside>
    );
  }
);

ChemToolPalette.displayName = 'ChemToolPalette';
