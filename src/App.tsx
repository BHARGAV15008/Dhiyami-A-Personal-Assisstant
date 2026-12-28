import { useEffect, useState, useCallback, useRef } from 'react';
import { Routes, Route } from 'react-router';
import { Layout } from './components/Layout';
import { ChatPage } from './pages/ChatPage';
import { lazyPage } from './components/lazyPage';
import { CommandPalette } from './components/CommandPalette';
import { SetupScreen } from './components/SetupScreen';
import { Toaster } from './components/ui/sonner';
import { useAppStore } from './lib/store';
import { fetchModels, fetchServerInfo, fetchSavings, submitSavings, isTauri } from './lib/api';
import { OptInModal } from './components/OptInModal';
import { UpdateChecker } from './components/Desktop/UpdateChecker';
import { track, hashId } from './lib/analytics';
import { offerAnalyticsChoice } from './lib/analytics-invitation';

const CompanionPage = lazyPage(() => import('./pages/CompanionPage').then((m) => m.CompanionPage));
const SecurityHubPage = lazyPage(() => import('./pages/SecurityHubPage').then((m) => m.SecurityHubPage));
const ProductionHubPage = lazyPage(() => import('./pages/ProductionHubPage').then((m) => m.ProductionHubPage));
const LearningHubPage = lazyPage(() => import('./pages/LearningHubPage').then((m) => m.LearningHubPage));
const DashboardPage = lazyPage(() => import('./pages/DashboardPage').then((m) => m.DashboardPage));
const SettingsPage = lazyPage(() => import('./pages/SettingsPage').then((m) => m.SettingsPage));
const GetStartedPage = lazyPage(() => import('./pages/GetStartedPage').then((m) => m.GetStartedPage));
const AgentsPage = lazyPage(() => import('./pages/AgentsPage').then((m) => m.AgentsPage));
const DataSourcesPage = lazyPage(() => import('./pages/DataSourcesPage').then((m) => m.DataSourcesPage));
const LogsPage = lazyPage(() => import('./pages/LogsPage').then((m) => m.LogsPage));
const OperationsPage = lazyPage(() => import('./pages/OperationsPage').then((m) => m.OperationsPage));
const UnifiedStudioPage = lazyPage(() => import('./pages/UnifiedStudioPage').then((m) => m.UnifiedStudioPage));
const GesturesPage = lazyPage(() => import('./pages/GesturesPage').then((m) => m.GesturesPage));
const BiometricAuthPage = lazyPage(() => import('./pages/BiometricAuthPage').then((m) => m.default));
const HandBackgroundPage = lazyPage(() => import('./pages/HandBackgroundPage').then((m) => m.HandBackgroundPage));
const DhiyamiPage = lazyPage(() => import('./pages/DhiyamiPage').then((m) => m.DhiyamiPage));

