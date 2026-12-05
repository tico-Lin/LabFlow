// SPDX-License-Identifier: GPL-3.0-or-later
import type { BloodlineState } from './corePlatformEngine';

// ============================================================================
// 1. Markdown + Inline/Display $LaTeX$ + [[WikiLink]] Pure Structured Parser
// ============================================================================

export type MarkdownInlineToken =
  | { kind: 'text'; value: string }
  | { kind: 'bold'; value: string }
  | { kind: 'italic'; value: string }
  | { kind: 'strike'; value: string }
  | { kind: 'code'; value: string }
  | { kind: 'math'; value: string }
  | { kind: 'wikilink'; target: string };

export type MarkdownBlockNode =
  | { kind: 'heading'; level: 1 | 2 | 3; tokens: MarkdownInlineToken[] }
  | { kind: 'paragraph'; tokens: MarkdownInlineToken[] }
  | { kind: 'math_block'; value: string }
  | { kind: 'code_block'; lang: string; value: string }
  | { kind: 'list'; ordered: boolean; items: MarkdownInlineToken[][] }
  | { kind: 'checklist'; items: { checked: boolean; lineIndex: number; tokens: MarkdownInlineToken[] }[] }
  | { kind: 'quote'; tokens: MarkdownInlineToken[] }
  | { kind: 'hr' }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'callout'; label: string; tokens: MarkdownInlineToken[] }
  | { kind: 'lab_asset'; title: string; assetId: string };

export function tokenizeMarkdownInline(line: string): MarkdownInlineToken[] {
  const tokens: MarkdownInlineToken[] = [];
  const rx = /(\[\[([^\]]+)\]\]|\$([^$\n]+)\$|`([^`\n]+)`|~~([^~\n]+)~~|\*\*([^*]+)\*\*|\*([^*\n]+)\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(line)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ kind: 'text', value: line.slice(lastIdx, match.index) });
    }
    if (match[2] !== undefined) {
      tokens.push({ kind: 'wikilink', target: match[2].trim() });
    } else if (match[3] !== undefined) {
      tokens.push({ kind: 'math', value: match[3].trim() });
    } else if (match[4] !== undefined) {
      tokens.push({ kind: 'code', value: match[4] });
    } else if (match[5] !== undefined) {
      tokens.push({ kind: 'strike', value: match[5] });
    } else if (match[6] !== undefined) {
      tokens.push({ kind: 'bold', value: match[6] });
    } else if (match[7] !== undefined) {
      tokens.push({ kind: 'italic', value: match[7] });
    }
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < line.length) {
    tokens.push({ kind: 'text', value: line.slice(lastIdx) });
  }
  return tokens;
}

export function parseMarkdownDocument(source: string): {
  blocks: MarkdownBlockNode[];
  wikiLinks: string[];
  mathCount: number;
} {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlockNode[] = [];
  const wikiSet = new Set<string>();
  let mathCount = 0;

  const collectMeta = (tokens: MarkdownInlineToken[]) => {
    for (const tk of tokens) {
      if (tk.kind === 'wikilink') wikiSet.add(tk.target);
      if (tk.kind === 'math') mathCount += 1;
    }
  };

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Horizontal rule ---
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push({ kind: 'hr' });
      i += 1;
      continue;
    }

    // Fenced code block ```
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push({ kind: 'code_block', lang, value: buf.join('\n') });
      continue;
    }

    // Display math block $$ ... $$
    if (trimmed.startsWith('$$')) {
      if (trimmed.endsWith('$$') && trimmed.length > 4) {
        blocks.push({ kind: 'math_block', value: trimmed.slice(2, -2).trim() });
        mathCount += 1;
        i += 1;
        continue;
      }
      const buf: string[] = [trimmed.slice(2)];
      i += 1;
      while (i < lines.length && !lines[i].trim().endsWith('$$')) {
        buf.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {
        buf.push(lines[i].trim().slice(0, -2));
        i += 1;
      }
      blocks.push({ kind: 'math_block', value: buf.join('\n').trim() });
      mathCount += 1;
      continue;
    }

    // Headings #, ##, ###
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      const tokens = tokenizeMarkdownInline(hMatch[2]);
      collectMeta(tokens);
      blocks.push({ kind: 'heading', level: hMatch[1].length as 1 | 2 | 3, tokens });
      i += 1;
      continue;
    }

    // Embedded Live Lab Asset ![Title](lab-asset://id)
    const labAssetMatch = /^!\[([^\]]*)\]\(lab-asset:\/\/([a-zA-Z0-9_-]+)\)$/.exec(trimmed);
    if (labAssetMatch) {
      blocks.push({
        kind: 'lab_asset',
        title: labAssetMatch[1].trim() || labAssetMatch[2],
        assetId: labAssetMatch[2],
      });
      i += 1;
      continue;
    }

    // Callout [!CONCLUSION]
    const calloutMatch = /^\[!([A-Z]+)\]\s*(.*)$/.exec(trimmed);
    if (calloutMatch) {
      const tokens = tokenizeMarkdownInline(calloutMatch[2]);
      collectMeta(tokens);
      blocks.push({ kind: 'callout', label: calloutMatch[1], tokens });
      i += 1;
      continue;
    }

    // Blockquote > ...
    if (/^>\s+/.test(trimmed)) {
      const tokens = tokenizeMarkdownInline(trimmed.replace(/^>\s+/, ''));
      collectMeta(tokens);
      blocks.push({ kind: 'quote', tokens });
      i += 1;
      continue;
    }

    // Markdown Table
    if (trimmed.includes('|') && i + 1 < lines.length && /^\|?[\s:-]+\|/.test(lines[i + 1].trim())) {
      const splitRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = splitRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim().length > 0) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    // Task checklist - [ ] / - [x]
    if (/^[-*]\s+\[([ xX])\]\s+/.test(trimmed)) {
      const items: { checked: boolean; lineIndex: number; tokens: MarkdownInlineToken[] }[] = [];
      while (i < lines.length && /^[-*]\s+\[([ xX])\]\s+/.test(lines[i].trim())) {
        const m = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i].trim())!;
        const tokens = tokenizeMarkdownInline(m[2]);
        collectMeta(tokens);
        items.push({ checked: m[1].toLowerCase() === 'x', lineIndex: i, tokens });
        i += 1;
      }
      blocks.push({ kind: 'checklist', items });
      continue;
    }

    // Unordered / ordered list
    if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const ordered = /^\d+\.\s+/.test(trimmed);
      const items: MarkdownInlineToken[][] = [];
      while (
        i < lines.length &&
        (ordered ? /^\d+\.\s+/.test(lines[i].trim()) : /^[-*]\s+/.test(lines[i].trim())) &&
        !/^[-*]\s+\[([ xX])\]\s+/.test(lines[i].trim())
      ) {
        const text = lines[i].trim().replace(ordered ? /^\d+\.\s+/ : /^[-*]\s+/, '');
        const tokens = tokenizeMarkdownInline(text);
        collectMeta(tokens);
        items.push(tokens);
        i += 1;
      }
      blocks.push({ kind: 'list', ordered, items });
      continue;
    }

    // Paragraph
    const tokens = tokenizeMarkdownInline(trimmed);
    collectMeta(tokens);
    blocks.push({ kind: 'paragraph', tokens });
    i += 1;
  }

  return { blocks, wikiLinks: Array.from(wikiSet), mathCount };
}

