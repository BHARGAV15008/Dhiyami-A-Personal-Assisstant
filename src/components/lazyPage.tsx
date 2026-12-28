import { useEffect, useState, type ComponentType } from 'react';
import { useLocation } from 'react-router';

const RELOADED_KEY = 'dhiyami-reloaded';

/**
 * Reload once if a dynamic route chunk fails because a newer build was deployed.
 */
async function reloadIfUpdated(stillHere: () => boolean): Promise<void> {
  if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY)) < 10_000) return;
  const up = await fetch('/index.html', { cache: 'no-store' }).then((r) => r.ok, () => false);
  if (!up || !stillHere()) return;
  sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  window.location.reload();
}

function PageSkeleton() {
  return (
    <div
      className="flex-1 p-6 md:p-8 max-w-6xl w-full mx-auto space-y-5 animate-pulse"
      aria-label="Loading page"
    >
      <div className="rounded-2xl h-28" style={{ background: 'var(--color-bg-secondary)' }} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl h-20" style={{ background: 'var(--color-bg-secondary)' }} />
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl h-56" style={{ background: 'var(--color-bg-secondary)' }} />
        <div className="rounded-2xl h-56" style={{ background: 'var(--color-bg-secondary)' }} />
      </div>
    </div>
  );
}

export function lazyPage(load: () => Promise<ComponentType>): ComponentType {
  let Cached: ComponentType | null = null;
  return function LazyPage() {
    const [state, setState] = useState<'loading' | 'ready' | 'failed'>(Cached ? 'ready' : 'loading');
    const { key } = useLocation();

    useEffect(() => {
      if (Cached) return;
      let active = true;
      load().then(
        (comp) => {
          Cached = comp;
          if (active) setState('ready');
        },
        (err) => {
          console.error('Page failed to load:', err);
          if (!active) return;
          setState('failed');
          void reloadIfUpdated(() => active);
        },
      );
      return () => {
        active = false;
      };
    }, [key]);

    if (Cached) return <Cached />;
    if (state === 'failed') {
      return (
        <p role="alert" className="m-auto p-8 text-sm text-center" style={{ color: 'var(--color-text-secondary)' }}>
          This page could not be loaded. Refresh or check your connection.
        </p>
      );
    }
    return <PageSkeleton />;
  };
}
