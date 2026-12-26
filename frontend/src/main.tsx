// Must stay the first import: fills in crypto.randomUUID before any module uses it.
import './lib/polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ErrorBoundary } from './components/ErrorBoundary';
import App from './App';
import { DhiyamiPage } from './pages/DhiyamiPage';
import { initApiBase } from './lib/api';
import { onPhone } from './lib/phone';
import { initAnalytics } from './lib/analytics';
import './index.css';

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
          {/* The Android app is the dhiyami HUD only: no desktop setup, dashboard or updater. */}
          {onPhone() ? <DhiyamiPage /> : <App />}
        </BrowserRouter>
      </ErrorBoundary>
    </StrictMode>,
  );
});