// ============================================================================
// 2. Word Docs Studio Pure Engine (.doc Word-Compatible HTML + Metrics)
// ============================================================================

export interface WordCommentItem {
  id: string;
  author: string;
  quote: string;
  body: string;
  timestamp: string;
  resolved: boolean;
}

export interface WordDocExportInput {
  title: string;
  headerText: string;
  footerText: string;
  bodyHtml: string;
  comments?: WordCommentItem[];
}

export function escapeXmlHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function countWordMetrics(htmlOrPlain: string): {
  words: number;
  characters: number;
  estimatedPages: number;
} {
  const plain = htmlOrPlain
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .trim();
  if (!plain) return { words: 0, characters: 0, estimatedPages: 1 };
  // Count CJK characters individually + Latin/numeric words
  const cjkMatches = plain.match(/[\u4e00-\u9fff\u3040-\u30ff]/g) ?? [];
  const nonCjk = plain.replace(/[\u4e00-\u9fff\u3040-\u30ff]/g, ' ').trim();
  const latinWords = nonCjk ? nonCjk.split(/\s+/).filter(Boolean).length : 0;
  const words = cjkMatches.length + latinWords;
  const characters = plain.replace(/\s+/g, '').length;
  const estimatedPages = Math.max(1, Math.ceil(words / 420));
  return { words, characters, estimatedPages };
}

export function buildWordCompatibleDocHtml(input: WordDocExportInput): string {
  const safeTitle = escapeXmlHtml(input.title || 'LabFlow Document');
  const safeHeader = escapeXmlHtml(input.headerText || '');
  const safeFooter = escapeXmlHtml(input.footerText || '');
  const commentsHtml =
    input.comments && input.comments.length > 0
      ? `<hr/><h3>Review Comments</h3><ul>${input.comments
          .map(
            (c) =>
              `<li><strong>${escapeXmlHtml(c.author)}</strong> (${escapeXmlHtml(c.timestamp)})${
                c.resolved ? ' [Resolved]' : ''
              }: ${escapeXmlHtml(c.body)}</li>`
          )
          .join('')}</ul>`
      : '';

  return `<html xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${safeTitle}</title>
<style>
  @page Section1 { size: 21.0cm 29.7cm; margin: 2.54cm 2.54cm 2.54cm 2.54cm; }
  div.Section1 { page: Section1; font-family: "Times New Roman", "PMingLiU", serif; font-size: 11pt; line-height: 1.5; color: #111827; }
  header.doc-header { font-size: 9pt; color: #64748b; border-bottom: 1px solid #cbd5e1; padding-bottom: 4pt; margin-bottom: 14pt; }
  footer.doc-footer { font-size: 9pt; color: #64748b; border-top: 1px solid #cbd5e1; padding-top: 4pt; margin-top: 20pt; text-align: right; }
  table { border-collapse: collapse; width: 100%; margin: 10pt 0; }
  th, td { border: 1px solid #94a3b8; padding: 5pt 8pt; text-align: left; }
  th { background: #f1f5f9; }
</style>
</head>
<body>
<div class="Section1">
  ${safeHeader ? `<header class="doc-header">${safeHeader}</header>` : ''}
  ${input.bodyHtml}
  ${commentsHtml}
  ${safeFooter ? `<footer class="doc-footer">${safeFooter}</footer>` : ''}
</div>
</body>
</html>`;
}

// ============================================================================
// 3. Overleaf Multi-File LaTeX Studio Pure Engine
// ============================================================================

export type OverleafJournalTemplate = 'acs' | 'ieee' | 'nature' | 'thesis';

export interface OverleafProjectFile {
  path: string;
  kind: 'tex' | 'bib' | 'figure';
  content: string;
}

export interface ParsedBibEntry {
  key: string;
  authors: string;
  title: string;
  venue: string;
  year: string;
}

export interface OverleafPreviewModel {
  title: string;
  author: string;
  abstractText: string;
  sections: {
    number: string;
    level: 1 | 2;
    heading: string;
    paragraphs: string[];
    equations: string[];
    tables: { caption: string; headers: string[]; rows: string[][] }[];
    figures: { caption: string; path: string }[];
  }[];
  citedEntries: ParsedBibEntry[];
  lint: {
    compliant: boolean;
    warnings: string[];
    checksPassed: string[];
  };
}

export function createDefaultOverleafProject(
  bloodline?: BloodlineState | null
): OverleafProjectFile[] {
  const massStr = bloodline ? bloodline.massMg.toFixed(2) : '1.00';

  return [
    {
      path: 'main.tex',
      kind: 'tex',
      content: `% !TEX program = xelatex
\\documentclass[11pt,a4paper]{article}
\\usepackage{../../_common/styles/research-setup}
\\setmainfont{../../_common/fonts/times.ttf}
\\setCJKmainfont[AutoFakeBold=2.5,AutoFakeSlant=0.2]{../../_common/fonts/pmingliu.ttc}
\\usepackage{booktabs,amsmath,graphicx}

\\title{Untitled Research Manuscript}
\\author{Author Name, Department / Institution}

\\begin{document}
\\maketitle

\\begin{abstract}
Summarize the research question, methodology (reference mass ${massStr} mg), and primary findings in this abstract \\cite{smith2024,labflow2026}.
\\end{abstract}

\\section{Introduction}
Introduce the scientific background, prior work, and experimental objectives here \\cite{smith2024}. Reproducible data pipelines ensure direct traceability between raw datasets and manuscript tables \\cite{labflow2026}.

\\input{sections/results.tex}

\\section{Conclusion}
Conclude with the principal findings, limitations, and future research directions \\cite{labflow2026}.

\\bibliographystyle{unsrt}
\\bibliography{refs}
\\end{document}
`,
    },
    {
      path: 'sections/results.tex',
      kind: 'tex',
      content: `\\section{Results and Discussion}
\\subsection{Quantitative Analysis}
Insert analytical equations, statistical comparisons, and experimental observations in this section:
\\begin{equation}
y = m x + b
\\end{equation}

\\begin{figure}[htbp]
\\centering
\\includegraphics[width=0.85\\linewidth]{figures/fig1_placeholder.svg}
\\caption{Placeholder figure showing experimental curve comparison.}
\\label{fig:main_result}
\\end{figure}

\\begin{table}[htbp]
\\centering
\\caption{Summary of Experimental Metrics}
\\begin{tabular}{lccc}
\\toprule
Group & Metric A & Metric B & Uncertainty \\\\
\\midrule
Control & — & — & — \\\\
Group A & — & — & — \\\\
\\bottomrule
\\end{tabular}
\\end{table}
`,
    },
    {
      path: 'refs.bib',
      kind: 'bib',
      content: `@article{smith2024,
  author = {Smith, A. and Doe, J.},
  title = {Foundations of Reproducible Scientific Data Analysis},
  journal = {Journal of Open Science},
  year = {2024}
}

@misc{labflow2026,
  author = {LabFlow Contributors},
  title = {Open-Source Multi-Modal Scientific Workbench},
  journal = {Open Science Instrumentation},
  year = {2026}
}
`,
    },
    {
      path: 'figures/fig1_placeholder.svg',
      kind: 'figure',
      content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 180"><rect width="360" height="180" fill="#f8fafc" stroke="#cbd5e1"/><polyline fill="none" stroke="#1d4ed8" stroke-width="2.5" points="28,148 92,120 156,88 220,60 284,48 332,42"/><text x="180" y="22" text-anchor="middle" font-size="11" font-family="sans-serif" fill="#0f172a">Figure 1: Experimental Data Placeholder</text></svg>`,
    },
  ];
}

