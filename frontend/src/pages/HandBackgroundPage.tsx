import { useEffect } from 'react';
import { HandGestureController } from '../components/HandGestureController';
import { authHeaders } from '../lib/api';
import { hub } from '../lib/phone';

/**
 * Dedicated minimal always-on-top popup window (/hand-bg) so webcam + MediaPipe
 * hand tracking never gets throttled when switching tabs or focusing other OS apps.
 */
export function HandBackgroundPage() {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Dhiyami Background Hand';
    let stopped = false;

    const pinWindow = async () => {
      try {
        const r = await fetch(`${hub()}/v1/ops/hand-gesture/execute`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ action: 'pin_background_hand_window', params: {} }),
        });
        const d = (await r.json().catch(() => ({}))) as { ok?: boolean };
        return Boolean(d.ok);
      } catch {
        return false;
      }
    };

    // Retry pinning a few times so Sway catches the updated window title reliably on FireDragon/Firefox/Chrome
    const timers: number[] = [];
    void pinWindow().then((ok) => {
      if (!ok && !stopped) {
        timers.push(window.setTimeout(() => void pinWindow(), 220));
        timers.push(window.setTimeout(() => void pinWindow(), 750));
        timers.push(window.setTimeout(() => void pinWindow(), 1600));
      }
    });

    return () => {
      stopped = true;
      timers.forEach((t) => clearTimeout(t));
      document.title = prevTitle;
    };
  }, []);

  const broadcastSync = (type: string) => {
    try {
      const ch = new BroadcastChannel('dhiyami-gesture-sync');
      ch.postMessage({ type, ts: Date.now() });
      ch.close();
    } catch {
      /* BroadcastChannel optional */
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-1">
      <HandGestureController
        accent="#22d3ee"
        initialCompact
        initialAirMouse
        isBackgroundWindow
        onClose={() => window.close()}
        onToggleNodes={() => broadcastSync('toggle_nodes')}
      />
    </div>
  );
}
