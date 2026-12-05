# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `1.0.x` | Yes |
| `< 1.0.0` | No |

## Built-In Security Architecture

LabFlow is designed as a **local-first scientific workstation** with defense-in-depth protections across its web server, file manager, external lookups, and desktop shell:

1. **Encrypted Credential Vault (`AES-256-GCM`)**:
   - Optional third-party API keys (e.g., AI providers, Materials Project, PubChem/ChemSpider, OAuth tokens) are stored exclusively on the backend inside an AES-256-GCM encrypted vault (`data/vault/`) protected by a user-supplied secret (`LABFLOW_VAULT_SECRET`), and are excluded from Git via `.gitignore`.
   - Raw credentials are never exposed in client-side source code or static bundles.
2. **Strict Workspace Path Confinement**:
   - All Workspace File Manager (`server/workspaceFsService.ts`) and VFS operations canonicalize paths with `path.resolve` and enforce strict boundary checks against the configured workspace root (`LABFLOW_DATA_DIR/workspace` or `./data/workspace`), rejecting `..` traversal and unauthorized filesystem access.
3. **SSRF & Outbound URL Guards**:
   - Backend scientific lookup and proxy routes validate outbound URLs against strict allowlists and reject private loopback / link-local / metadata IP ranges to prevent Server-Side Request Forgery (SSRF).
4. **Desktop Shell Isolation (`electron/main.cjs`)**:
   - The Electron desktop window runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `webSecurity: true`.
   - The local backend binds exclusively to `127.0.0.1` on an ephemeral free port (`PORT=0`).
   - External navigation requests are restricted strictly to `http://` and `https://` URLs before delegating to the OS default browser.

## Reporting a Vulnerability

If you discover a security vulnerability, **please do not open a public GitHub Issue**.

Instead, please report it privately via **GitHub Security Advisories** (**Security → Advisories → Report a vulnerability**) on this repository. Include:
- Affected version and distribution (Installer / Portable / Web Portable / Docker / Source).
- Minimal steps to reproduce or proof-of-concept details.
- Potential impact and any suggested remediation.

We aim to acknowledge reports within **72 hours** and coordinate a fix and disclosure timeline promptly.