export function parseBibEntries(bibContent: string): ParsedBibEntry[] {
  const entries: ParsedBibEntry[] = [];
  const blockRx = /@\w+\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\}/g;
  let m: RegExpExecArray | null;
  while ((m = blockRx.exec(bibContent)) !== null) {
    const key = m[1].trim();
    const body = m[2];
    const extractField = (name: string) => {
      const f = new RegExp(`${name}\\s*=\\s*[{\"']([^}\"]+)[}\"']`, 'i').exec(body);
      return f ? f[1].trim() : '';
    };
    entries.push({
      key,
      authors: extractField('author') || 'Unknown Authors',
      title: extractField('title') || key,
      venue: extractField('journal') || extractField('booktitle') || 'Preprint',
      year: extractField('year') || '2026',
    });
  }
  return entries;
}

export function lintOverleafLatex(fullTex: string): {
  compliant: boolean;
  warnings: string[];
  checksPassed: string[];
} {
  const checks: { label: string; ok: boolean }[] = [
    { label: 'XeLaTeX engine directive (% !TEX program = xelatex)', ok: /xelatex/i.test(fullTex) },
    { label: 'Linux relative font path (times.ttf / pmingliu.ttc)', ok: /times\.ttf|pmingliu\.ttc/i.test(fullTex) },
    { label: 'booktabs three-line table support', ok: /\\usepackage\{[^}]*booktabs|\\toprule/i.test(fullTex) },
    { label: 'Balanced \\begin{document} ... \\end{document}', ok: fullTex.includes('\\begin{document}') && fullTex.includes('\\end{document}') },
  ];
  const warnings = checks.filter((c) => !c.ok).map((c) => `Missing: ${c.label}`);
  const checksPassed = checks.filter((c) => c.ok).map((c) => c.label);
  return { compliant: warnings.length === 0, warnings, checksPassed };
}

export function compileOverleafPreview(files: OverleafProjectFile[]): OverleafPreviewModel {
  const mainFile = files.find((f) => f.path === 'main.tex') ?? files.find((f) => f.kind === 'tex');
  const bibFile = files.find((f) => f.kind === 'bib');
  const bibEntries = bibFile ? parseBibEntries(bibFile.content) : [];
  const bibMap = new Map(bibEntries.map((e) => [e.key, e]));

  // Expand \input{...} directives
  let mergedTex = mainFile?.content ?? '';
  mergedTex = mergedTex.replace(/\\input\{([^}]+)\}/g, (_all, rawPath: string) => {
    const cleanPath = rawPath.trim();
    const matched = files.find(
      (f) => f.path === cleanPath || f.path === `${cleanPath}.tex`
    );
    return matched ? `\n${matched.content}\n` : '';
  });

  const cleanLatexInline = (s: string) =>
    s
      .replace(/\\%/g, '%')
      .replace(/\\_/g, '_')
      .replace(/\\&/g, '&')
      .replace(/\\#/g, '#')
      .replace(/\\,/g, ' ')
      .replace(/\\Omega/g, 'Ω')
      .replace(/\\text\{([^}]+)\}/g, '$1')
      .replace(/\\textbf\{([^}]+)\}/g, '$1')
      .replace(/\\emph\{([^}]+)\}/g, '$1')
      .replace(/\\nu/g, 'ν')
      .replace(/\$/g, '')
      .trim();

  const titleMatch = /\\title\{([^}]+)\}/.exec(mergedTex);
  const authorMatch = /\\author\{([^}]+)\}/.exec(mergedTex);
  const abstractMatch = /\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/.exec(mergedTex);

  // Collect cited keys in order of appearance
  const citedKeys: string[] = [];
  const citeNumMap = new Map<string, number>();
  const replaceCitations = (text: string) =>
    text.replace(/\\cite\{([^}]+)\}/g, (_all, rawKeys: string) => {
      const nums = rawKeys
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
        .map((k) => {
          if (!citeNumMap.has(k)) {
            citedKeys.push(k);
            citeNumMap.set(k, citedKeys.length);
          }
          return citeNumMap.get(k)!;
        });
      return `[${nums.join(', ')}]`;
    });

  const abstractText = abstractMatch
    ? cleanLatexInline(replaceCitations(abstractMatch[1]))
    : '';

  // Parse body sections
  const docBodyMatch = /\\begin\{document\}([\s\S]*?)\\end\{document\}/.exec(mergedTex);
  const body = (docBodyMatch ? docBodyMatch[1] : mergedTex)
    .replace(/\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/g, '')
    .replace(/\\maketitle/g, '')
    .replace(/\\bibliographystyle\{[^}]+\}/g, '')
    .replace(/\\bibliography\{[^}]+\}/g, '');

  const sections: OverleafPreviewModel['sections'] = [];
  const secRegex = /\\(sub)?section\{([^}]+)\}/g;
  const markers: { idx: number; end: number; level: 1 | 2; heading: string }[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = secRegex.exec(body)) !== null) {
    markers.push({
      idx: sm.index,
      end: sm.index + sm[0].length,
      level: sm[1] ? 2 : 1,
      heading: cleanLatexInline(sm[2]),
    });
  }

  let major = 0;
  let minor = 0;
  markers.forEach((mk, i) => {
    if (mk.level === 1) {
      major += 1;
      minor = 0;
    } else {
      minor += 1;
    }
    const number = mk.level === 1 ? `${major}` : `${major}.${minor}`;
    const slice = body.slice(mk.end, i + 1 < markers.length ? markers[i + 1].idx : body.length);

    const equations: string[] = [];
    const tables: { caption: string; headers: string[]; rows: string[][] }[] = [];
    const figures: { caption: string; path: string }[] = [];

    let stripped = slice.replace(
      /\\begin\{equation\}([\s\S]*?)\\end\{equation\}/g,
      (_a, eq: string) => {
        equations.push(cleanLatexInline(eq));
        return '';
      }
    );

    stripped = stripped.replace(
      /\\begin\{figure\}[\s\S]*?\\end\{figure\}/g,
      (figBlock: string) => {
        const capM = /\\caption\{([^}]+)\}/.exec(figBlock);
        const pathM = /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/.exec(figBlock);
        figures.push({
          caption: capM ? cleanLatexInline(capM[1]) : 'Figure',
          path: pathM ? pathM[1].trim() : 'figures/fig1_cv_dunn.svg',
        });
        return '';
      }
    );

    stripped = stripped.replace(
      /\\begin\{table\}[\s\S]*?\\end\{table\}/g,
      (tblBlock: string) => {
        const capM = /\\caption\{([^}]+)\}/.exec(tblBlock);
        const tabM = /\\begin\{tabular\}\{[^}]+\}([\s\S]*?)\\end\{tabular\}/.exec(tblBlock);
        const lines = (tabM ? tabM[1] : '')
          .split('\\\\')
          .map((l) =>
            l
              .replace(/\\toprule|\\midrule|\\bottomrule|\\hline/g, '')
              .trim()
          )
          .filter((l) => l.includes('&'));
        const parsedRows = lines.map((l) =>
          l.split('&').map((cell) => cleanLatexInline(cell))
        );
        tables.push({
          caption: capM ? cleanLatexInline(capM[1]) : 'Table',
          headers: parsedRows[0] ?? [],
          rows: parsedRows.slice(1),
        });
        return '';
      }
    );

    const paragraphs = stripped
      .split(/\n\s*\n/)
      .map((p) => cleanLatexInline(replaceCitations(p.replace(/\\label\{[^}]+\}/g, ''))))
      .filter((p) => p.length > 0);

    sections.push({
      number,
      level: mk.level,
      heading: mk.heading,
      paragraphs,
      equations,
      tables,
      figures,
    });
  });

  const citedEntries: ParsedBibEntry[] = citedKeys.map(
    (k) =>
      bibMap.get(k) ?? {
        key: k,
        authors: 'Unresolved Citation',
        title: k,
        venue: 'refs.bib',
        year: '—',
      }
  );

  return {
    title: titleMatch ? cleanLatexInline(titleMatch[1]) : 'Untitled LaTeX Manuscript',
    author: authorMatch ? cleanLatexInline(authorMatch[1]) : 'LabFlow Author',
    abstractText,
    sections,
    citedEntries,
    lint: lintOverleafLatex(mergedTex),
  };
}

