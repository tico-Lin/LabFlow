# Contributing to LabFlow

Thank you for your interest in contributing to **LabFlow**! We welcome bug reports, scientific engine improvements, new instrument file decoders, translations, and documentation enhancements.

## Development Setup

### Prerequisites
- **Node.js** >= 20 (Node 22 LTS recommended)
- **npm** >= 10

### Clone & Run Locally
```bash
git clone https://github.com/tico-Lin/LabFlow.git
cd LabFlow
npm install
cp .env.example .env
npm run dev
```
Open [http://localhost:3000](http://localhost:3000). All core scientific engines, local workspace persistence, and synthetic reference datasets work without any external API keys.

## Branching & Commit Conventions

1. Create a descriptive feature or fix branch from `main`:
   - `feat/<short-topic>` (e.g., `feat/cif-spacegroup-parser`)
   - `fix/<short-topic>` (e.g., `fix/xps-shirley-edge-case`)
   - `docs/<short-topic>`
2. Use Conventional Commit prefixes where possible (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `ci:`, `chore:`).
3. Keep pull requests focused and atomic.

## Required Quality Gates

Every pull request runs automatically through `.github/workflows/ci.yml` and must satisfy all of the following before merging:

1. **TypeScript Type Check**:
   ```bash
   npm run lint
   ```
2. **Unit, i18n & Release-Audit Suite** (49+ tests):
   ```bash
   npm run test:unit
   ```
   - Pure analytical and file-format logic should live in `src/engines/` with deterministic `node:test` coverage in `src/engines/engines.test.ts`.
3. **Production & Web Portable Build**:
   ```bash
   npm run build
   npm run build:portable-web
   ```
4. **Browser End-to-End Tests** (for UI or API route changes):
   ```bash
   npm run test:e2e
   ```

## Internationalization (4-Locale Parity)

LabFlow supports **English (`en`)**, **Traditional Chinese (`zh-TW`)**, **Simplified Chinese (`zh-CN`)**, and **Japanese (`ja`)**.
- Whenever you add or modify a UI translation key in `src/i18n/locales/en.ts`, you **must** add the matching key to `zh-TW.ts`, `zh-CN.ts`, and `ja.ts`.
- Key parity is automatically enforced by `src/i18n/i18n.test.ts`.

## Open-Source Privacy & Neutrality Standards

- **No Private Experimental Data**: Never commit unpublished instrument files, personal names, institutional/lab identifiers, `.env` files, or vault secrets. Use mathematically generated synthetic reference datasets in unit tests and examples.
- **No Competitor Trademarks**: Keep all UI labels, file format descriptions, and documentation neutral and free of proprietary third-party commercial product trademarks.

## License

By contributing to LabFlow, you agree that your contributions will be licensed under the **GNU General Public License v3.0 or later (`GPL-3.0-or-later`)** as specified in [`LICENSE`](./LICENSE).
