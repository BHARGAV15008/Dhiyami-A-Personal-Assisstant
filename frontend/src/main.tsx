// Must stay the first import: fills in crypto.randomUUID before any module uses it.
import './lib/polyfills';
import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ErrorBoundary } from './components/ErrorBoundary';
import { initApiBase } from './lib/api';
import { onPhone } from './lib/phone';
import { initAnalytics } from './lib/analytics';
import { installConsoleCapture } from './lib/errorReport';
import './index.css';

installConsoleCapture();

const App = lazy(() => import('./App'));
const DhiyamiPage = lazy(() => import('./pages/DhiyamiPage').then((m) => ({ default: m.DhiyamiPage })));

function applyTheme() {
  try {
    const raw = localStorage.getItem('dhiyami-settings');
    const settings = raw ? JSON.parse(raw) : {};
    const pref = settings.theme || 'dark';
    const isDark = pref === 'dark' || (pref === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('light', !isDark);
  } catch {
    document.documentElement.classList.add('dark');
  }
}

applyTheme();

// Fetch the API base URL from the Tauri backend before rendering.
// This ensures DHIYAMI_PORT is defined in one place (the Rust backend).
// In non-Tauri environments this is a no-op.
initApiBase().finally(() => {
  // Kick off analytics init in the background — it's never awaited so
  // a slow/failed identity fetch never delays UI render.
  void initAnalytics();

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <BrowserRouter>
          <Suspense
            fallback={
              <div className="flex h-screen w-screen items-center justify-center bg-[#060911] text-slate-300 text-sm">
                <span className="animate-pulse tracking-wide">Loading Dhiyami…</span>
              </div>
            }
          >
            {/* The Android app is the dhiyami HUD only: no desktop setup, dashboard or updater. */}
            {onPhone() ? <DhiyamiPage /> : <App />}
          </Suspense>
        </BrowserRouter>
      </ErrorBoundary>
    </StrictMode>,
  );
});