// ============================================================================
// 4. Slides, Poster & Figure 1(a)-(d) Composer Pure 2D Vector Engine
// ============================================================================

export type SlidesLayoutPreset = 'slides_16_9' | 'poster_a0' | 'figure_panel';

export type CanvasElementKind = 'text' | 'rect' | 'circle' | 'arrow' | 'asset' | 'panel_label';

export interface CanvasElement {
  id: string;
  kind: CanvasElementKind;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  fontSize?: number;
  bold?: boolean;
  fill: string;
  stroke: string;
  strokeWidth?: number;
  rotation?: number;
  opacity?: number;
  assetKind?: 'graph_cv' | 'chem_mol' | 'sem_micro' | 'local_image';
  imageDataUrl?: string;
  linkedAssetId?: string;
  linkedAssetVersion?: number;
  zIndex: number;
}

export interface CanvasSlidePage {
  id: string;
  title: string;
  width: number;
  height: number;
  background: string;
  elements: CanvasElement[];
}

export const LAYOUT_PRESET_SPECS: Record<
  SlidesLayoutPreset,
  { width: number; height: number; aspectLabel: string }
> = {
  slides_16_9: { width: 960, height: 540, aspectLabel: '16:9 (960×540)' },
  poster_a0: { width: 840, height: 1080, aspectLabel: 'A0 Poster (841×1189 mm)' },
  figure_panel: { width: 900, height: 640, aspectLabel: 'Journal Multi-Panel (Double Col)' },
};

export function generateAutoPanelLabels(
  count = 4,
  canvasWidth = 900,
  canvasHeight = 640
): CanvasElement[] {
  const letters = ['(a)', '(b)', '(c)', '(d)', '(e)', '(f)'];
  const n = Math.max(1, Math.min(6, count));
  const cols = n <= 2 ? n : 2;
  const rows = Math.ceil(n / cols);
  const padX = 28;
  const padY = 26;
  const cellW = (canvasWidth - padX * 2) / cols;
  const cellH = (canvasHeight - padY * 2) / rows;

  return Array.from({ length: n }, (_, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    return {
      id: `panel-label-${idx}-${Date.now().toString(36)}`,
      kind: 'panel_label' as const,
      x: Math.round(padX + col * cellW + 8),
      y: Math.round(padY + row * cellH + 8),
      width: 38,
      height: 26,
      text: letters[idx],
      fontSize: 15,
      bold: true,
      fill: '#0f172a',
      stroke: 'transparent',
      zIndex: 50 + idx,
    };
  });
}

