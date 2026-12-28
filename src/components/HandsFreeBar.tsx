import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  Mic,
  MicOff,
  Sun,
  Moon,
  Heart,
  Download,
  WifiOff,
  PanelLeft,
  MessageSquare,
  AudioLines,
  Network,
  Menu,
  X,
  Share,
  VolumeX,
} from 'lucide-react';
import {
  COMPANION_PERSONAS,
  getPersona,
  loadCompanionPrefs,
  saveCompanionPrefs,
  speakWithCompanionVoice,
  stopCompanionVoice,
  subscribeCompanionPrefs,
  type CompanionPreferences,
  type PersonaId,
} from '../lib/companion';
import { extractWakeCommand } from '../lib/handsFree';
import { tryInstantCommand } from '../lib/instantCommands';
import { useAppStore } from '../lib/store';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';

interface SpeechRecognitionResultItem {
  transcript: string;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: SpeechRecognitionResultItem }>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function HandsFreeBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const [prefs, setPrefs] = useState<CompanionPreferences>(() => loadCompanionPrefs());
  const [personaOpen, setPersonaOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceToast, setVoiceToast] = useState<string | null>(null);
  const [iosModalOpen, setIosModalOpen] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeWantedRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();

  const persona = getPersona(prefs.personaId);
  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const showToast = (msg: string) => {
    setVoiceToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setVoiceToast(null), 4200);
  };

  useEffect(() => {
    return subscribeCompanionPrefs((next) => setPrefs(next));
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setPersonaOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  // Sync hands-free listening loop with prefs.handsFreeEnabled
  useEffect(() => {
    activeWantedRef.current = prefs.handsFreeEnabled;
    if (!prefs.handsFreeEnabled) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          /* ignore */
        }
        recognitionRef.current = null;
      }
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      showToast('Hands-free voice requires a browser with Speech Recognition.');
      saveCompanionPrefs({ handsFreeEnabled: false });
      return;
    }

    let cancelled = false;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';

    rec.onresult = (ev) => {
      let transcript = '';
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        if (res.isFinal) transcript += ' ' + (res[0]?.transcript || '');
      }
      const phrase = transcript.trim();
      if (!phrase) return;

      const currentPersona = getPersona(loadCompanionPrefs().personaId);
      const command = extractWakeCommand(phrase, [currentPersona.name]);
      if (command === null) {
        // Still allow bare instant commands like "dark mode" / "what time is it"
        const direct = tryInstantCommand(phrase, {
          navigate: (path) => navigate(path),
          setTheme: (theme) => updateSettings({ theme }),
        });
        if (direct) {
          showToast(direct.reply);
          speakWithCompanionVoice(direct.reply);
        }
        return;
      }

      if (!command) {
        const ack = `Yes, I'm listening.`;
        showToast(ack);
        speakWithCompanionVoice(ack);
        return;
      }

      const instant = tryInstantCommand(command, {
        navigate: (path) => navigate(path),
        setTheme: (theme) => updateSettings({ theme }),
      });
      if (instant) {
        showToast(instant.reply);
        speakWithCompanionVoice(instant.reply);
      } else {
        showToast(`Heard: "${command}"`);
        navigate('/');
        window.dispatchEvent(new CustomEvent('dhiyami-voice-command', { detail: command }));
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        showToast('Microphone permission denied — allow mic access to use hands-free.');
        activeWantedRef.current = false;
        saveCompanionPrefs({ handsFreeEnabled: false });
      }
    };

    rec.onend = () => {
      if (!cancelled && activeWantedRef.current) {
        window.setTimeout(() => {
          if (!cancelled && activeWantedRef.current) {
            try {
              rec.start();
            } catch {
              /* already started */
            }
          }
        }, 350);
      } else {
        setListening(false);
      }
    };

    try {
      rec.start();
      recognitionRef.current = rec;
      setListening(true);
      showToast(`Hands-free on — say "${persona.name}" or "Hey Dhiyami".`);
    } catch {
      showToast('Could not start microphone listening.');
      saveCompanionPrefs({ handsFreeEnabled: false });
    }

    return () => {
      cancelled = true;
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
      if (recognitionRef.current === rec) recognitionRef.current = null;
    };
  }, [prefs.handsFreeEnabled, navigate, updateSettings, persona.name]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleSelectPersona = (id: PersonaId) => {
    const nextPersona = getPersona(id);
    saveCompanionPrefs({
      personaId: id,
      voiceStyleId: nextPersona.defaultVoiceStyle,
      pitch: nextPersona.defaultPitch,
      rate: nextPersona.defaultRate,
    });
    setPersonaOpen(false);
    showToast(`${nextPersona.name} · ${nextPersona.roleLabel}`);
  };

  const toggleHandsFree = () => {
    const next = !prefs.handsFreeEnabled;
    saveCompanionPrefs({ handsFreeEnabled: next });
    if (!next) {
      stopCompanionVoice();
      showToast('Hands-free paused.');
    }
  };

  const toggleTheme = () => {
    updateSettings({ theme: isDark ? 'light' : 'dark' });
  };

  const mobileTabs = [
    { path: '/', icon: MessageSquare, label: 'Chat' },
    { path: '/companion', icon: Heart, label: 'Companion' },
    { path: '/dhiyami', icon: AudioLines, label: 'Voice' },
    { path: '/unified', icon: Network, label: 'Studio' },
  ];

  return (
    <>
      <header
        className="flex items-center justify-between gap-2 px-3 py-1.5 shrink-0 relative z-20"
        style={{
          background: 'var(--color-sidebar)',
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          borderBottom: '1px solid var(--color-border)',
        }}
      >
        {/* Left: Sidebar toggle (when collapsed) + Active Companion selector */}
        <div className="flex items-center gap-2 min-w-0">
          {!sidebarOpen && (
            <button
              onClick={toggleSidebar}
              aria-label="Open sidebar"
              className="p-1.5 rounded-lg transition-colors cursor-pointer shrink-0"
              style={{ color: 'var(--color-text-secondary)', background: 'var(--color-bg-secondary)' }}
            >
              <PanelLeft size={16} />
            </button>
          )}

          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setPersonaOpen((o) => !o)}
              className="flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-medium transition-all cursor-pointer"
              style={{
                background: `color-mix(in srgb, ${persona.accent} 14%, transparent)`,
                border: `1px solid color-mix(in srgb, ${persona.accent} 35%, transparent)`,
                color: 'var(--color-text)',
              }}
              aria-label="Switch companion persona"
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: persona.accent, boxShadow: `0 0 8px ${persona.accent}` }}
              />
              <span className="truncate max-w-[120px] sm:max-w-none">{persona.name}</span>
              <span className="hidden sm:inline opacity-70">· {persona.roleLabel}</span>
            </button>

            {personaOpen && (
              <div
                className="absolute left-0 mt-2 w-60 rounded-xl p-1.5 shadow-xl z-50"
                style={{
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  backdropFilter: 'blur(20px)',
                }}
              >
                {COMPANION_PERSONAS.map((p) => {
                  const active = p.id === persona.id;
                  return (
                    <button
                      key={p.id}
                      onClick={() => handleSelectPersona(p.id)}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer"
                      style={{
                        background: active
                          ? `color-mix(in srgb, ${p.accent} 16%, transparent)`
                          : 'transparent',
                        color: 'var(--color-text)',
                      }}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: p.accent }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold flex items-center gap-1.5">
                          <span>{p.name}</span>
                          <span className="text-[10px] font-normal opacity-65">{p.roleLabel}</span>
                        </div>
                        <div className="text-[10px] truncate opacity-60">{p.tagline}</div>
                      </div>
                    </button>
                  );
                })}
                <div className="my-1" style={{ borderTop: '1px solid var(--color-border)' }} />
                <button
                  onClick={() => {
                    setPersonaOpen(false);
                    navigate('/companion');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer"
                  style={{ color: 'var(--color-accent)' }}
                >
                  <Heart size={13} />
                  Customize voice &amp; routines
                </button>
              </div>
            )}
          </div>

          {!isOnline && (
            <span
              className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0"
              style={{
                background: 'color-mix(in srgb, var(--color-warning) 18%, transparent)',
                color: 'var(--color-warning)',
              }}
            >
              <WifiOff size={11} />
              <span className="hidden sm:inline">Offline</span>
            </span>
          )}
        </div>

        {/* Center live voice status */}
        {voiceToast && (
          <div
            className="hidden lg:flex items-center gap-2 px-3 py-1 rounded-full text-[11px] max-w-md truncate"
            style={{
              background: 'var(--color-bg-secondary)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text-secondary)',
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ background: listening ? persona.accent : 'var(--color-accent)' }}
            />
            <span className="truncate">{voiceToast}</span>
          </div>
        )}

        {/* Right: Hands-Free, Stop Voice, Install PWA, Dark/Light */}
        <div className="flex items-center gap-1.5 shrink-0">
          {prefs.handsFreeEnabled && (
            <button
              onClick={() => stopCompanionVoice()}
              title="Stop speaking"
              aria-label="Stop speaking"
              className="p-1.5 rounded-lg cursor-pointer transition-colors"
              style={{ color: 'var(--color-text-secondary)', background: 'var(--color-bg-secondary)' }}
            >
              <VolumeX size={15} />
            </button>
          )}

          <button
            onClick={toggleHandsFree}
            aria-label={prefs.handsFreeEnabled ? 'Disable hands-free voice' : 'Enable hands-free voice'}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer"
            style={{
              background: prefs.handsFreeEnabled
                ? `color-mix(in srgb, ${persona.accent} 20%, transparent)`
                : 'var(--color-bg-secondary)',
              color: prefs.handsFreeEnabled ? persona.accent : 'var(--color-text-secondary)',
              border: `1px solid ${
                prefs.handsFreeEnabled
                  ? `color-mix(in srgb, ${persona.accent} 45%, transparent)`
                  : 'var(--color-border)'
              }`,
            }}
          >
            {prefs.handsFreeEnabled ? (
              <Mic size={14} className={listening ? 'animate-pulse' : ''} />
            ) : (
              <MicOff size={14} />
            )}
            <span className="hidden sm:inline">
              {prefs.handsFreeEnabled ? 'Listening' : 'Hands-Free'}
            </span>
          </button>

          {!isInstalled && (isInstallable || isIOS) && (
            <button
              onClick={() => {
                if (isInstallable) {
                  void install();
                } else {
                  setIosModalOpen(true);
                }
              }}
              aria-label="Install app"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
              style={{
                background: 'var(--color-accent-subtle)',
                color: 'var(--color-accent)',
                border: '1px solid var(--color-border)',
              }}
            >
              <Download size={13} />
              <span className="hidden sm:inline">Install</span>
            </button>
          )}

          <button
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-1.5 rounded-lg transition-colors cursor-pointer"
            style={{
              color: 'var(--color-text-secondary)',
              background: 'var(--color-bg-secondary)',
              border: '1px solid var(--color-border)',
            }}
          >
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      {/* Mobile toast banner */}
      {voiceToast && (
        <div
          className="lg:hidden px-3 py-1.5 text-[11px] flex items-center justify-between gap-2 shrink-0"
          style={{
            background: 'var(--color-bg-secondary)',
            borderBottom: '1px solid var(--color-border)',
            color: 'var(--color-text-secondary)',
          }}
        >
          <span className="truncate">{voiceToast}</span>
          <button
            onClick={() => setVoiceToast(null)}
            className="p-0.5 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* iOS Safari install guide modal */}
      {iosModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setIosModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl p-5 shadow-2xl"
            style={{
              background: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold">Install Dhiyami on iOS</h3>
              <button
                onClick={() => setIosModalOpen(false)}
                className="p-1 rounded cursor-pointer"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <ol className="text-xs space-y-2 leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
              <li className="flex items-center gap-2">
                <span>1. Tap the</span>
                <Share size={13} style={{ color: 'var(--color-accent)' }} />
                <strong>Share</strong>
                <span>button in Safari.</span>
              </li>
              <li>2. Scroll down and tap <strong>Add to Home Screen</strong>.</li>
              <li>3. Tap <strong>Add</strong> to launch Dhiyami full-screen.</li>
            </ol>
          </div>
        </div>
      )}

      {/* Mobile bottom navigation bar */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around py-1.5 px-1"
        style={{
          background: 'var(--color-sidebar)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          borderTop: '1px solid var(--color-border)',
        }}
        aria-label="Mobile navigation"
      >
        {mobileTabs.map((tab) => {
          const active = location.pathname === tab.path;
          return (
            <button
              key={tab.path}
              onClick={() => navigate(tab.path)}
              className="flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-medium cursor-pointer"
              style={{ color: active ? persona.accent : 'var(--color-text-secondary)' }}
            >
              <tab.icon size={18} />
              <span>{tab.label}</span>
            </button>
          );
        })}
        <button
          onClick={() => setSidebarOpen(true)}
          className="flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-medium cursor-pointer"
          style={{ color: 'var(--color-text-secondary)' }}
        >
          <Menu size={18} />
          <span>Menu</span>
        </button>
      </nav>
    </>
  );
}
