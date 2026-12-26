import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { AudioLines, Hand, Menu, MessageSquare, Mic, MicOff, Moon, Network, Shield, ShieldCheck, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { ApprovalBell } from './ApprovalBell';
import { Sidebar } from './Sidebar/Sidebar';
import { SystemPulse } from './SystemPulse';
import { useAppStore } from '../lib/store';
import { authHeaders, checkHealth, getBase, synthesizeSpeech } from '../lib/api';

type RecogInstance = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function Layout() {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const [apiReachable, setApiReachable] = useState<boolean | null>(null);
  const [oledDark, setOledDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhiyami.oled') === '1';
    } catch {
      return false;
    }
  });
  const [voiceActive, setVoiceActive] = useState(false);
  const recogRef = useRef<RecogInstance | null>(null);
  const voiceActiveRef = useRef(false);

  const navigate = useNavigate();
  const location = useLocation();
  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    const check = () => checkHealth().then(setApiReachable);
    check();
    const interval = setInterval(check, 30000);
    const onFocus = () => check();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('oled', Boolean(isDark && oledDark));
  }, [isDark, oledDark]);

  const cycleTheme = useCallback(() => {
    if (!isDark) {
      setOledDark(false);
      try { localStorage.setItem('dhiyami.oled', '0'); } catch { /* ignore */ }
      updateSettings({ theme: 'dark' });
    } else if (!oledDark) {
      setOledDark(true);
      try { localStorage.setItem('dhiyami.oled', '1'); } catch { /* ignore */ }
    } else {
      setOledDark(false);
      try { localStorage.setItem('dhiyami.oled', '0'); } catch { /* ignore */ }
      updateSettings({ theme: 'light' });
    }
  }, [isDark, oledDark, updateSettings]);

  const runVoicePhrase = useCallback(
    async (rawTranscript: string) => {
      const wakeRe = /\b(dhiyami|diyami|dhiami|dhyami)\b/i;
      if (!wakeRe.test(rawTranscript)) return;
      const cmd = rawTranscript.replace(/^.*?\b(dhiyami|diyami|dhiami|dhyami)\b[,.\s]*/i, '').trim();
      const low = cmd.toLowerCase();
      if (!cmd) {
        navigate('/dhiyami?handsfree=1');
        return;
      }
      if (/open (chat|home)/.test(low)) return navigate('/');
      if (/open (voice|hud|dhiyami)/.test(low)) return navigate('/dhiyami?handsfree=1');
      if (/open (unified|studio|pentest|startup)/.test(low)) return navigate('/unified');
      if (/open (gestures?|hand)/.test(low)) return navigate('/gestures');
      if (/open (auth|biometric|security)/.test(low)) return navigate('/auth');
      if (/open (ops|operations)/.test(low)) return navigate('/ops');
      if (/open (agents|swarm)/.test(low)) return navigate('/agents');
      if (/open settings/.test(low)) return navigate('/settings');
      if (/dark mode|night mode/.test(low)) {
        updateSettings({ theme: 'dark' });
        toast.success('Dark mode enabled');
        return;
      }
      if (/oled mode|pure black/.test(low)) {
        updateSettings({ theme: 'dark' });
        setOledDark(true);
        try { localStorage.setItem('dhiyami.oled', '1'); } catch { /* ignore */ }
        toast.success('OLED High-Contrast Dark enabled');
        return;
      }
      if (/light mode|day mode/.test(low)) {
        updateSettings({ theme: 'light' });
        setOledDark(false);
        toast.success('Light mode enabled');
        return;
      }
      try {
        const res = await fetch(`${getBase()}/v1/chat/completions`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ messages: [{ role: 'user', content: cmd }], stream: false }),
        });
        const data = await res.json();
        const reply = String(data?.choices?.[0]?.message?.content || '').trim();
        if (reply) {
          toast.message('Dhiyami', { description: reply.slice(0, 160) });
          const audio = await synthesizeSpeech(reply).catch(() => null);
          if (audio) {
            const url = URL.createObjectURL(audio);
            const player = new Audio(url);
            player.onended = () => URL.revokeObjectURL(url);
            void player.play().catch(() => URL.revokeObjectURL(url));
          }
        }
      } catch {
        toast.error('Voice command failed to reach Dhiyami backend');
      }
    },
    [navigate, updateSettings],
  );

  const toggleGlobalVoice = useCallback(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => RecogInstance;
      webkitSpeechRecognition?: new () => RecogInstance;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      navigate('/dhiyami?handsfree=1');
      return;
    }
    if (voiceActiveRef.current) {
      voiceActiveRef.current = false;
      setVoiceActive(false);
      try { recogRef.current?.stop(); } catch { /* ignore */ }
      recogRef.current = null;
      return;
    }
    const r = new SR();
    r.continuous = true;
    r.interimResults = false;
    r.lang = 'en-IN';
    r.onresult = (ev) => {
      const last = ev.results[ev.results.length - 1];
      if (last?.isFinal) {
        const txt = String(last[0]?.transcript || '').trim();
        if (txt) void runVoicePhrase(txt);
      }
    };
    r.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        voiceActiveRef.current = false;
        setVoiceActive(false);
        toast.error('Microphone permission denied for global voice wake');
      }
    };
    r.onend = () => {
      if (voiceActiveRef.current) {
        try { r.start(); } catch { /* ignore */ }
      }
    };
    recogRef.current = r;
    voiceActiveRef.current = true;
    setVoiceActive(true);
    r.start();
    toast.success('Say "Dhiyami ..." for hands-free navigation & commands');
  }, [navigate, runVoicePhrase]);

  useEffect(() => () => {
    voiceActiveRef.current = false;
    try { recogRef.current?.stop(); } catch { /* ignore */ }
  }, []);

  const mobileTabs = [
    { path: '/', label: 'Chat', icon: MessageSquare },
    { path: '/dhiyami', label: 'Voice', icon: AudioLines },
    { path: '/unified', label: 'Studio', icon: Network },
    { path: '/gestures', label: 'Gestures', icon: Hand },
    { path: '/auth', label: 'Auth', icon: ShieldCheck },
  ];

  return (
    <div className="flex flex-col h-full w-full overflow-hidden relative" style={{ paddingTop: '3px' }}>
      <div className="hud-backdrop" aria-hidden="true" />
      <SystemPulse apiReachable={apiReachable} />
      <ApprovalBell />

      {/* Sleek responsive top bar (hands-free voice launcher, dark/OLED mode toggle & mobile drawer) */}
      <header
        className="flex items-center justify-between gap-2 px-3 py-2 shrink-0 z-20 border-b"
        style={{
          background: 'var(--color-sidebar)',
          borderColor: 'var(--color-border)',
          backdropFilter: 'blur(16px)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={toggleSidebar}
            className="p-2 rounded-lg transition-colors cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
            style={{ color: 'var(--color-text-secondary)' }}
            aria-label="Toggle navigation sidebar"
            title="Toggle sidebar"
          >
            <Menu size={18} />
          </button>
          <span className="font-semibold text-sm tracking-wide truncate" style={{ color: 'var(--color-text)' }}>
            Dhiyami Studio
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            onClick={() => navigate('/unified')}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer"
            style={{
              borderColor: 'var(--color-border)',
              color: 'var(--color-text-secondary)',
            }}
            title="Open Unified AI/ML & Security Studio"
          >
            <Shield size={13} />
            <span>Startup &amp; Sec</span>
          </button>
          <button
            onClick={toggleGlobalVoice}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer min-h-[36px]"
            style={{
              background: voiceActive ? 'rgba(16, 185, 129, 0.16)' : 'transparent',
              borderColor: voiceActive ? 'rgba(16, 185, 129, 0.55)' : 'var(--color-border)',
              color: voiceActive ? '#34d399' : 'var(--color-text-secondary)',
            }}
            aria-pressed={voiceActive}
            title={voiceActive ? 'Stop Global Hands-Free Listener' : 'Enable Global "Dhiyami ..." Voice Wake'}
          >
            {voiceActive ? <Mic size={13} /> : <MicOff size={13} />}
            <span className="hidden md:inline">{voiceActive ? 'Listening' : 'Voice Wake'}</span>
          </button>
          <button
            onClick={() => navigate('/dhiyami?handsfree=1')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer min-h-[36px]"
            style={{
              background: 'var(--color-accent-subtle)',
              borderColor: 'color-mix(in srgb, var(--color-accent) 45%, transparent)',
              color: 'var(--color-accent)',
            }}
            title="Launch Hands-Free Voice HUD"
          >
            <AudioLines size={13} />
            <span>Hands-Free HUD</span>
          </button>
          <button
            onClick={cycleTheme}
            className="p-2 rounded-lg border transition-colors cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
            style={{
              borderColor: 'var(--color-border)',
              color: isDark && oledDark ? 'var(--color-accent)' : 'var(--color-text-secondary)',
            }}
            aria-label={!isDark ? 'Switch to Dark mode' : !oledDark ? 'Switch to OLED Pure-Black Dark mode' : 'Switch to Light mode'}
            title={!isDark ? 'Dark mode' : !oledDark ? 'OLED Pure-Black mode' : 'Light mode'}
          >
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      {/* Health check banner */}
      {apiReachable === false && (
        <div
          className="flex items-center gap-3 px-4 py-2 text-sm shrink-0"
          style={{
            background: 'color-mix(in srgb, var(--color-error) 8%, transparent)',
            borderBottom: '1px solid color-mix(in srgb, var(--color-error) 15%, transparent)',
            color: 'var(--color-text)',
          }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ background: 'var(--color-error)' }}
          />
          <span>Cannot reach Dhiyami backend</span>
          <button
            onClick={() => navigate('/settings')}
            className="text-sm underline cursor-pointer ml-auto shrink-0"
            style={{ color: 'var(--color-accent)' }}
          >
            Change URL
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0 relative z-10">
        <Sidebar />
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-20 bg-black/40 md:hidden"
            onClick={() => useAppStore.getState().setSidebarOpen(false)}
          />
        )}
        <main className="flex-1 flex flex-col min-w-0 h-full relative overflow-hidden" style={{ background: 'transparent' }}>
          <div className="flex-1 flex flex-col min-w-0 min-h-0 relative z-[2]">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Cross-platform mobile bottom navigation bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="md:hidden flex items-center justify-around border-t shrink-0 z-20 px-1 py-1.5"
        style={{
          background: 'var(--color-sidebar)',
          borderColor: 'var(--color-border)',
          backdropFilter: 'blur(16px)',
          paddingBottom: 'max(0.35rem, env(safe-area-inset-bottom))',
        }}
      >
        {mobileTabs.map(({ path, label, icon: Icon }) => {
          const active = location.pathname === path;
          return (
            <button
              key={path}
              type="button"
              onClick={() => navigate(path)}
              className="flex flex-col items-center justify-center gap-0.5 px-2.5 py-1 rounded-lg text-[10px] font-medium min-h-[40px] min-w-[54px] transition-colors cursor-pointer"
              style={{
                color: active ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                background: active ? 'var(--color-accent-subtle)' : 'transparent',
              }}
            >
              <Icon size={16} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