export function createPresetSlidesDeck(preset: SlidesLayoutPreset): CanvasSlidePage[] {
  const spec = LAYOUT_PRESET_SPECS[preset];
  if (preset === 'slides_16_9') {
    return [
      {
        id: 'slide-1',
        title: '01 · Title Slide',
        width: spec.width,
        height: spec.height,
        background: '#ffffff',
        elements: [
          {
            id: 's1-banner',
            kind: 'rect',
            x: 0,
            y: 0,
            width: 960,
            height: 112,
            fill: '#0f172a',
            stroke: 'transparent',
            zIndex: 1,
          },
          {
            id: 's1-title',
            kind: 'text',
            x: 44,
            y: 26,
            width: 820,
            height: 44,
            text: 'Research Presentation Title',
            fontSize: 26,
            bold: true,
            fill: '#ffffff',
            stroke: 'transparent',
            zIndex: 2,
          },
          {
            id: 's1-sub',
            kind: 'text',
            x: 44,
            y: 72,
            width: 720,
            height: 28,
            text: 'Author / Group · Date & Venue',
            fontSize: 14,
            bold: false,
            fill: '#94a3b8',
            stroke: 'transparent',
            zIndex: 3,
          },
          {
            id: 's1-graph',
            kind: 'asset',
            assetKind: 'graph_cv',
            x: 44,
            y: 144,
            width: 460,
            height: 330,
            text: 'Figure Placeholder · Insert from Graph Studio',
            fill: '#f8fafc',
            stroke: '#cbd5e1',
            strokeWidth: 1.5,
            zIndex: 4,
          },
          {
            id: 's1-bullets',
            kind: 'text',
            x: 536,
            y: 158,
            width: 380,
            height: 180,
            text: 'Key Highlights:\n• Research Objective\n• Experimental Method\n• Primary Observation\n• Next Steps',
            fontSize: 16,
            bold: false,
            fill: '#1e293b',
            stroke: 'transparent',
            zIndex: 5,
          },
          {
            id: 's1-arrow',
            kind: 'arrow',
            x: 494,
            y: 292,
            width: 82,
            height: 24,
            fill: 'transparent',
            stroke: '#0284c7',
            strokeWidth: 3,
            zIndex: 6,
          },
        ],
      },
      {
        id: 'slide-2',
        title: '02 · Figures & Analysis',
        width: spec.width,
        height: spec.height,
        background: '#ffffff',
        elements: [
          {
            id: 's2-h1',
            kind: 'text',
            x: 40,
            y: 28,
            width: 720,
            height: 40,
            text: 'Structure & Characterization Overview',
            fontSize: 24,
            bold: true,
            fill: '#0f172a',
            stroke: 'transparent',
            zIndex: 1,
          },
          {
            id: 's2-chem',
            kind: 'asset',
            assetKind: 'chem_mol',
            x: 40,
            y: 96,
            width: 410,
            height: 360,
            text: 'Molecular Sketcher · Structure Placeholder',
            fill: '#f8fafc',
            stroke: '#cbd5e1',
            strokeWidth: 1.5,
            zIndex: 2,
          },
          {
            id: 's2-sem',
            kind: 'asset',
            assetKind: 'sem_micro',
            x: 486,
            y: 96,
            width: 430,
            height: 360,
            text: 'Microscopy Studio · Imaging Placeholder',
            fill: '#0f172a',
            stroke: '#334155',
            strokeWidth: 1.5,
            zIndex: 3,
          },
        ],
      },
    ];
  }

  if (preset === 'poster_a0') {
    return [
      {
        id: 'poster-1',
        title: 'A0 Conference Poster',
        width: spec.width,
        height: spec.height,
        background: '#f8fafc',
        elements: [
          {
            id: 'p-header',
            kind: 'rect',
            x: 0,
            y: 0,
            width: 840,
            height: 126,
            fill: '#1e3a8a',
            stroke: 'transparent',
            zIndex: 1,
          },
          {
            id: 'p-title',
            kind: 'text',
            x: 32,
            y: 24,
            width: 776,
            height: 52,
            text: 'Conference Poster Title',
            fontSize: 25,
            bold: true,
            fill: '#ffffff',
            stroke: 'transparent',
            zIndex: 2,
          },
          {
            id: 'p-authors',
            kind: 'text',
            x: 32,
            y: 78,
            width: 760,
            height: 28,
            text: 'Authors & Affiliation · Scientific Conference',
            fontSize: 13,
            bold: false,
            fill: '#bfdbfe',
            stroke: 'transparent',
            zIndex: 3,
          },
          {
            id: 'p-col1',
            kind: 'rect',
            x: 24,
            y: 150,
            width: 252,
            height: 410,
            fill: '#ffffff',
            stroke: '#cbd5e1',
            strokeWidth: 1.5,
            zIndex: 4,
          },
          {
            id: 'p-col1-txt',
            kind: 'text',
            x: 38,
            y: 164,
            width: 224,
            height: 260,
            text: '1. Introduction\n• Research background\n• Motivation & hypothesis\n• Experimental design\n• Key metrics',
            fontSize: 14,
            bold: false,
            fill: '#1e293b',
            stroke: 'transparent',
            zIndex: 5,
          },
          {
            id: 'p-fig1',
            kind: 'asset',
            assetKind: 'graph_cv',
            x: 294,
            y: 150,
            width: 522,
            height: 410,
            text: '2. Primary Quantitative Results',
            fill: '#ffffff',
            stroke: '#cbd5e1',
            strokeWidth: 1.5,
            zIndex: 6,
          },
          {
            id: 'p-sem',
            kind: 'asset',
            assetKind: 'sem_micro',
            x: 24,
            y: 584,
            width: 384,
            height: 360,
            text: '3. Microscopy & Imaging',
            fill: '#0f172a',
            stroke: '#334155',
            strokeWidth: 1.5,
            zIndex: 7,
          },
          {
            id: 'p-chem',
            kind: 'asset',
            assetKind: 'chem_mol',
            x: 426,
            y: 584,
            width: 390,
            height: 360,
            text: '4. Structural Model & Conclusions',
            fill: '#ffffff',
            stroke: '#cbd5e1',
            strokeWidth: 1.5,
            zIndex: 8,
          },
        ],
      },
    ];
  }

  // Multi-panel Figure 1(a)-(d) Composer
  const labels = generateAutoPanelLabels(4, spec.width, spec.height);
  return [
    {
      id: 'fig-panel-1',
      title: 'Figure 1 (a–d)',
      width: spec.width,
      height: spec.height,
      background: '#ffffff',
      elements: [
        {
          id: 'fp-a',
          kind: 'asset',
          assetKind: 'graph_cv',
          x: 28,
          y: 26,
          width: 412,
          height: 282,
          text: 'CV Dunn Separation',
          fill: '#f8fafc',
          stroke: '#cbd5e1',
          strokeWidth: 1.2,
          zIndex: 1,
        },
        {
          id: 'fp-b',
          kind: 'asset',
          assetKind: 'chem_mol',
          x: 460,
          y: 26,
          width: 412,
          height: 282,
          text: 'Molecular Structure',
          fill: '#f8fafc',
          stroke: '#cbd5e1',
          strokeWidth: 1.2,
          zIndex: 2,
        },
        {
          id: 'fp-c',
          kind: 'asset',
          assetKind: 'sem_micro',
          x: 28,
          y: 332,
          width: 412,
          height: 282,
          text: 'SEM 100 nm Micrograph',
          fill: '#0f172a',
          stroke: '#334155',
          strokeWidth: 1.2,
          zIndex: 3,
        },
        {
          id: 'fp-d',
          kind: 'rect',
          x: 460,
          y: 332,
          width: 412,
          height: 282,
          fill: '#f8fafc',
          stroke: '#94a3b8',
          strokeWidth: 1.2,
          zIndex: 4,
        },
        {
          id: 'fp-d-txt',
          kind: 'text',
          x: 500,
          y: 430,
          width: 340,
          height: 90,
          text: 'Summary Table / Mechanism Inset\nRs = 0.5192 Ω · C_int = 242.1 F/g\nRetention = 63.4% (20× Rate)',
          fontSize: 15,
          bold: false,
          fill: '#1e293b',
          stroke: 'transparent',
          zIndex: 5,
        },
        ...labels,
      ],
    },
  ];
}

