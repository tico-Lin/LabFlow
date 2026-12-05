// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow Static Documentation Generator (GitHub Pages)
 *
 * Pure Node ESM (zero third-party runtime dependencies).
 * Reads package.json, src/engines/appRegistryEngine.ts, and EN / zh-TW locale dictionaries
 * to generate a responsive bilingual documentation site in docs-site/index.html.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function unescapeTsString(raw) {
  return raw
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\n/g, '\n')
    .replace(/\\\\/g, '\\');
}

function extractLocaleAppStrings(localeFilePath) {
  const text = fs.readFileSync(localeFilePath, 'utf8');
  const appsStart = text.indexOf('apps: {');
  if (appsStart === -1) return { apps: {}, categories: {} };

  const categories = {};
  const catSectionMatch = text.match(/categories:\s*\{([\s\S]*?)\n\s*\},/);
  if (catSectionMatch) {
    const catRe = /(\w+):\s*'((?:\\'|[^'])*)'/g;
    let m;
    while ((m = catRe.exec(catSectionMatch[1])) !== null) {
      categories[m[1]] = unescapeTsString(m[2]);
    }
  }

  const apps = {};
  const slice = text.slice(appsStart, appsStart + 8000);
  const appRe =
    /(\w+):\s*\{\s*name:\s*'((?:\\'|[^'])*)',\s*desc:\s*'((?:\\'|[^'])*)'\s*,?\s*\}/g;
  let m;
  while ((m = appRe.exec(slice)) !== null) {
    apps[m[1]] = {
      name: unescapeTsString(m[2]),
      desc: unescapeTsString(m[3]),
    };
  }
  return { apps, categories };
}

function extractAppRegistryManifests(registryFilePath) {
  const text = fs.readFileSync(registryFilePath, 'utf8');
  const start = text.indexOf('export const APP_STORE_MANIFESTS');
  const end = text.indexOf('export const INSTALLABLE_APP_IDS');
  if (start === -1 || end === -1) {
    throw new Error('Could not locate APP_STORE_MANIFESTS in src/engines/appRegistryEngine.ts');
  }
  const block = text.slice(start, end);
  const entryRe = /\{([\s\S]*?)\}/g;
  const manifests = [];
  let match;
  while ((match = entryRe.exec(block)) !== null) {
    const body = match[1];
    const id = body.match(/id:\s*'([^']+)'/)?.[1];
    const category = body.match(/category:\s*'([^']+)'/)?.[1];
    const status = body.match(/status:\s*'([^']+)'/)?.[1];
    const version = body.match(/version:\s*'([^']+)'/)?.[1] || 'v1.0';
    const supportsMultiInstance = /supportsMultiInstance:\s*true/.test(body);
    const packsMatch = body.match(/packs:\s*\[([^\]]*)\]/);
    const packs = packsMatch
      ? Array.from(packsMatch[1].matchAll(/'([^']+)'/g), (p) => p[1])
      : [];
    if (id && category && status === 'installed') {
      manifests.push({
        id,
        category,
        version,
        supportsMultiInstance,
        packs,
      });
    }
  }
  return manifests;
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const version = String(pkg.version || '1.0.0');
  const license = String(pkg.license || 'GPL-3.0-or-later');
  const githubRepo = (process.env.GITHUB_REPOSITORY || '').trim();
  const repoDisplay = githubRepo || 'tico-Lin/LabFlow';
  const repoLower = repoDisplay.toLowerCase();
  const repoUrl = githubRepo ? `https://github.com/${githubRepo}` : 'https://github.com/tico-Lin/LabFlow';
  const releaseBaseUrl = `${repoUrl}/releases/download/v${version}`;
  const releasesPageUrl = `${repoUrl}/releases/latest`;

  const manifests = extractAppRegistryManifests(
    path.join(ROOT_DIR, 'src', 'engines', 'appRegistryEngine.ts')
  );
  if (manifests.length === 0) {
    throw new Error('No installed studio manifests extracted from appRegistryEngine.ts');
  }

  const enLocale = extractLocaleAppStrings(path.join(ROOT_DIR, 'src', 'i18n', 'locales', 'en.ts'));
  const zhLocale = extractLocaleAppStrings(
    path.join(ROOT_DIR, 'src', 'i18n', 'locales', 'zh-TW.ts')
  );

  const studios = manifests.map((m) => ({
    ...m,
    enName: enLocale.apps[m.id]?.name || m.id,
    enDesc: enLocale.apps[m.id]?.desc || '',
    zhName: zhLocale.apps[m.id]?.name || enLocale.apps[m.id]?.name || m.id,
    zhDesc: zhLocale.apps[m.id]?.desc || enLocale.apps[m.id]?.desc || '',
    catEn: enLocale.categories[m.category] || m.category,
    catZh: zhLocale.categories[m.category] || m.category,
  }));

  const categories = [
    { id: 'all', en: `All Studios (${studios.length})`, zh: `全部工作站 (${studios.length})` },
    { id: 'core_data', en: enLocale.categories.core_data || 'Core Data & Plotting', zh: zhLocale.categories.core_data || '核心數據與繪圖' },
    { id: 'authoring', en: enLocale.categories.authoring || 'Authoring & Publishing', zh: zhLocale.categories.authoring || '文書與學術發表' },
    { id: 'science_pro', en: enLocale.categories.science_pro || 'Scientific Specialists', zh: zhLocale.categories.science_pro || '專業領域工具' },
    { id: 'media_cad', en: enLocale.categories.media_cad || 'Imaging, CAD & Video', zh: zhLocale.categories.media_cad || '影音修圖與 CAD 藍圖' },
  ];

  const workspaces = [
    {
      index: '01',
      enTitle: 'Home & Dashboard',
      zhTitle: '首頁總覽',
      enDesc: 'Personalized research overview, active milestones, recent bloodline metrics, and one-click domain studio launch cards.',
      zhDesc: '個人化研究總覽、實驗進度追蹤、數據血緣指標與一鍵開啟常用科學工作站。',
    },
    {
      index: '02',
      enTitle: 'Knowledge Star Map',
      zhTitle: '知識星圖',
      enDesc: 'Interactive force-directed [[WikiLink]] knowledge graph, linear derivation chains, PageRank centrality, and hybrid BM25 + RRF search.',
      zhDesc: '互動式 [[雙向連結]] 知識圖譜、推導鏈視覺化、文獻書目（.bib / .ris）與混合檢索。',
    },
    {
      index: '03',
      enTitle: 'Research Studio Workbench',
      zhTitle: '研究工作室',
      enDesc: `Multi-document shell hosting ${studios.length} lazy-loaded scientific studios, semantic explorer sidebar, and cross-studio asset bus.`,
      zhDesc: `多文件整合工作區，按需載入 ${studios.length} 座科學與發表工作站，支援跨站素材匯流排。`,
    },
    {
      index: '04',
      enTitle: 'Workspace File Manager',
      zhTitle: '檔案管理中心',
      enDesc: 'Real local-disk persistence (data/workspace/), HDF5 / open ZIP containers, unified format converter, and optional OAuth 2.0 cloud sync.',
      zhDesc: '實體磁碟管理（data/workspace/）、HDF5 / 開放 ZIP 容器、統一格式轉換與選配雲端同步。',
    },
  ];

  const downloads = [
    {
      tierEn: 'Desktop Installer',
      tierZh: '桌面安裝版（免 Node.js）',
      win: { label: `LabFlow-${version}-win-x64-Setup.exe`, url: `${releaseBaseUrl}/LabFlow-${version}-win-x64-Setup.exe` },
      mac: [
        { label: `LabFlow-${version}-mac-arm64.dmg`, url: `${releaseBaseUrl}/LabFlow-${version}-mac-arm64.dmg` },
        { label: `LabFlow-${version}-mac-x64.dmg`, url: `${releaseBaseUrl}/LabFlow-${version}-mac-x64.dmg` },
      ],
      linux: { label: `LabFlow-${version}-linux-x64.deb`, url: `${releaseBaseUrl}/LabFlow-${version}-linux-x64.deb` },
      noteEn: 'Stores data in OS user data directory.',
      noteZh: '免裝 Node.js，資料保存於系統使用者資料目錄。',
    },
    {
      tierEn: 'Desktop Portable',
      tierZh: '桌面免安裝版（隨身碟即用）',
      win: { label: `LabFlow-${version}-win-x64-Portable.exe`, url: `${releaseBaseUrl}/LabFlow-${version}-win-x64-Portable.exe` },
      mac: [
        { label: `LabFlow-${version}-mac-arm64-Portable.zip`, url: `${releaseBaseUrl}/LabFlow-${version}-mac-arm64-Portable.zip` },
        { label: `LabFlow-${version}-mac-x64-Portable.zip`, url: `${releaseBaseUrl}/LabFlow-${version}-mac-x64-Portable.zip` },
      ],
      linux: { label: `LabFlow-${version}-linux-x64.AppImage`, url: `${releaseBaseUrl}/LabFlow-${version}-linux-x64.AppImage` },
      noteEn: 'No admin rights needed; stores data alongside app in LabFlow-Data/.',
      noteZh: '免管理員權限，資料隨行保存於同層 LabFlow-Data/。',
    },
    {
      tierEn: 'Web Portable ZIP',
      tierZh: '輕量 Web 可攜版（< 5 MB）',
      win: { label: `LabFlow-${version}-web-portable.zip`, url: `${releaseBaseUrl}/LabFlow-${version}-web-portable.zip` },
      mac: [{ label: 'Same ZIP (Start-LabFlow.command)', url: `${releaseBaseUrl}/LabFlow-${version}-web-portable.zip` }],
      linux: { label: 'Same ZIP (start-labflow.sh)', url: `${releaseBaseUrl}/LabFlow-${version}-web-portable.zip` },
      noteEn: 'Requires Node.js 20+; auto-selects free local port.',
      noteZh: '本機已有 Node.js 20+ 時解壓雙擊啟動腳本即用。',
    },
  ];

  const workspaceCardsHtml = workspaces
    .map(
      (w) => `
      <article class="card workspace-card">
        <div class="card-index">${escapeHtml(w.index)}</div>
        <h3>
          <span data-lang="en">${escapeHtml(w.enTitle)}</span>
          <span data-lang="zh">${escapeHtml(w.zhTitle)}</span>
        </h3>
        <p data-lang="en">${escapeHtml(w.enDesc)}</p>
        <p data-lang="zh">${escapeHtml(w.zhDesc)}</p>
      </article>`
    )
    .join('\n');

  const filterButtonsHtml = categories
    .map(
      (c, idx) => `
      <button type="button" class="filter-btn${idx === 0 ? ' active' : ''}" data-category="${escapeHtml(c.id)}">
        <span data-lang="en">${escapeHtml(c.en)}</span>
        <span data-lang="zh">${escapeHtml(c.zh)}</span>
      </button>`
    )
    .join('\n');

  const studioCardsHtml = studios
    .map(
      (s) => `
      <article class="card studio-card" data-category="${escapeHtml(s.category)}">
        <div class="studio-meta">
          <span class="cat-tag">
            <span data-lang="en">${escapeHtml(s.catEn)}</span>
            <span data-lang="zh">${escapeHtml(s.catZh)}</span>
          </span>
          <span class="mono-tag">${escapeHtml(s.id)}</span>
        </div>
        <h3>
          <span data-lang="en">${escapeHtml(s.enName)}</span>
          <span data-lang="zh">${escapeHtml(s.zhName)}</span>
        </h3>
        <p data-lang="en">${escapeHtml(s.enDesc)}</p>
        <p data-lang="zh">${escapeHtml(s.zhDesc)}</p>
      </article>`
    )
    .join('\n');

  const downloadRowsHtml = downloads
    .map(
      (d) => `
      <tr>
        <td>
          <strong>
            <span data-lang="en">${escapeHtml(d.tierEn)}</span>
            <span data-lang="zh">${escapeHtml(d.tierZh)}</span>
          </strong>
          <div class="table-sub">
            <span data-lang="en">${escapeHtml(d.noteEn)}</span>
            <span data-lang="zh">${escapeHtml(d.noteZh)}</span>
          </div>
        </td>
        <td><a class="dl-link" href="${escapeHtml(d.win.url)}">${escapeHtml(d.win.label)}</a></td>
        <td>${d.mac
          .map((item) => `<div><a class="dl-link" href="${escapeHtml(item.url)}">${escapeHtml(item.label)}</a></div>`)
          .join('')}</td>
        <td><a class="dl-link" href="${escapeHtml(d.linux.url)}">${escapeHtml(d.linux.label)}</a></td>
      </tr>`
    )
    .join('\n');

  const generatedIso = new Date().toISOString().slice(0, 10);

  const html = `<!doctype html>
<html lang="en" data-active-lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>LabFlow v${escapeHtml(version)} — Open-Source Scientific Research Workstation</title>
  <meta name="description" content="LabFlow v${escapeHtml(version)} documentation: 4 workspaces, ${studios.length} integrated scientific studios, multi-OS installers, portable packages, and Docker deployment." />
  <link rel="icon" href="./icon.svg" type="image/svg+xml" />
  <style>
    :root {
      --bg: #f7f8fa;
      --surface: #ffffff;
      --surface-muted: #f0f2f6;
      --ink: #0f172a;
      --ink-muted: #475569;
      --border: #e2e8f0;
      --accent: #0f4c81;
      --accent-soft: #e8f1f8;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans TC", "PingFang TC", Inter, Roboto, sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--sans);
      background: var(--bg);
      color: var(--ink);
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    html[data-active-lang="en"] [data-lang="zh"] { display: none; }
    html[data-active-lang="zh"] [data-lang="en"] { display: none; }

    .container {
      max-width: 1120px;
      margin: 0 auto;
      padding: 0 24px;
    }
    header.topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--border);
    }
    .topbar-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      height: 64px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-weight: 700;
      font-size: 1.05rem;
      color: var(--ink);
      text-decoration: none;
    }
    .brand-ver {
      font-family: var(--mono);
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--accent);
      background: var(--accent-soft);
      padding: 2px 8px;
      border-radius: 4px;
    }
    nav.nav-links {
      display: flex;
      align-items: center;
      gap: 20px;
      font-size: 0.9rem;
    }
    nav.nav-links a {
      color: var(--ink-muted);
      text-decoration: none;
      font-weight: 500;
    }
    nav.nav-links a:hover { color: var(--ink); }
    .lang-toggle {
      display: inline-flex;
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow: hidden;
      background: var(--surface-muted);
    }
    .lang-toggle button {
      border: 0;
      background: transparent;
      padding: 5px 10px;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--ink-muted);
      cursor: pointer;
    }
    .lang-toggle button.active {
      background: var(--surface);
      color: var(--ink);
    }

    section.hero {
      padding: 64px 0 48px;
      border-bottom: 1px solid var(--border);
      background: linear-gradient(180deg, #ffffff 0%, #f7f8fa 100%);
    }
    .hero-eyebrow {
      font-family: var(--mono);
      font-size: 0.8rem;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--accent);
      margin-bottom: 12px;
      font-weight: 600;
    }
    .hero h1 {
      margin: 0 0 16px;
      font-size: clamp(2rem, 4vw, 2.9rem);
      line-height: 1.15;
      letter-spacing: -0.02em;
      max-width: 820px;
    }
    .hero-lead {
      margin: 0 0 28px;
      font-size: 1.08rem;
      color: var(--ink-muted);
      max-width: 760px;
    }
    .hero-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 28px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 18px;
      border-radius: 6px;
      font-weight: 600;
      font-size: 0.92rem;
      text-decoration: none;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
    }
    .btn-primary {
      background: var(--accent);
      border-color: var(--accent);
      color: #ffffff;
    }
    .btn-primary:hover { filter: brightness(1.08); }
    .btn:hover { border-color: #94a3b8; }

    .hero-stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 12px;
      padding-top: 24px;
      border-top: 1px solid var(--border);
    }
    .stat-item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 14px 16px;
    }
    .stat-value {
      font-family: var(--mono);
      font-size: 1.3rem;
      font-weight: 700;
      color: var(--ink);
    }
    .stat-label {
      font-size: 0.82rem;
      color: var(--ink-muted);
    }

    main section {
      padding: 52px 0;
      border-bottom: 1px solid var(--border);
    }
    .section-head {
      margin-bottom: 24px;
    }
    .section-head h2 {
      margin: 0 0 6px;
      font-size: 1.55rem;
      letter-spacing: -0.015em;
    }
    .section-head p {
      margin: 0;
      color: var(--ink-muted);
      font-size: 0.96rem;
    }

    .grid-4 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 16px;
    }
    .grid-studios {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
      gap: 16px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 18px 20px;
    }
    .card h3 {
      margin: 8px 0 8px;
      font-size: 1.05rem;
    }
    .card p {
      margin: 0;
      font-size: 0.9rem;
      color: var(--ink-muted);
    }
    .card-index {
      font-family: var(--mono);
      font-size: 0.78rem;
      font-weight: 700;
      color: var(--accent);
    }
    .studio-meta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .cat-tag {
      font-size: 0.74rem;
      font-weight: 600;
      color: var(--accent);
      background: var(--accent-soft);
      padding: 2px 8px;
      border-radius: 4px;
    }
    .mono-tag {
      font-family: var(--mono);
      font-size: 0.74rem;
      color: var(--ink-muted);
    }
    .studio-card.hidden { display: none; }

    .filter-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 18px;
    }
    .filter-btn {
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink-muted);
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 0.84rem;
      font-weight: 600;
      cursor: pointer;
    }
    .filter-btn.active {
      background: var(--ink);
      border-color: var(--ink);
      color: #ffffff;
    }

    .table-wrap {
      overflow-x: auto;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.88rem;
    }
    th, td {
      text-align: left;
      padding: 14px 16px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    th {
      background: var(--surface-muted);
      font-size: 0.8rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--ink-muted);
    }
    tr:last-child td { border-bottom: 0; }
    .table-sub {
      margin-top: 4px;
      font-size: 0.8rem;
      color: var(--ink-muted);
    }
    a.dl-link {
      font-family: var(--mono);
      font-size: 0.8rem;
      color: var(--accent);
      text-decoration: none;
      word-break: break-all;
    }
    a.dl-link:hover { text-decoration: underline; }

    .code-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 16px;
      margin-top: 20px;
    }
    pre {
      margin: 10px 0 0;
      padding: 14px 16px;
      background: #0f172a;
      color: #e2e8f0;
      border-radius: 6px;
      overflow-x: auto;
      font-family: var(--mono);
      font-size: 0.8rem;
      line-height: 1.5;
    }

    footer {
      padding: 32px 0;
      font-size: 0.84rem;
      color: var(--ink-muted);
    }
    .footer-inner {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 12px;
    }
    footer a { color: var(--accent); text-decoration: none; }
    footer a:hover { text-decoration: underline; }

    @media (max-width: 720px) {
      nav.nav-links { display: none; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="container topbar-inner">
      <a class="brand" href="#top">
        <span>LabFlow</span>
        <span class="brand-ver">v${escapeHtml(version)}</span>
      </a>
      <nav class="nav-links" aria-label="Documentation Navigation">
        <a href="#workspaces"><span data-lang="en">Workspaces</span><span data-lang="zh">四大工作區</span></a>
        <a href="#studios"><span data-lang="en">${studios.length} Studios</span><span data-lang="zh">${studios.length} 大工作站</span></a>
        <a href="#downloads"><span data-lang="en">Downloads</span><span data-lang="zh">跨平台下載</span></a>
        <a href="#docker"><span data-lang="en">Docker &amp; CLI</span><span data-lang="zh">Docker 與指令</span></a>
        <a href="${escapeHtml(repoUrl)}">GitHub</a>
      </nav>
      <div class="lang-toggle" role="group" aria-label="Language switcher">
        <button type="button" class="active" data-set-lang="en">EN</button>
        <button type="button" data-set-lang="zh">繁中</button>
      </div>
    </div>
  </header>

  <section id="top" class="hero">
    <div class="container">
      <div class="hero-eyebrow">OPEN-SOURCE LOCAL-FIRST SCIENTIFIC WORKSTATION · ${escapeHtml(license)}</div>
      <h1>
        <span data-lang="en">Instrument Analysis, Publication Graphing, Molecular Design &amp; ELN in One Local-First App.</span>
        <span data-lang="zh">將儀器光譜分析、期刊繪圖、分子晶體設計與電子實驗筆記整合於單一在地工作站。</span>
      </h1>
      <p class="hero-lead" data-lang="en">
        LabFlow v${escapeHtml(version)} unifies ${studios.length} specialized scientific studios, real disk-persisted HDF5 / open ZIP file management, and four-locale i18n with zero mandatory cloud dependencies.
      </p>
      <p class="hero-lead" data-lang="zh">
        LabFlow v${escapeHtml(version)} 整合 ${studios.length} 座專業科學工作站、實體磁碟 HDF5／開放 ZIP 檔案管理與四語系介面，零外部雲端強制依賴，開箱即用。
      </p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="#downloads">
          <span data-lang="en">Download v${escapeHtml(version)}</span>
          <span data-lang="zh">下載 v${escapeHtml(version)} 發行版</span>
        </a>
        <a class="btn" href="${escapeHtml(releasesPageUrl)}">
          <span data-lang="en">GitHub Releases &amp; SHA256</span>
          <span data-lang="zh">GitHub Releases 與校驗碼</span>
        </a>
        <a class="btn" href="${escapeHtml(repoUrl)}">
          <span data-lang="en">View Source</span>
          <span data-lang="zh">瀏覽原始碼</span>
        </a>
      </div>
      <div class="hero-stats">
        <div class="stat-item">
          <div class="stat-value">4</div>
          <div class="stat-label"><span data-lang="en">Top-Level Workspaces</span><span data-lang="zh">頂層整合工作區</span></div>
        </div>
        <div class="stat-item">
          <div class="stat-value">${studios.length}</div>
          <div class="stat-label"><span data-lang="en">Integrated Scientific Studios</span><span data-lang="zh">內建科學與發表工作站</span></div>
        </div>
        <div class="stat-item">
          <div class="stat-value">4 Locales</div>
          <div class="stat-label"><span data-lang="en">en · zh-TW · zh-CN · ja</span><span data-lang="zh">英／繁中／簡中／日文</span></div>
        </div>
        <div class="stat-item">
          <div class="stat-value">Win / Mac / Linux</div>
          <div class="stat-label"><span data-lang="en">Installer · Portable · Docker</span><span data-lang="zh">安裝版 · 免安裝版 · 容器版</span></div>
        </div>
      </div>
    </div>
  </section>

  <main>
    <section id="workspaces">
      <div class="container">
        <div class="section-head">
          <h2>
            <span data-lang="en">Four Top-Level Workspaces</span>
            <span data-lang="zh">四大頂層工作區架構</span>
          </h2>
          <p data-lang="en">Clean separation between personal navigation, semantic knowledge graphs, multi-document studios, and real disk file management.</p>
          <p data-lang="zh">清晰區隔首頁儀表板、語意知識星圖、多文件研究工作台與實體磁碟檔案管理中心。</p>
        </div>
        <div class="grid-4">
          ${workspaceCardsHtml}
        </div>
      </div>
    </section>

    <section id="studios">
      <div class="container">
        <div class="section-head">
          <h2>
            <span data-lang="en">${studios.length} Integrated Scientific Studios</span>
            <span data-lang="zh">${studios.length} 大整合科學工作站</span>
          </h2>
          <p data-lang="en">Automatically extracted from <code>src/engines/appRegistryEngine.ts</code> and locale dictionaries on every push to <code>main</code>.</p>
          <p data-lang="zh">由 <code>scripts/generate-docs.mjs</code> 直接從 <code>src/engines/appRegistryEngine.ts</code> 與語系字典自動擷取同步。</p>
        </div>
        <div class="filter-bar" role="tablist" aria-label="Studio category filter">
          ${filterButtonsHtml}
        </div>
        <div class="grid-studios">
          ${studioCardsHtml}
        </div>
      </div>
    </section>

    <section id="downloads">
      <div class="container">
        <div class="section-head">
          <h2>
            <span data-lang="en">Multi-OS Releases (v${escapeHtml(version)})</span>
            <span data-lang="zh">全作業系統下載矩陣（v${escapeHtml(version)}）</span>
          </h2>
          <p data-lang="en">Verify integrity with <code>SHA256SUMS.txt</code> attached to every GitHub Release.</p>
          <p data-lang="zh">每次 GitHub Release 均自動附帶 <code>SHA256SUMS.txt</code> 校驗檔以驗證下載完整性。</p>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th><span data-lang="en">Distribution</span><span data-lang="zh">發行版本</span></th>
                <th>Windows (x64)</th>
                <th>macOS (arm64 / x64)</th>
                <th>Linux (x64)</th>
              </tr>
            </thead>
            <tbody>
              ${downloadRowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section id="docker">
      <div class="container">
        <div class="section-head">
          <h2>
            <span data-lang="en">Docker (GHCR) &amp; Local Source Launch</span>
            <span data-lang="zh">Docker 容器部署（GHCR）與原始碼啟動</span>
          </h2>
          <p data-lang="en">Deploy on a lab server or NAS with persistent workspace storage via <code>LABFLOW_DATA_DIR</code>.</p>
          <p data-lang="zh">透過 <code>LABFLOW_DATA_DIR</code> 將實驗室資料持久化掛載至本機磁碟或 NAS。</p>
        </div>
        <div class="code-grid">
          <div class="card">
            <h3>Docker (GitHub Container Registry)</h3>
            <pre><code>docker pull ghcr.io/${escapeHtml(repoLower)}:v${escapeHtml(version)}
docker run -d --name labflow \\
  -p 3000:3000 \\
  -e LABFLOW_DATA_DIR=/app/data \\
  -v $(pwd)/data:/app/data \\
  ghcr.io/${escapeHtml(repoLower)}:v${escapeHtml(version)}</code></pre>
          </div>
          <div class="card">
            <h3><span data-lang="en">Local Source &amp; Portable Packaging</span><span data-lang="zh">原始碼開發與打包指令</span></h3>
            <pre><code>git clone ${escapeHtml(repoUrl)}.git
cd labflow
npm install
npm run dev

# Build standalone Web Portable ZIP
npm run build:portable-web</code></pre>
          </div>
        </div>
      </div>
    </section>
  </main>

  <footer>
    <div class="container footer-inner">
      <div>LabFlow v${escapeHtml(version)} · Licensed under <strong>${escapeHtml(license)}</strong> · Generated ${escapeHtml(generatedIso)}</div>
      <div>
        <a href="${escapeHtml(repoUrl)}">Repository</a> ·
        <a href="${escapeHtml(releasesPageUrl)}">Releases</a> ·
        <a href="${escapeHtml(repoUrl)}/blob/main/CHANGELOG.md">Changelog</a> ·
        <a href="${escapeHtml(repoUrl)}/blob/main/SECURITY.md">Security</a>
      </div>
    </div>
  </footer>

  <script>
    (function () {
      var htmlEl = document.documentElement;
      var langBtns = document.querySelectorAll('[data-set-lang]');
      var preferred = (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
      function setLang(lang) {
        htmlEl.setAttribute('data-active-lang', lang);
        htmlEl.setAttribute('lang', lang === 'zh' ? 'zh-Hant' : 'en');
        langBtns.forEach(function (b) {
          b.classList.toggle('active', b.getAttribute('data-set-lang') === lang);
        });
      }
      langBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          setLang(btn.getAttribute('data-set-lang'));
        });
      });
      setLang(preferred);

      var filterBtns = document.querySelectorAll('.filter-btn');
      var cards = document.querySelectorAll('.studio-card');
      filterBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var cat = btn.getAttribute('data-category');
          filterBtns.forEach(function (b) { b.classList.toggle('active', b === btn); });
          cards.forEach(function (c) {
            var show = cat === 'all' || c.getAttribute('data-category') === cat;
            c.classList.toggle('hidden', !show);
          });
        });
      });
    })();
  </script>
</body>
</html>
`;

  const outDir = path.join(ROOT_DIR, 'docs-site');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8');

  const iconSrc = path.join(ROOT_DIR, 'public', 'icon.svg');
  if (fs.existsSync(iconSrc)) {
    fs.copyFileSync(iconSrc, path.join(outDir, 'icon.svg'));
  }

  const bytes = Buffer.byteLength(html, 'utf8');
  console.log(
    `[LabFlow Docs] Generated docs-site/index.html (${(bytes / 1024).toFixed(1)} KB, ${studios.length} studios, v${version})`
  );
}

main();
