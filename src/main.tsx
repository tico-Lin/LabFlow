import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { I18nProvider } from './i18n/I18nContext';
import './index.css';

const CHUNK_RELOAD_GUARD_KEY = 'labflow.module_reload_guard';

function isRecoverableModuleError(error: Error): boolean {
  const msg = `${error.name}: ${error.message}`;
  return /Invalid hook call|reading 'useState'|reading 'useEffect'|reading 'useContext'|Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError/i.test(
    msg
  );
}

interface BoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  BoundaryState
> {
  state: BoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { hasError: true, errorMessage: error?.message || 'Unexpected runtime error' };
  }

  componentDidCatch(error: Error): void {
    if (isRecoverableModuleError(error)) {
      try {
        const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || '0');
        if (Date.now() - lastReload > 10_000) {
          sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
          window.location.reload();
          return;
        }
      } catch {
        // Ignore storage restrictions and fall back to manual reload UI
      }
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <div className="w-full max-w-md border border-slate-300 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900">
            <h1 className="text-base font-semibold">Application recovery required</h1>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
            >
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

if ('serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => Promise.all(registrations.map((reg) => reg.unregister())))
      .catch(() => undefined);
    if (typeof caches !== 'undefined') {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => undefined);
    }
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Non-fatal in preview or restricted contexts
      });
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <I18nProvider>
      <App />
    </I18nProvider>
  </AppErrorBoundary>
);