export function renderCanvasPageToSvg(page: CanvasSlidePage): string {
  const sorted = [...page.elements].sort((a, b) => a.zIndex - b.zIndex);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${page.width}" height="${page.height}" viewBox="0 0 ${page.width} ${page.height}">`,
    `<defs><marker id="lf-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#0284c7"/></marker></defs>`,
    `<rect x="0" y="0" width="${page.width}" height="${page.height}" fill="${page.background}"/>`,
  ];

  for (const el of sorted) {
    const rot = el.rotation ?? 0;
    const op = typeof el.opacity === 'number' ? Math.max(0.05, Math.min(1, el.opacity)) : 1;
    const cxCenter = el.x + el.width / 2;
    const cyCenter = el.y + el.height / 2;
    const needGroup = rot !== 0 || op !== 1;
    if (needGroup) {
      const tf = rot !== 0 ? ` transform="rotate(${rot} ${cxCenter.toFixed(1)} ${cyCenter.toFixed(1)})"` : '';
      const opAttr = op !== 1 ? ` opacity="${op.toFixed(2)}"` : '';
      parts.push(`<g${tf}${opAttr}>`);
    }

    if (el.kind === 'rect') {
      parts.push(
        `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" fill="${el.fill}" stroke="${el.stroke}" stroke-width="${el.strokeWidth ?? 1}"/>`
      );
    } else if (el.kind === 'circle') {
      const cx = el.x + el.width / 2;
      const cy = el.y + el.height / 2;
      parts.push(
        `<ellipse cx="${cx}" cy="${cy}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${el.fill}" stroke="${el.stroke}" stroke-width="${el.strokeWidth ?? 1.5}"/>`
      );
    } else if (el.kind === 'arrow') {
      const yMid = el.y + el.height / 2;
      parts.push(
        `<line x1="${el.x}" y1="${yMid}" x2="${el.x + el.width}" y2="${yMid}" stroke="${el.stroke}" stroke-width="${el.strokeWidth ?? 2.5}" marker-end="url(#lf-arrow)"/>`
      );
    } else if (el.kind === 'panel_label') {
      const fs = el.fontSize ?? 15;
      const cx = el.x + el.width / 2;
      const cy = el.y + el.height / 2 + fs * 0.35;
      parts.push(
        `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="4" fill="#ffffff" fill-opacity="0.94" stroke="#cbd5e1" stroke-width="1"/>`,
        `<text x="${cx}" y="${cy}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="${fs}" font-weight="bold" fill="${el.fill}">${escapeXmlHtml(el.text ?? '')}</text>`
      );
    } else if (el.kind === 'text') {
      const lines = (el.text ?? '').split('\n');
      const fs = el.fontSize ?? 16;
      const weight = el.bold ? 'bold' : 'normal';
      lines.forEach((ln, idx) => {
        parts.push(
          `<text x="${el.x + 4}" y="${el.y + fs + idx * (fs * 1.35)}" font-family="Inter, Arial, sans-serif" font-size="${fs}" font-weight="${weight}" fill="${el.fill}">${escapeXmlHtml(ln)}</text>`
        );
      });
    } else if (el.kind === 'asset') {
      parts.push(
        `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" fill="${el.fill}" stroke="${el.stroke}" stroke-width="${el.strokeWidth ?? 1.2}"/>`
      );
      if (el.imageDataUrl) {
        const pad = 6;
        const captionH = el.text ? 20 : 0;
        parts.push(
          `<image href="${escapeXmlHtml(el.imageDataUrl)}" x="${el.x + pad}" y="${el.y + pad + captionH}" width="${Math.max(10, el.width - pad * 2)}" height="${Math.max(10, el.height - pad * 2 - captionH)}" preserveAspectRatio="xMidYMid meet"/>`
        );
      } else if (el.assetKind === 'graph_cv') {
        const px = el.x + 28;
        const py = el.y + el.height - 28;
        const pw = Math.max(40, el.width - 56);
        const ph = Math.max(40, el.height - 76);
        parts.push(
          `<polyline fill="none" stroke="#1d4ed8" stroke-width="2.5" points="${px},${py - ph * 0.15} ${px + pw * 0.25},${py - ph * 0.42} ${px + pw * 0.55},${py - ph * 0.88} ${px + pw * 0.8},${py - ph * 0.65} ${px + pw},${py - ph * 0.28}"/>`,
          `<polyline fill="none" stroke="#0891b2" stroke-width="2" stroke-dasharray="5,3" points="${px},${py - ph * 0.1} ${px + pw * 0.25},${py - ph * 0.25} ${px + pw * 0.55},${py - ph * 0.48} ${px + pw * 0.8},${py - ph * 0.36} ${px + pw},${py - ph * 0.18}"/>`
        );
      } else if (el.assetKind === 'chem_mol') {
        const cx = el.x + el.width / 2;
        const cy = el.y + el.height / 2 + 12;
        const r = Math.min(el.width, el.height) * 0.24;
        const pts = Array.from({ length: 6 }, (_, i) => {
          const a = (Math.PI / 3) * i - Math.PI / 6;
          return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
        }).join(' ');
        parts.push(
          `<polygon points="${pts}" fill="none" stroke="#334155" stroke-width="2.2"/>`,
          `<circle cx="${cx}" cy="${cy}" r="${(r * 0.52).toFixed(1)}" fill="none" stroke="#0284c7" stroke-width="1.5" stroke-dasharray="4,3"/>`,
          `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-family="monospace" font-size="13" font-weight="bold" fill="#0f172a">Fe-O</text>`
        );
      } else if (el.assetKind === 'sem_micro') {
        const cx = el.x + el.width / 2;
        const cy = el.y + el.height / 2 + 8;
        const particles: [number, number, number][] = [
          [-88, -26, 22],
          [-34, 30, 19],
          [48, -28, 25],
          [88, 24, 17],
          [-56, 46, 16],
          [12, -46, 21],
          [-2, 4, 24],
          [50, 46, 15],
        ];
        for (const [ox, oy, rad] of particles) {
          parts.push(
            `<circle cx="${cx + ox}" cy="${cy + oy}" r="${rad}" fill="#94a3b8" fill-opacity="0.62" stroke="#e2e8f0" stroke-width="1.1"/>`
          );
        }
        parts.push(
          `<line x1="${el.x + el.width - 96}" y1="${el.y + el.height - 20}" x2="${el.x + el.width - 22}" y2="${el.y + el.height - 20}" stroke="#ffffff" stroke-width="3"/>`,
          `<text x="${el.x + el.width - 59}" y="${el.y + el.height - 26}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="10" font-weight="600" fill="#ffffff">100 nm</text>`
        );
      }
      if (el.text) {
        const txtFill = el.assetKind === 'sem_micro' && !el.imageDataUrl ? '#e2e8f0' : '#334155';
        const tx = el.imageDataUrl ? el.x + 10 : el.x + 56;
        parts.push(
          `<text x="${tx}" y="${el.y + 18}" font-family="Inter, Arial, sans-serif" font-size="11" font-weight="600" fill="${txtFill}">${escapeXmlHtml(el.text)}</text>`
        );
      }
    }

    if (needGroup) {
      parts.push('</g>');
    }
  }

  parts.push('</svg>');
  return parts.join('');
}

// ============================================================================
// 5. Cross-Document Converters (Markdown -> Word HTML / Overleaf LaTeX / Slides)
// ============================================================================

function inlineTokensToPlainText(tokens: MarkdownInlineToken[]): string {
  return tokens
    .map((tk) => {
      if (tk.kind === 'wikilink') return tk.target;
      return tk.value;
    })
    .join('');
}

