// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useState } from 'react';
import type { BloodlineState } from '../engines/corePlatformEngine';
import {
  compileOverleafPreview,
  convertMarkdownToLatex,
  createDefaultOverleafProject,
  OverleafJournalTemplate,
  OverleafProjectFile,
  parseBibEntries,
} from '../engines/authoringStudioEngine';
import { useI18n } from '../i18n/I18nContext';
import type { LabVaultFile } from '../engines/labFileVault';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';

interface ManuscriptsViewProps {
  bloodlineState?: BloodlineState | null;
  incomingNoteDraft?: { title: string; markdown: string; nonce: number } | null;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}

const TEMPLATE_META: Record<
  OverleafJournalTemplate,
  { badge: string; defaultCols: 1 | 2; fontClass: string }
> = {
  acs: { badge: 'ACS (JACS / Energy Lett.)', defaultCols: 2, fontClass: 'font-serif' },
  ieee: { badge: 'IEEE Transactions', defaultCols: 2, fontClass: 'font-serif' },
  nature: { badge: 'Nature Portfolio', defaultCols: 2, fontClass: 'font-sans' },
  thesis: { badge: 'Research Grant / Thesis', defaultCols: 1, fontClass: 'font-serif' },
};

export const ManuscriptsView: React.FC<ManuscriptsViewProps> = ({
  bloodlineState,
  incomingNoteDraft,
  incomingVaultFile = null,
}) => {
  const { t } = useI18n();
  const [files, setFiles] = useState<OverleafProjectFile[]>(() =>
    createDefaultOverleafProject(bloodlineState)
  );
  const [activePath, setActivePath] = useState<string>('main.tex');
  const [template, setTemplate] = useState<OverleafJournalTemplate>('acs');
  const [columns, setColumns] = useState<1 | 2>(2);
  const [syncBloodline, setSyncBloodline] = useState(true);
  const [showLinterLog, setShowLinterLog] = useState(true);
  const [newFileName, setNewFileName] = useState('');
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const lastVaultNonceRef = React.useRef<number>(0);

  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastVaultNonceRef.current) return;
    lastVaultNonceRef.current = incomingVaultFile.nonce;
    const vf = incomingVaultFile.file;
    const text = vf.textContent ?? (vf.bytes ? new TextDecoder('utf-8').decode(vf.bytes) : '');
    if (!text) return;
    const targetPath = vf.name;
    const kind: OverleafProjectFile['kind'] = targetPath.toLowerCase().endsWith('.bib')
      ? 'bib'
      : 'tex';
    setFiles((prev) => {
      const exists = prev.some((f) => f.path === targetPath);
      if (exists) {
        return prev.map((f) => (f.path === targetPath ? { ...f, content: text } : f));
      }
      return [...prev, { path: targetPath, kind, content: text }];
    });
    setActivePath(targetPath);
    setSaveToast(t('fileManager.reopenedNotice', { name: vf.name }));
    window.setTimeout(() => setSaveToast(null), 4000);
  }, [incomingVaultFile, t]);

  // Sync bloodline values into default project when toggled or bloodline updates
  useEffect(() => {
    if (!syncBloodline || !bloodlineState) return;
    setFiles((prev) => {
      const fresh = createDefaultOverleafProject(bloodlineState);
      return prev.map((f) => {
        if (f.path === 'sections/results.tex') {
          const updatedResults = fresh.find((x) => x.path === 'sections/results.tex');
          return updatedResults ?? f;
        }
        return f;
      });
    });
  }, [bloodlineState, syncBloodline]);

  // Accept note escalation from Markdown Notes studio
  useEffect(() => {
    if (!incomingNoteDraft) return;
    const secPath = 'sections/imported_note.tex';
    const texBody = convertMarkdownToLatex(incomingNoteDraft.markdown, incomingNoteDraft.title);
    setFiles((prev) => {
      const exists = prev.some((f) => f.path === secPath);
      const updated = exists
        ? prev.map((f) => (f.path === secPath ? { ...f, content: texBody } : f))
        : [...prev, { path: secPath, kind: 'tex' as const, content: texBody }];
      return updated.map((f) => {
        if (f.path !== 'main.tex') return f;
        if (f.content.includes('\\input{sections/imported_note.tex}')) return f;
        const includeLine = '\\input{sections/imported_note.tex}\n';
        if (f.content.includes('\\bibliography{')) {
          return {
            ...f,
            content: f.content.replace('\\bibliography{', `${includeLine}\\bibliography{`),
          };
        }
        if (f.content.includes('\\end{document}')) {
          return {
            ...f,
            content: f.content.replace('\\end{document}', `${includeLine}\\end{document}`),
          };
        }
        return { ...f, content: `${f.content}\n${includeLine}` };
      });
    });
    setActivePath(secPath);
  }, [incomingNoteDraft?.nonce]);

  const activeFile = files.find((f) => f.path === activePath) ?? files[0];
  const bibFile = files.find((f) => f.kind === 'bib');
  const bibEntries = useMemo(
    () => (bibFile ? parseBibEntries(bibFile.content) : []),
    [bibFile]
  );

  const preview = useMemo(() => compileOverleafPreview(files), [files]);

  const updateActiveContent = (nextContent: string) => {
    setFiles((prev) =>
      prev.map((f) => (f.path === activeFile.path ? { ...f, content: nextContent } : f))
    );
  };

  const insertTexSnippet = (snippet: string) => {
    updateActiveContent(
      `${activeFile.content}${activeFile.content.endsWith('\n') ? '' : '\n'}${snippet}\n`
    );
  };

  const handleAddFile = () => {
    const trimmed = newFileName.trim();
    if (!trimmed) return;
    const normalized = trimmed.includes('.') ? trimmed : `sections/${trimmed}.tex`;
    if (files.some((f) => f.path === normalized)) {
      setActivePath(normalized);
      setNewFileOpen(false);
      setNewFileName('');
      return;
    }
    const kind: OverleafProjectFile['kind'] = normalized.endsWith('.bib')
      ? 'bib'
      : normalized.endsWith('.svg')
        ? 'figure'
        : 'tex';
    const created: OverleafProjectFile = {
      path: normalized,
      kind,
      content:
        kind === 'bib'
          ? '@article{newref2026,\n  author = {Author, A.},\n  title = {New Reference},\n  journal = {Science},\n  year = {2026}\n}\n'
          : `\\section{New Section}\n% Created in LaTeX Studio\n`,
    };
    setFiles((prev) => [...prev, created]);
    setActivePath(normalized);
    setNewFileName('');
    setNewFileOpen(false);
  };

  const handleDownloadTex = () => {
    const main = files.find((f) => f.path === 'main.tex') ?? activeFile;
    const blob = new Blob([main.content], { type: 'application/x-tex;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'labflow_overleaf_main.tex';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const lineCount = activeFile.content.split('\n').length;

  return (
    <div data-testid="overleaf-latex-studio" className="flex flex-col gap-2">
      {/* Top Overleaf Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-teal-800 dark:text-teal-300">
            {t('overleaf.studioTitle')}
          </span>
          <select
            aria-label={t('overleaf.templateAria')}
            data-testid="overleaf-template-select"
            value={template}
            onChange={(e) => {
              const next = e.target.value as OverleafJournalTemplate;
              setTemplate(next);
              setColumns(TEMPLATE_META[next].defaultCols);
            }}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium dark:border-slate-700 dark:bg-slate-900"
          >
            {(Object.keys(TEMPLATE_META) as OverleafJournalTemplate[]).map((key) => (
              <option key={key} value={key}>
                {TEMPLATE_META[key].badge}
              </option>
            ))}
          </select>

          <div className="inline-flex border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setColumns(1)}
              className={`px-2 py-0.5 text-[11px] ${
                columns === 1 ? 'bg-slate-900 text-white dark:bg-cyan-600' : 'text-slate-600'
              }`}
            >
              {t('overleaf.singleCol')}
            </button>
            <button
              type="button"
              onClick={() => setColumns(2)}
              className={`px-2 py-0.5 text-[11px] ${
                columns === 2 ? 'bg-slate-900 text-white dark:bg-cyan-600' : 'text-slate-600'
              }`}
            >
              {t('overleaf.doubleCol')}
            </button>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 border border-slate-200 bg-white px-2 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-900">
            <input
              type="checkbox"
              checked={syncBloodline}
              onChange={(e) => setSyncBloodline(e.target.checked)}
              className="accent-teal-600"
            />
            <span>
              {t('overleaf.bloodlineSync', {
                mass: bloodlineState?.massMg.toFixed(2) ?? '1.50',
              })}
            </span>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowLinterLog((v) => !v)}
            className={`border px-2 py-0.5 font-mono text-[11px] font-semibold ${
              preview.lint.compliant
                ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'border-amber-500 bg-amber-50 text-amber-800'
            }`}
          >
            {preview.lint.compliant ? t('overleaf.lintPass') : t('overleaf.lintWarn')}
          </button>
          <button
            type="button"
            data-testid="latex-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="border border-emerald-600 bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            💾 {t('fileManager.saveBtn')}
          </button>
          <button
            type="button"
            data-testid="overleaf-download-tex-btn"
            onClick={handleDownloadTex}
            className="bg-teal-700 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-teal-800"
          >
            {t('manuscripts.downloadTex')}
          </button>
        </div>
      </div>

      {/* Classic 3-Pane Overleaf Layout */}
      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-12">
        {/* Pane 1: Multi-File Project Tree (2 cols) */}
        <aside
          data-testid="overleaf-file-tree"
          className="flex flex-col gap-1.5 border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950 lg:col-span-2"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-300">
            <span>{t('overleaf.filesHeader')}</span>
            <button
              type="button"
              data-testid="overleaf-new-file-btn"
              onClick={() => setNewFileOpen((v) => !v)}
              className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
            >
              + {t('overleaf.newFileBtn')}
            </button>
          </div>

          {newFileOpen && (
            <div className="flex gap-1">
              <input
                type="text"
                data-testid="overleaf-new-file-input"
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddFile();
                }}
                placeholder="sections/methods.tex"
                className="min-w-0 flex-1 border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="button"
                data-testid="overleaf-confirm-file-btn"
                onClick={handleAddFile}
                className="bg-teal-700 px-1.5 py-0.5 text-[10px] font-semibold text-white"
              >
                OK
              </button>
            </div>
          )}

          <ul className="space-y-1">
            {files.map((f) => (
              <li key={f.path}>
                <button
                  type="button"
                  data-testid={`overleaf-file-${f.path.replace(/[^a-zA-Z0-9_-]/g, '_')}`}
                  onClick={() => setActivePath(f.path)}
                  className={`flex w-full items-center justify-between gap-1 border px-2 py-1 text-left font-mono text-[11px] transition-colors ${
                    f.path === activeFile.path
                      ? 'border-teal-600 bg-teal-50 font-semibold text-teal-900 dark:border-cyan-400 dark:bg-cyan-950/40 dark:text-cyan-200'
                      : 'border-transparent text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-900'
                  }`}
                >
                  <span className="truncate">{f.path}</span>
                  <span className="text-[9px] uppercase text-slate-400">{f.kind}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {/* Pane 2: Line-Numbered LaTeX Editor + Quick Insert Bar (5 cols) */}
        <section className="flex flex-col border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-2 py-1 text-[10px] dark:border-slate-800 dark:bg-slate-950">
            <span className="mr-1 font-mono font-semibold text-slate-500">{activeFile.path}</span>
            <button
              type="button"
              onClick={() => insertTexSnippet('\\section{New Section}\nText here.')}
              className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
            >
              \section
            </button>
            <button
              type="button"
              onClick={() =>
                insertTexSnippet('\\begin{equation}\nE = m c^2\n\\end{equation}')
              }
              className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
            >
              \equation
            </button>
            <button
              type="button"
              onClick={() =>
                insertTexSnippet(
                  '\\begin{figure}[htbp]\n\\centering\n\\includegraphics[width=0.85\\linewidth]{figures/fig1_cv_dunn.svg}\n\\caption{Inserted LabFlow Vector Figure.}\n\\end{figure}'
                )
              }
              className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
            >
              \figure
            </button>
            {bibEntries.length > 0 && (
              <select
                aria-label={t('overleaf.citeAria')}
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    insertTexSnippet(`\\cite{${e.target.value}}`);
                    e.target.value = '';
                  }
                }}
                className="border border-teal-300 bg-teal-50 px-1.5 py-0.5 font-mono text-[10px] text-teal-900 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-200"
              >
                <option value="">+\cite{'{}'}</option>
                {bibEntries.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.key} ({b.year})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex max-h-[540px] flex-1 overflow-auto font-mono text-[11px] leading-5">
            {/* Synchronized Line Numbers */}
            <div
              aria-hidden="true"
              className="select-none border-r border-slate-200 bg-slate-50 px-2 py-2.5 text-right text-slate-400 tabular-nums dark:border-slate-800 dark:bg-slate-950"
            >
              {Array.from({ length: Math.max(24, lineCount) }, (_, idx) => (
                <div key={idx}>{idx + 1}</div>
              ))}
            </div>
            <textarea
              data-testid="overleaf-source-editor"
              value={activeFile.content}
              onChange={(e) => updateActiveContent(e.target.value)}
              spellCheck={false}
              wrap="off"
              className="min-h-[480px] flex-1 resize-none overflow-x-auto whitespace-pre bg-white p-2.5 font-mono text-[11px] leading-5 text-slate-900 focus:outline-none dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </section>

        {/* Pane 3: Live Typeset Journal Preview + Linux XeLaTeX Linter Log (5 cols) */}
        <section
          data-testid="overleaf-preview-pane"
          className="flex flex-col gap-2 border border-slate-200 bg-slate-200/60 p-3 dark:border-slate-800 dark:bg-slate-950 lg:col-span-5"
        >
          <div
            className={`max-h-[450px] flex-1 overflow-y-auto border border-slate-300 bg-white p-6 text-slate-900 shadow-sm ${TEMPLATE_META[template].fontClass}`}
          >
            <div className="border-b border-slate-200 pb-3 text-center">
              <div className="font-sans text-[10px] uppercase tracking-widest text-slate-400">
                {TEMPLATE_META[template].badge}
              </div>
              <h1 className="mt-1 text-base font-bold leading-snug text-slate-950">
                {preview.title}
              </h1>
              <div className="mt-1 text-xs text-slate-600">{preview.author}</div>
            </div>

            {preview.abstractText && (
              <div className="mt-3 border-l-2 border-slate-300 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-700">
                <strong className="uppercase">Abstract — </strong>
                {preview.abstractText}
              </div>
            )}

            <div
              className={`mt-4 gap-4 ${
                columns === 2 ? 'grid grid-cols-1 sm:grid-cols-2' : 'space-y-3'
              }`}
            >
              {preview.sections.map((sec, sIdx) => (
                <div key={sIdx} className="space-y-1.5 text-[11px] leading-relaxed">
                  <h2
                    className={
                      sec.level === 1
                        ? 'text-xs font-bold uppercase tracking-wide text-slate-950'
                        : 'text-[11px] font-semibold text-slate-800'
                    }
                  >
                    {sec.number}. {sec.heading}
                  </h2>

                  {sec.paragraphs.map((p, pIdx) => (
                    <p key={pIdx} className="text-justify text-slate-800">
                      {p}
                    </p>
                  ))}

                  {sec.equations.map((eq, eIdx) => (
                    <div
                      key={eIdx}
                      className="my-1.5 flex items-center justify-between bg-slate-50 px-2.5 py-1.5 italic"
                    >
                      <span className="mx-auto">{eq}</span>
                      <span className="font-mono text-[10px] not-italic text-slate-500">
                        ({sIdx + 1}.{eIdx + 1})
                      </span>
                    </div>
                  ))}

                  {sec.figures.map((fig, fIdx) => {
                    const figAsset = files.find((f) => f.path === fig.path);
                    return (
                      <figure key={fIdx} className="my-2 border border-slate-200 p-2">
                        {figAsset && figAsset.kind === 'figure' ? (
                          <div
                            className="[&>svg]:mx-auto [&>svg]:max-h-28 [&>svg]:w-full"
                            dangerouslySetInnerHTML={{ __html: figAsset.content }}
                          />
                        ) : (
                          <div className="bg-slate-100 py-4 text-center font-mono text-[10px] text-slate-500">
                            {fig.path}
                          </div>
                        )}
                        <figcaption className="mt-1 text-[10px] text-slate-600">
                          <strong>Fig. {fIdx + 1}.</strong> {fig.caption}
                        </figcaption>
                      </figure>
                    );
                  })}

                  {sec.tables.map((tbl, tIdx) => (
                    <div key={tIdx} className="my-2">
                      <div className="mb-1 text-[10px] font-semibold text-slate-700">
                        Table {tIdx + 1}. {tbl.caption}
                      </div>
                      <table className="w-full border-y-2 border-slate-900 font-mono text-[9.5px] tabular-nums">
                        <thead className="border-b border-slate-500">
                          <tr>
                            {tbl.headers.map((h, hi) => (
                              <th key={hi} className="px-1 py-0.5 text-left font-semibold">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {tbl.rows.map((r, ri) => (
                            <tr key={ri}>
                              {r.map((cell, ci) => (
                                <td key={ci} className="px-1 py-0.5">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            {preview.citedEntries.length > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-2">
                <div className="text-[11px] font-bold uppercase text-slate-900">References</div>
                <ol className="mt-1 space-y-0.5 pl-4 text-[10px] text-slate-700 list-decimal">
                  {preview.citedEntries.map((ref) => (
                    <li key={ref.key}>
                      {ref.authors}, <em>{ref.title}</em>, {ref.venue} ({ref.year}).
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>

          {/* Linux XeLaTeX Preamble Linter Console */}
          {showLinterLog && (
            <div
              data-testid="overleaf-linter-log"
              className="border border-slate-300 bg-slate-900 p-2.5 font-mono text-[10px] text-slate-200"
            >
              <div className="flex items-center justify-between text-emerald-400">
                <span>Linux XeLaTeX Preamble Linter</span>
                <span>
                  {preview.lint.compliant ? '0 Errors · Compliant' : `${preview.lint.warnings.length} Warnings`}
                </span>
              </div>
              <ul className="mt-1 space-y-0.5 text-slate-300">
                {preview.lint.checksPassed.map((c, idx) => (
                  <li key={idx}>✓ {c}</li>
                ))}
                {preview.lint.warnings.map((w, idx) => (
                  <li key={idx} className="text-amber-300">
                    ! {w}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={activeFile?.path.split('/').pop() || 'manuscript.tex'}
        extension={activeFile?.kind === 'bib' ? '.bib' : '.tex'}
        defaultFolderPath="/文書與發表"
        studioToolId="manuscripts"
        mimeType="application/x-tex"
        defaultTags={['LaTeX', template.toUpperCase()]}
        getPayload={() => ({ content: activeFile?.content ?? '' })}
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

export default ManuscriptsView;
