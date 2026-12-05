# Changelog

All notable changes to **LabFlow** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-05

### Added
- **Four Top-Level Workspaces**: Home & Dashboard, Knowledge Star Map, Research Studio Workbench, and Workspace File Manager.
- **14 Integrated Scientific & Publishing Studios**:
  - **Core Data & Plotting**: Analysis Pipelines (Electrochemistry CV/GCD/PEIS/Tafel, XRD Williamson-Hall & wavelength conversion, XAS/EXAFS, XPS Shirley/Tougaard, NMR, BET/TGA/PLS-SEM), Workbook Studio (Scientific / Formula / Statistical tri-mode grid), Graph Studio (publication-grade Dual-Y plotting & 600 DPI export), and Code Studio (DSP script runner).
  - **Authoring & Publishing**: Markdown Notes & ELN (KaTeX, `[[WikiLinks]]`, optional SHA-256 lock), Document Studio (A4 WYSIWYG + `.docx`/`.doc`), LaTeX Studio (3-pane editor & XeLaTeX linter), and Slides & Poster Studio (16:9 decks, A0 posters & multi-panel Figure vector canvas).
  - **Scientific Specialists**: Molecular & Crystal Structure Studio (2D skeletal editor with zoom/pan/flip/rotate, MOL V2000 I/O, 118-element periodic table, 3D molecular viewport, inorganic CIF crystal & supercell builder, Vegard doping simulator, theoretical XRD, and context-adaptive organic/inorganic analysis deck), Microscopy Pro (SEM/TEM scale bar, 2D-FFT, particle sizing, 7-bit ASCII TIFF), and Knowledge Star Map.
  - **Imaging, CAD & Video**: Photo Studio (multi-layer retouching, curves LUT, Magic Wand), CAD Studio (2D/3D parametric modeling, STL/OBJ/DXF, CSG boolean & mold split, G-code), and Video Director (multi-track NLE, CSV telemetry HUD, SRT subtitles, WebM export).
- **Local-First Hybrid Scientific Storage**: Disk-persisted workspace (`data/workspace/`), Open ZIP containers (`.lf*`), HDF5 (`.h5`) codec, unified format converter, and optional bidirectional Google Drive / OneDrive OAuth 2.0 sync.
- **Four-Locale Internationalization**: Complete 100% key parity across English (`en`), 繁體中文 (`zh-TW`), 简体中文 (`zh-CN`), and 日本語 (`ja`).
- **Cross-OS Packaging & Distribution**:
  - Unified `LABFLOW_DATA_DIR` portable data directory and `PORT=0` / `LABFLOW_AUTO_PORT=1` (`LABFLOW_READY_URL`) support.
  - Standalone backend bundler (`scripts/build-release.mjs`) and Web Portable ZIP (`Start-LabFlow.bat`, `Start-LabFlow.command`, `start-labflow.sh`).
  - Electron desktop packaging (`electron/main.cjs`, `electron-builder.yml`) for Windows (`Setup.exe`, `Portable.exe`), macOS (`arm64`/`x64` `.dmg` & `-Portable.zip`), and Linux (`.deb`, `.AppImage`).
  - Production multi-stage `Dockerfile` and `docker-compose.yml`.
- **Standard CI/CD & Open-Source Governance**:
  - `.github/workflows/ci.yml` (type-check, 49 unit/privacy/trademark tests, portable build, Playwright E2E, Docker build check).
  - `.github/workflows/release.yml` (multi-OS desktop installers/portables, Web Portable ZIP, GHCR Docker image publishing, `SHA256SUMS.txt`, automatic categorized Release Notes).
  - `.github/workflows/docs.yml` + `scripts/generate-docs.mjs` (automated GitHub Pages bilingual documentation site).
  - Standard `LICENSE` (GPL-3.0), `CONTRIBUTING.md`, `SECURITY.md`, Dependabot, and Issue/PR templates.