function inlineTokensToHtml(tokens: MarkdownInlineToken[]): string {
  return tokens
    .map((tk) => {
      switch (tk.kind) {
        case 'bold':
          return `<strong>${escapeXmlHtml(tk.value)}</strong>`;
        case 'italic':
          return `<em>${escapeXmlHtml(tk.value)}</em>`;
        case 'strike':
          return `<del>${escapeXmlHtml(tk.value)}</del>`;
        case 'code':
          return `<code style="background:#f1f5f9;padding:1px 4px;font-family:monospace;">${escapeXmlHtml(tk.value)}</code>`;
        case 'math':
          return `<span style="font-family:Georgia,serif;font-style:italic;background:#f8fafc;padding:0 4px;">${escapeXmlHtml(tk.value)}</span>`;
        case 'wikilink':
          return `<span style="color:#4338ca;text-decoration:underline;">${escapeXmlHtml(tk.target)}</span>`;
        default:
          return escapeXmlHtml(tk.value);
      }
    })
    .join('');
}

function escapeLatexText(s: string): string {
  return s
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([%&#_{}])/g, '\\$1');
}

function inlineTokensToLatex(tokens: MarkdownInlineToken[]): string {
  return tokens
    .map((tk) => {
      switch (tk.kind) {
        case 'bold':
          return `\\textbf{${escapeLatexText(tk.value)}}`;
        case 'italic':
          return `\\emph{${escapeLatexText(tk.value)}}`;
        case 'strike':
          return escapeLatexText(tk.value);
        case 'code':
          return `\\texttt{${escapeLatexText(tk.value)}}`;
        case 'math':
          return `$${tk.value}$`;
        case 'wikilink':
          return `\\emph{${escapeLatexText(tk.target)}}`;
        default:
          return escapeLatexText(tk.value);
      }
    })
    .join('');
}

export function convertMarkdownToWordHtml(mdText: string, title?: string): string {
  const parsed = parseMarkdownDocument(mdText);
  const parts: string[] = [];
  const hasH1 = parsed.blocks.some((b) => b.kind === 'heading' && b.level === 1);
  if (title && !hasH1) {
    parts.push(`<h1>${escapeXmlHtml(title)}</h1>`);
  }

  for (const blk of parsed.blocks) {
    switch (blk.kind) {
      case 'heading':
        parts.push(`<h${blk.level}>${inlineTokensToHtml(blk.tokens)}</h${blk.level}>`);
        break;
      case 'paragraph':
        parts.push(`<p>${inlineTokensToHtml(blk.tokens)}</p>`);
        break;
      case 'math_block':
        parts.push(
          `<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">${escapeXmlHtml(blk.value)}</p>`
        );
        break;
      case 'code_block':
        parts.push(
          `<pre style="background:#f8fafc;border:1px solid #cbd5e1;padding:8px;font-family:monospace;font-size:11px;overflow:auto;"><code>${escapeXmlHtml(blk.value)}</code></pre>`
        );
        break;
      case 'callout':
        parts.push(
          `<blockquote style="border-left:4px solid #059669;background:#ecfdf5;padding:8px 12px;margin:10px 0;"><strong>[${escapeXmlHtml(blk.label)}]</strong> ${inlineTokensToHtml(blk.tokens)}</blockquote>`
        );
        break;
      case 'quote':
        parts.push(
          `<blockquote style="border-left:3px solid #94a3b8;padding-left:10px;color:#475569;margin:8px 0;">${inlineTokensToHtml(blk.tokens)}</blockquote>`
        );
        break;
      case 'hr':
        parts.push('<hr/>');
        break;
      case 'checklist':
        parts.push(
          `<ul>${blk.items
            .map((it) => `<li>${it.checked ? '☑' : '☐'} ${inlineTokensToHtml(it.tokens)}</li>`)
            .join('')}</ul>`
        );
        break;
      case 'list': {
        const tag = blk.ordered ? 'ol' : 'ul';
        parts.push(
          `<${tag}>${blk.items.map((it) => `<li>${inlineTokensToHtml(it)}</li>`).join('')}</${tag}>`
        );
        break;
      }
      case 'table':
        parts.push(
          `<table><thead><tr>${blk.headers
            .map((h) => `<th>${escapeXmlHtml(h)}</th>`)
            .join('')}</tr></thead><tbody>${blk.rows
            .map((r) => `<tr>${r.map((c) => `<td>${escapeXmlHtml(c)}</td>`).join('')}</tr>`)
            .join('')}</tbody></table>`
        );
        break;
      case 'lab_asset':
        parts.push(
          `<figure data-lab-asset-id="${escapeXmlHtml(blk.assetId)}" data-lab-asset-version="0" style="border:1px solid #cbd5e1;padding:10px;margin:12px 0;background:#f8fafc;text-align:center;"><figcaption style="font-size:11px;color:#475569;">${escapeXmlHtml(blk.title)} (Linked Asset: ${escapeXmlHtml(blk.assetId)})</figcaption></figure>`
        );
        break;
    }
  }

  return parts.join('\n') || `<p>${escapeXmlHtml(title || 'Document')}</p>`;
}

export function convertMarkdownToLatex(mdText: string, title?: string): string {
  const parsed = parseMarkdownDocument(mdText);
  const lines: string[] = [];
  if (title) {
    lines.push(`\\section{${escapeLatexText(title)}}`);
  }

  for (const blk of parsed.blocks) {
    switch (blk.kind) {
      case 'heading': {
        const text = inlineTokensToLatex(blk.tokens);
        if (blk.level === 1 && title) {
          // Skip duplicating the top H1 if we already emitted \section{title}
          if (inlineTokensToPlainText(blk.tokens).trim() === title.trim()) break;
          lines.push(`\\section{${text}}`);
        } else if (blk.level <= 2) {
          lines.push(`\\subsection{${text}}`);
        } else {
          lines.push(`\\subsubsection{${text}}`);
        }
        break;
      }
      case 'paragraph':
        lines.push(`${inlineTokensToLatex(blk.tokens)}\n`);
        break;
      case 'math_block':
        lines.push(`\\begin{equation}\n${blk.value}\n\\end{equation}\n`);
        break;
      case 'code_block':
        lines.push(`\\begin{verbatim}\n${blk.value}\n\\end{verbatim}\n`);
        break;
      case 'callout':
        lines.push(
          `\\noindent\\textbf{[${escapeLatexText(blk.label)}]} ${inlineTokensToLatex(blk.tokens)}\n`
        );
        break;
      case 'quote':
        lines.push(`\\begin{quote}\n${inlineTokensToLatex(blk.tokens)}\n\\end{quote}\n`);
        break;
      case 'hr':
        lines.push('\\medskip\\hrule\\medskip\n');
        break;
      case 'checklist':
        lines.push(
          `\\begin{itemize}\n${blk.items
            .map((it) => `  \\item [${it.checked ? '$\\boxtimes$' : '$\\square$'}] ${inlineTokensToLatex(it.tokens)}`)
            .join('\n')}\n\\end{itemize}\n`
        );
        break;
      case 'list': {
        const env = blk.ordered ? 'enumerate' : 'itemize';
        lines.push(
          `\\begin{${env}}\n${blk.items
            .map((it) => `  \\item ${inlineTokensToLatex(it)}`)
            .join('\n')}\n\\end{${env}}\n`
        );
        break;
      }
      case 'table': {
        const cols = 'l'.repeat(Math.max(1, blk.headers.length));
        const head = blk.headers.map((h) => escapeLatexText(h)).join(' & ');
        const rows = blk.rows
          .map((r) => r.map((c) => escapeLatexText(c)).join(' & ') + ' \\\\')
          .join('\n');
        lines.push(
          `\\begin{table}[htbp]\n\\centering\n\\caption{${escapeLatexText(title || 'Imported Table')}}\n\\begin{tabular}{${cols}}\n\\toprule\n${head} \\\\\n\\midrule\n${rows}\n\\bottomrule\n\\end{tabular}\n\\end{table}\n`
        );
        break;
      }
      case 'lab_asset':
        lines.push(
          `% Embedded LabAssetBus reference: ${blk.assetId} (${escapeLatexText(blk.title)})\n`
        );
        break;
    }
  }

  return lines.join('\n');
}

export function convertMarkdownToSlides(mdText: string, title?: string): CanvasSlidePage[] {
  const parsed = parseMarkdownDocument(mdText);
  const spec = LAYOUT_PRESET_SPECS.slides_16_9;

  interface SlideSectionDraft {
    heading: string;
    bullets: string[];
    equations: string[];
    assetId?: string;
    assetTitle?: string;
  }

  let coverTitle = title || 'LabFlow Presentation';
  const sections: SlideSectionDraft[] = [];
  let current: SlideSectionDraft | null = null;

  for (const blk of parsed.blocks) {
    if (blk.kind === 'heading' && blk.level === 1) {
      coverTitle = inlineTokensToPlainText(blk.tokens).trim() || coverTitle;
      continue;
    }
    if (blk.kind === 'heading' && blk.level === 2) {
      current = {
        heading: inlineTokensToPlainText(blk.tokens).trim() || 'Section',
        bullets: [],
        equations: [],
      };
      sections.push(current);
      continue;
    }
    if (!current) {
      current = { heading: 'Overview', bullets: [], equations: [] };
      sections.push(current);
    }
    if (blk.kind === 'heading' && blk.level === 3) {
      current.bullets.push(inlineTokensToPlainText(blk.tokens));
    } else if (blk.kind === 'paragraph') {
      current.bullets.push(inlineTokensToPlainText(blk.tokens));
    } else if (blk.kind === 'callout') {
      current.bullets.push(`[${blk.label}] ${inlineTokensToPlainText(blk.tokens)}`);
    } else if (blk.kind === 'quote') {
      current.bullets.push(`“${inlineTokensToPlainText(blk.tokens)}”`);
    } else if (blk.kind === 'list') {
      blk.items.forEach((it) => current!.bullets.push(`• ${inlineTokensToPlainText(it)}`));
    } else if (blk.kind === 'checklist') {
      blk.items.forEach((it) =>
        current!.bullets.push(`${it.checked ? '☑' : '☐'} ${inlineTokensToPlainText(it.tokens)}`)
      );
    } else if (blk.kind === 'math_block') {
      current.equations.push(blk.value);
    } else if (blk.kind === 'table') {
      current.bullets.push(
        `Table: ${blk.headers.join(' | ')} (${blk.rows.length} rows)`
      );
    } else if (blk.kind === 'lab_asset') {
      current.assetId = blk.assetId;
      current.assetTitle = blk.title;
    }
  }

  const pages: CanvasSlidePage[] = [
    {
      id: `md-slide-cover-${Date.now().toString(36)}`,
      title: `01 · ${coverTitle.slice(0, 26)}`,
      width: spec.width,
      height: spec.height,
      background: '#0f172a',
      elements: [
        {
          id: 'md-cover-bar',
          kind: 'rect',
          x: 48,
          y: 164,
          width: 72,
          height: 6,
          fill: '#38bdf8',
          stroke: 'transparent',
          zIndex: 1,
        },
        {
          id: 'md-cover-title',
          kind: 'text',
          x: 48,
          y: 188,
          width: 840,
          height: 92,
          text: coverTitle,
          fontSize: 34,
          bold: true,
          fill: '#ffffff',
          stroke: 'transparent',
          zIndex: 2,
        },
        {
          id: 'md-cover-sub',
          kind: 'text',
          x: 48,
          y: 288,
          width: 780,
          height: 44,
          text: `Generated from Markdown Notes · ${sections.length} Content Slide${sections.length === 1 ? '' : 's'}`,
          fontSize: 16,
          bold: false,
          fill: '#94a3b8',
          stroke: 'transparent',
          zIndex: 3,
        },
      ],
    },
  ];

  sections.forEach((sec, sIdx) => {
    const els: CanvasElement[] = [
      {
        id: `md-s${sIdx}-hdr`,
        kind: 'rect',
        x: 0,
        y: 0,
        width: spec.width,
        height: 82,
        fill: '#0f172a',
        stroke: 'transparent',
        zIndex: 1,
      },
      {
        id: `md-s${sIdx}-title`,
        kind: 'text',
        x: 40,
        y: 22,
        width: 860,
        height: 40,
        text: sec.heading,
        fontSize: 24,
        bold: true,
        fill: '#ffffff',
        stroke: 'transparent',
        zIndex: 2,
      },
    ];

    const bodyLines = sec.bullets.slice(0, 7).map((b) => (b.startsWith('•') || b.startsWith('☑') || b.startsWith('☐') ? b : `• ${b}`));
    if (bodyLines.length > 0) {
      els.push({
        id: `md-s${sIdx}-body`,
        kind: 'text',
        x: 44,
        y: 110,
        width: sec.assetId ? 440 : 860,
        height: 290,
        text: bodyLines.join('\n'),
        fontSize: 16,
        bold: false,
        fill: '#1e293b',
        stroke: 'transparent',
        zIndex: 3,
      });
    }

    if (sec.equations.length > 0) {
      els.push({
        id: `md-s${sIdx}-eq`,
        kind: 'text',
        x: 44,
        y: 420,
        width: 820,
        height: 54,
        text: sec.equations.join('   |   '),
        fontSize: 19,
        bold: true,
        fill: '#1d4ed8',
        stroke: 'transparent',
        zIndex: 4,
      });
    }

    if (sec.assetId) {
      els.push({
        id: `md-s${sIdx}-asset`,
        kind: 'asset',
        assetKind: 'graph_cv',
        linkedAssetId: sec.assetId,
        linkedAssetVersion: 0,
        x: 510,
        y: 112,
        width: 410,
        height: 300,
        text: sec.assetTitle || sec.assetId,
        fill: '#f8fafc',
        stroke: '#cbd5e1',
        strokeWidth: 1.5,
        zIndex: 5,
      });
    }

    pages.push({
      id: `md-slide-${sIdx + 2}-${Date.now().toString(36)}`,
      title: `${String(sIdx + 2).padStart(2, '0')} · ${sec.heading.slice(0, 24)}`,
      width: spec.width,
      height: spec.height,
      background: '#ffffff',
      elements: els,
    });
  });

  return pages;
}