export default function App() {
  const [setupDone, setSetupDone] = useState(!isTauri());
  const handleSetupReady = useCallback(() => {
    setSetupDone(true);
    // Only fire once per install — guard against setup screen re-appearing
    // on reinstalls or dev reloads.
    if (!localStorage.getItem('dhiyami-setup-completed')) {
      localStorage.setItem('dhiyami-setup-completed', '1');
      track('setup_completed', { preset: 'default' });
    }
  }, []);
  const prevModelRef = useRef<string>('');
  const setModels = useAppStore((s) => s.setModels);
  const setModelsLoading = useAppStore((s) => s.setModelsLoading);
  const selectedModel = useAppStore((s) => s.selectedModel);
  const setServerInfo = useAppStore((s) => s.setServerInfo);
  const setSavings = useAppStore((s) => s.setSavings);
  const settings = useAppStore((s) => s.settings);
  const commandPaletteOpen = useAppStore((s) => s.commandPaletteOpen);
  const setCommandPaletteOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const optInEnabled = useAppStore((s) => s.optInEnabled);
  const optInDisplayName = useAppStore((s) => s.optInDisplayName);
  const optInEmail = useAppStore((s) => s.optInEmail);
  const optInAnonId = useAppStore((s) => s.optInAnonId);
  const optInModalSeen = useAppStore((s) => s.optInModalSeen);
  const optInModalOpen = useAppStore((s) => s.optInModalOpen);
  const setOptInModalOpen = useAppStore((s) => s.setOptInModalOpen);
  const markOptInModalSeen = useAppStore((s) => s.markOptInModalSeen);
  const savings = useAppStore((s) => s.savings);

  // Apply theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    if (settings.theme === 'dark') root.classList.add('dark');
    else if (settings.theme === 'light') root.classList.add('light');
  }, [settings.theme]);

  // Sync overlay conversations into the main app
  const importOverlay = useAppStore((s) => s.importOverlayConversation);
  useEffect(() => {
    if (!isTauri()) return;
    importOverlay();
    const interval = setInterval(importOverlay, 5000);
    return () => clearInterval(interval);
  }, [importOverlay]);

  // Wait for desktop setup so a startup request cannot clear the models
  // SetupScreen loaded before handing off to chat.
  useEffect(() => {
    if (!setupDone) return;
    let cancelled = false;
    setModelsLoading(true);
    fetchModels()
      .then((m) => {
        if (!cancelled) setModels(m);
      })
      .catch(async () => {
        if (!isTauri()) return;
        // Fallback probe directly to 127.0.0.1:8000 if configured/relative URL fails
        try {
          const r = await fetch('http://127.0.0.1:8000/v1/models');
          if (r.ok) {
            const j = await r.json();
            if (!cancelled && Array.isArray(j?.data) && j.data.length > 0) setModels(j.data);
          }
        } catch {
          /* preserve existing models */
        }
      })
      .finally(() => {
        if (!cancelled) setModelsLoading(false);
      });
    return () => { cancelled = true; };
  }, [setupDone, setModels, setModelsLoading]);

  // Fetch server info
  useEffect(() => {
    if (!setupDone) return;
    fetchServerInfo().then(setServerInfo).catch(() => { });
  }, [setupDone, setServerInfo]);

  // Poll savings and optionally share to Supabase
  useEffect(() => {
    const refresh = () =>
      fetchSavings()
        .then((data) => {
          setSavings(data);
          if (optInEnabled && optInDisplayName && data) {
            const claudeEntry = data.per_provider.find(
              (p) => p.provider === 'claude-fable-5',
            );
            const dollarSavings = claudeEntry ? claudeEntry.total_cost : 0;
            const energySaved = data.per_provider.reduce(
              (sum, p) => sum + (p.energy_wh || 0),
              0,
            );
            const flopsSaved = data.per_provider.reduce(
              (sum, p) => sum + (p.flops || 0),
              0,
            );
            submitSavings({
              anon_id: optInAnonId,
              display_name: optInDisplayName,
              email: optInEmail,
              total_calls: data.total_calls,
              total_tokens: data.total_tokens,
              dollar_savings: dollarSavings,
              energy_wh_saved: energySaved,
              flops_saved: flopsSaved,
              token_counting_version: data.token_counting_version ?? 1,
            });
          }
        })
        .catch(() => { });
    refresh();
    const interval = setInterval(refresh, 30000);
    return () => clearInterval(interval);
  }, [optInEnabled, optInDisplayName, optInEmail, optInAnonId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wait for desktop setup before fetching identity or marking the dialog seen.
  useEffect(() => offerAnalyticsChoice({
    ready: setupDone,
    sharingModalSeen: optInModalSeen,
    open: () => setOptInModalOpen(true),
    markSharingModalSeen: markOptInModalSeen,
  }), [setupDone, optInModalSeen, setOptInModalOpen, markOptInModalSeen]);

  // Fire model_changed when the user switches models. First mount is
  // not a "change" — only emit when both prev and current are real and
  // differ.
  useEffect(() => {
    const prev = prevModelRef.current;
    const curr = selectedModel || '';
    prevModelRef.current = curr;
    if (!prev || !curr || prev === curr) return;
    void (async () => {
      const [fromHash, toHash] = await Promise.all([
        hashId(prev),
        hashId(curr),
      ]);
      track('model_changed', {
        from_model_hash: fromHash,
        to_model_hash: toHash,
      });
    })();
  }, [selectedModel]);

  // app_opened — one-shot per app launch, fires after analytics has had
  // a chance to initialize. platform + version are super-properties
  // registered in analytics.ts initAnalytics, so no per-call props needed.
  useEffect(() => {
    const t = setTimeout(() => {
      track('app_opened', {});
    }, 500);
    return () => clearTimeout(t);
  }, []);

  const toggleSystemPanel = useAppStore((s) => s.toggleSystemPanel);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'i') {
        e.preventDefault();
        toggleSystemPanel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen, toggleSystemPanel]);


  // Inner zoomable-element focal zoom triggered by hand gestures (`dhiyami-gesture-zoom`):
  // Zooms ONLY the zoomable canvas/image/diagram/SVG under the pointer (never the whole browser tab/#root).
  useEffect(() => {
    const scales = new WeakMap<HTMLElement, number>();
    const onGestureZoom = (ev: Event) => {
      if (ev.defaultPrevented) return;
      const detail = (ev as CustomEvent<{ action?: string; originX?: number; originY?: number }>).detail || {};
      const act = detail.action || '';
      if (!['zoom_in', 'pinch_out', 'zoom_out', 'pinch_in', 'zoom_reset'].includes(act)) return;

      const ox = Math.max(0, Math.min(1, Number(detail.originX ?? 0.5)));
      const oy = Math.max(0, Math.min(1, Number(detail.originY ?? 0.5)));
      const cx = Math.round(ox * window.innerWidth);
      const cy = Math.round(oy * window.innerHeight);

      let el = document.elementFromPoint(cx, cy) as HTMLElement | null;
      let zoomable: HTMLElement | null = null;
      let steps = 0;
      while (el && el !== document.body && el.id !== 'root' && steps < 6) {
        const tag = el.tagName.toLowerCase();
        const rect = el.getBoundingClientRect();
        const isLargeVisual = rect.width >= 100 && rect.height >= 80;
        if (
          el.hasAttribute('data-zoomable') ||
          (isLargeVisual && (tag === 'canvas' || tag === 'img' || tag === 'video' || tag === 'svg'))
        ) {
          zoomable = el;
          break;
        }
        el = el.parentElement;
        steps += 1;
      }
      if (!zoomable) return;

      // 1. Give native/React wheel listeners on that element first dibs (3D scenes, charts, maps)
      const deltaY = act === 'zoom_in' || act === 'pinch_out' ? -160 : act === 'zoom_out' || act === 'pinch_in' ? 160 : 0;
      if (deltaY !== 0) {
        const wheelEv = new WheelEvent('wheel', {
          deltaY,
          clientX: cx,
          clientY: cy,
          bubbles: true,
          cancelable: true,
        });
        const unhandled = zoomable.dispatchEvent(wheelEv);
        if (!unhandled) {
          ev.preventDefault();
          return;
        }
      }

      // 2. Fallback for static <img>/<svg> elements: scale ONLY that inner element around the cursor point
      const prev = scales.get(zoomable) ?? 1.0;
      const next =
        act === 'zoom_reset'
          ? 1.0
          : act === 'zoom_in' || act === 'pinch_out'
            ? Math.min(3.5, Number((prev + 0.25).toFixed(2)))
            : Math.max(1.0, Number((prev - 0.25).toFixed(2)));
      scales.set(zoomable, next);
      const r = zoomable.getBoundingClientRect();
      const relX = r.width > 0 ? Math.max(0, Math.min(100, ((cx - r.left) / r.width) * 100)) : 50;
      const relY = r.height > 0 ? Math.max(0, Math.min(100, ((cy - r.top) / r.height) * 100)) : 50;
      zoomable.style.transition = 'transform 160ms ease-out';
      zoomable.style.transformOrigin = `${relX.toFixed(1)}% ${relY.toFixed(1)}%`;
      zoomable.style.transform = next === 1 ? '' : `scale(${next})`;
      ev.preventDefault();
    };
    window.addEventListener('dhiyami-gesture-zoom', onGestureZoom);
    return () => {
      window.removeEventListener('dhiyami-gesture-zoom', onGestureZoom);
    };
  }, []);

  if (!setupDone) {
    return <SetupScreen onReady={handleSetupReady} />;
  }

  return (
    <>
      <UpdateChecker />
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<ChatPage />} />
          <Route path="companion" element={<CompanionPage />} />
          <Route path="security-hub" element={<SecurityHubPage />} />
          <Route path="production" element={<ProductionHubPage />} />
          <Route path="learning" element={<LearningHubPage />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="ops" element={<OperationsPage />} />
          <Route path="unified" element={<UnifiedStudioPage />} />
          <Route path="gestures" element={<GesturesPage />} />
          <Route path="auth" element={<BiometricAuthPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="get-started" element={<GetStartedPage />} />
          <Route path="data-sources" element={<DataSourcesPage />} />
          <Route path="agents" element={<AgentsPage />} />
          <Route path="logs" element={<LogsPage />} />
        </Route>
        {/* Full-screen, outside the sidebar layout. */}
        <Route path="dhiyami" element={<DhiyamiPage />} />
        <Route path="hand-bg" element={<HandBackgroundPage />} />
      </Routes>
      <Toaster position="bottom-right" />
      {commandPaletteOpen && <CommandPalette />}
      {optInModalOpen && (
        <OptInModal onClose={() => setOptInModalOpen(false)} />
      )}
    </>
  );
}
