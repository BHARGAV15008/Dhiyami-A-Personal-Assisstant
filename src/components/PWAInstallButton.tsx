import { Download, Share, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;
  if (!canInstall && !isIOS) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          if (canInstall) {
            void promptInstall();
          } else {
            setShowIOSGuide((v) => !v);
          }
        }}
        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-cyan-700 transition-colors hover:bg-cyan-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 dark:text-cyan-400 dark:hover:bg-cyan-950/50"
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate whitespace-nowrap">Install app</span>
      </button>

      {showIOSGuide && isIOS && (
        <div className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
          <div className="flex items-center justify-between gap-2 font-medium">
            <span className="inline-flex items-center gap-1">
              <Share className="h-3 w-3" aria-hidden="true" />
              Add to Home Screen
            </span>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Close
            </button>
          </div>
          <p className="mt-1 text-slate-600 dark:text-slate-300">
            Tap Share in Safari, then choose &ldquo;Add to Home Screen&rdquo; to launch Dhiyami fullscreen.
          </p>
        </div>
      )}
    </div>
  );
}

export function OfflineIndicator() {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (online) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-[90] flex -translate-x-1/2 items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 shadow-sm dark:border-amber-800 dark:bg-amber-950/90 dark:text-amber-200"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>You are offline — showing cached workspace</span>
    </div>
  );
}
