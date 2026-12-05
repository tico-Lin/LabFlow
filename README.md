# LabFlow v1.0.0

[![CI](https://img.shields.io/github/actions/workflow/status/your-org/labflow/ci.yml?branch=main&label=CI)](https://github.com/your-org/labflow/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/your-org/labflow?label=Release)](https://github.com/your-org/labflow/releases/latest)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0--or--later-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20%20%28LTS%2022%29-339933.svg)](https://nodejs.org/)
[![Docs](https://img.shields.io/badge/Docs-GitHub%20Pages-0f4c81.svg)](https://your-org.github.io/labflow/)

> *Tip for fork/mirror maintainers: replace `your-org/labflow` and `your-org.github.io/labflow` above with your repository's `<owner>/<repo>` to activate live badges and GitHub Pages links.*

**LabFlow** is an open-source, local-first scientific research operating system and integrated workstation built for experimentalists, materials scientists, chemists, and engineering labs. It unifies instrument data analysis, publication-grade graphing, molecular & crystal structure design, electronic lab notebooks (ELN), and disk-persisted scientific file management inside a single web application.

**LabFlow** 是一款開源、在地優先的科研工作站整合平台，專為材料、化學、電化學與工程實驗室打造，將儀器光譜分析、期刊級繪圖、分子與無機晶體設計、電子實驗筆記（ELN）與實體磁碟檔案管理整合於單一應用程式。

[Online Documentation (GitHub Pages)](https://your-org.github.io/labflow/) · [Downloads](#download--distribution-matrix--下載與多平台發行版對照表) · [Changelog](./CHANGELOG.md) · [Contributing](./CONTRIBUTING.md) · [Security Policy](./SECURITY.md)

---

## Core Architecture / 核心架構

### 4 Top-Level Workspaces (四大頂層工作區)
1. **Home & Dashboard (首頁總覽)** — Personalized workspace dashboard, active tasks, peer review requests, recent bloodline metrics, and quick launch cards.
2. **Knowledge Star Map (知識星圖)** — Interactive force-directed `[[WikiLink]]` knowledge graph, linear derivation chains, PageRank centrality, and hybrid BM25 + RRF search.
3. **Research Studio Workbench (研究工作室)** — Multi-document workstation with 14 domain studios, dynamic semantic explorer sidebar, and cross-studio asset bus.
4. **Workspace File Manager (檔案管理中心)** — Real disk-persisted workspace (`data/workspace/`), versioned HDF5 / open ZIP / JSON / native format storage, format conversion, and optional Google Drive / OneDrive OAuth 2.0 sync.

### 14 Integrated Scientific Studios (14 大整合科學工作站)
- **Data Analysis Pipelines**: Electrochemistry (CV Dunn separation, nonlinear GCD integral, PEIS Nyquist & Lin-KK validation, iR-compensated Tafel), Synchrotron/Lab XRD Bragg wavelength conversion & Williamson-Hall, 7-model AIC XANES/EXAFS, XPS Shirley/Tougaard deconvolution, 1H NMR phasing & acoustic analysis, SEM/SAED/AFM, and Rouquerol BET / Kissinger TGA / PLS-SEM.
- **Scientific Grid & Curve Fit**: Formula-driven spreadsheet with live bloodline bindings and nonlinear regression.
- **Publication Graph Studio**: Multi-panel publication figure designer with Journal EN lock and SVG/PNG export.
- **Molecular & Crystal Structure Studio**: 2D skeletal chemical editor (zoom/pan, flip/rotate, delocalized arcs, MOL V2000 import/export, 118-element periodic table), interactive 3D molecular viewport, inorganic CIF crystal unit-cell / supercell builder & doping simulator, theoretical XRD, and context-adaptive organic/inorganic analysis deck.
- **Microscopy & Image Pro**, **Scientific Photo Studio**, **Vector CAD Studio**, **Video & Animation Director**.
- **ELN & LIMS Lab Notebook** (Markdown + KaTeX + `[[WikiLinks]]` + SHA-256 lock), **Word Document Editor**, **LaTeX Manuscript Studio**, **Slides & Poster Designer**, **Python / LabFlow Code Studio**, and **Audio & Signal Lab**.

### Multi-Language Support (四語系完整支援)
- English (`en`), 繁體中文 (`zh-TW`), 简体中文 (`zh-CN`), 日本語 (`ja`) — 100% key parity verified by automated unit tests.

---

## Download & Distribution Matrix / 下載與多平台發行版對照表

LabFlow v1.0.0 ships as **Desktop Installers** (zero dependencies), **Desktop Portables** (USB plug-and-play, no admin rights), a **Lightweight Web Portable ZIP** (`< 5 MB`, requires Node.js 20+), and **Docker** containers.

| Distribution / 發行版本 | Windows (`x64`) | macOS (`arm64` / `x64`) | Linux (`x64`) | Data Storage & Use Case / 資料位置與適用情境 |
| :--- | :--- | :--- | :--- | :--- |
| **1. Desktop Installer (安裝版)** | `LabFlow-1.0.0-win-x64-Setup.exe` *(NSIS Wizard)* | `LabFlow-1.0.0-mac-arm64.dmg`<br>`LabFlow-1.0.0-mac-x64.dmg` | `LabFlow-1.0.0-linux-x64.deb` | Standalone desktop app (**no Node.js required**). Saves workspace under OS user data directory (`%APPDATA%/LabFlow/data`, `~/Library/Application Support/LabFlow/data`, `~/.config/LabFlow/data`). |
| **2. Desktop Portable (免安裝版)** | `LabFlow-1.0.0-win-x64-Portable.exe` | `LabFlow-1.0.0-mac-arm64-Portable.zip`<br>`LabFlow-1.0.0-mac-x64-Portable.zip` | `LabFlow-1.0.0-linux-x64.AppImage` | **No admin rights required; USB-ready.** Stores all workspace & vault files alongside the executable in `LabFlow-Data/`. |
| **3. Web Portable ZIP (輕量可攜版)** | `LabFlow-1.0.0-web-portable.zip` *(double-click `Start-LabFlow.bat`)* | Same ZIP *(double-click `Start-LabFlow.command`)* | Same ZIP *(run `./start-labflow.sh`)* | Smallest footprint (`< 5 MB`, requires Node.js 20+). Auto-selects a free local port and saves data in `./LabFlow-Data/`. |
| **4. Docker Container (容器版)** | `docker run ...` | Same | Same | Lab server / NAS deployment with persistent bind-mounted data directory (`LABFLOW_DATA_DIR=/app/data`). |

### Per-OS Launch Instructions / 各作業系統啟動說明

- **Windows**:
  - *Installer*: Run `LabFlow-1.0.0-win-x64-Setup.exe` and launch from the Desktop or Start Menu shortcut.
  - *Portable*: Place `LabFlow-1.0.0-win-x64-Portable.exe` in any writable folder (or USB drive) and double-click. Your data is created in `LabFlow-Data/` next to the `.exe`.
  - *Web Portable*: Extract `LabFlow-1.0.0-web-portable.zip` and double-click `Start-LabFlow.bat` (requires Node.js 20+).
- **macOS (Apple Silicon `arm64` & Intel `x64`)**:
  - *Installer*: Open `LabFlow-1.0.0-mac-<arch>.dmg` and drag `LabFlow.app` to `Applications`.
  - *Portable*: Extract `LabFlow-1.0.0-mac-<arch>-Portable.zip` and launch with `--portable` (or extract Web Portable ZIP and double-click `Start-LabFlow.command`).
  - *Unsigned Open-Source Note*: On first launch of an unsigned community build, right-click the app → **Open** (or allow via System Settings → Privacy & Security).
- **Linux (`x64`)**:
  - *Debian / Ubuntu Installer*: `sudo apt install ./LabFlow-1.0.0-linux-x64.deb`
  - *Portable AppImage*: `chmod +x LabFlow-1.0.0-linux-x64.AppImage && ./LabFlow-1.0.0-linux-x64.AppImage`
  - *Web Portable*: Extract `LabFlow-1.0.0-web-portable.zip`, then run `chmod +x start-labflow.sh && ./start-labflow.sh`.

---

## Quick Start / 快速啟動

### Prerequisites (Source & Web Portable)
- **Node.js** >= 20 (recommended: Node 22 LTS)
- **npm** >= 10

### Local Development
```bash
git clone https://github.com/your-org/labflow.git
cd labflow
npm install
cp .env.example .env
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

> All core scientific engines, local disk persistence (`data/workspace/`), and synthetic reference datasets work out-of-the-box with zero API keys required. Optional keys for Gemini, Ollama, Materials Project, PubChem/ChemSpider, or Google Drive / OneDrive OAuth can be added in `.env` or through the encrypted settings vault.

### Production Build & Packaging / 建置與多平台打包
```bash
# Standard web production build
npm run build
npm start

# Bundle standalone server (dist-server/server.cjs) + Web Portable ZIP
npm run build:portable-web
# Output: release/LabFlow-1.0.0-web-portable.zip

# Build Desktop Installers & Portables locally (requires Electron devDependencies installed)
npm run dist:win     # Windows NSIS Setup.exe + Portable.exe
npm run dist:mac     # macOS arm64/x64 DMG + Portable ZIP
npm run dist:linux   # Linux x64 AppImage + .deb
```

### Automated CI/CD, Releases & Docs (GitHub Actions)
- **Continuous Integration (`.github/workflows/ci.yml`)**: Runs on every push/PR to `main` — TypeScript check, 49+ unit/i18n/privacy-audit tests, production & Web Portable build, Playwright E2E tests, and Docker build validation.
- **Multi-OS Release & GHCR (`.github/workflows/release.yml`)**: Pushing a `v*` tag builds Windows (`Setup.exe` / `Portable.exe`), macOS (`arm64` & `x64` `.dmg` / `-Portable.zip`), Linux (`.deb` / `.AppImage`), and `LabFlow-<ver>-web-portable.zip`, publishes the Docker image to `ghcr.io/<owner>/<repo>`, computes `SHA256SUMS.txt`, and creates a categorized GitHub Release using `.github/release.yml`:
  ```bash
  git tag -a v1.0.0 -m "LabFlow v1.0.0 GA"
  git push origin v1.0.0
  ```
- **Documentation Site (`.github/workflows/docs.yml`)**: Automatically runs `node scripts/generate-docs.mjs` on pushes to `main` to extract the live 14-studio registry and deploy the bilingual static site to **GitHub Pages**.

### Portable Environment Variables / 可攜環境變數
- `LABFLOW_DATA_DIR`: Override the default `./data` storage root (workspace files & encrypted vault).
- `PORT=0` or `LABFLOW_AUTO_PORT=1`: Automatically bind to a free port on `HOST` (default `127.0.0.1` in desktop/portable mode) and print `LABFLOW_READY_URL=http://<host>:<port>`.

### Docker & GitHub Container Registry (GHCR)
```bash
# Pull prebuilt image from GHCR (replace <owner>/<repo>)
docker run -d --name labflow -p 3000:3000 -e LABFLOW_DATA_DIR=/app/data -v $(pwd)/data:/app/data ghcr.io/your-org/labflow:v1.0.0

# Or build locally
docker build -t labflow:1.0.0 .
docker run -p 3000:3000 -e LABFLOW_DATA_DIR=/app/data -v $(pwd)/data:/app/data labflow:1.0.0
```

---

## Testing & Verification / 測試與驗證

```bash
# Type-check TypeScript
npm run lint

# Run all pure-logic & release-audit unit tests (Node test runner)
npm run test:unit

# Generate static GitHub Pages docs preview (outputs docs-site/index.html)
node scripts/generate-docs.mjs

# Run Playwright end-to-end browser verification suite
npm run test:e2e
```

---

## Governance, Privacy & Security / 開源治理與資安
- **Contributing**: See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for local setup, branch/commit guidelines, 4-locale parity, and required quality gates.
- **Security Policy**: See [`SECURITY.md`](./SECURITY.md) for details on the AES-256-GCM credential vault, workspace path confinement, SSRF guards, Electron sandboxing, and private vulnerability reporting.
- **Changelog**: See [`CHANGELOG.md`](./CHANGELOG.md) for release history.
- **Data Privacy**: User workspace files (`data/workspace/`), encrypted credential vaults (`data/vault/`), and `.env` secrets are excluded via `.gitignore`. No proprietary vendor raw datasets are bundled; users upload their own `.mpr`, `.mpt`, `.mar3450`, `.dat`, `.vms`, `.csv`, `.cif`, `.mol`, or `.tif` files directly.

---

## License
Licensed under the **GNU General Public License v3.0 or later (`GPL-3.0-or-later`)** — see [`LICENSE`](./LICENSE) for the full text.

