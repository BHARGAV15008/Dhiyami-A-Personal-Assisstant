import {
  Activity,
  BookOpen,
  Bot,
  Brain,
  Briefcase,
  Building2,
  CheckSquare,
  CornerDownLeft,
  FlaskConical,
  GitBranch,
  Hand,
  Laptop,
  LayoutDashboard,
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  ScanEye,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Wrench,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { detectScanIntent } from '../../shared/pcScanner';
import { runInstantCommand } from '../../shared/suite';
import type { NavSection } from './Layout';
import type { PcScannerTab } from './PcLiveScannerView';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenPcScanner: (tab: PcScannerTab) => void;
  onOpenSettings?: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  onNewTool: () => void;
}

interface PaletteItem {
  id: string;
  group: 'Navigation' | 'Quick actions';
  label: string;
  hint: string;
  keywords: string;
  icon: typeof LayoutDashboard;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  onOpenPcScanner,
  onOpenSettings,
  darkMode,
  onToggleTheme,
  onNewTool,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const items = useMemo<PaletteItem[]>(
    () => [
      { id: 'nav-overview', group: 'Navigation', label: 'Overview', hint: 'Dashboard', keywords: 'home summary kpis', icon: LayoutDashboard, run: () => onNavigate('overview') },
      { id: 'nav-assistant', group: 'Navigation', label: 'Assistant', hint: 'Chat & Voice', keywords: 'chat talk voice stream', icon: MessageSquare, run: () => onNavigate('assistant') },
      { id: 'nav-agents', group: 'Navigation', label: 'AI Agents', hint: 'Specialists', keywords: 'agents bots run', icon: Bot, run: () => onNavigate('agents') },
      { id: 'nav-learning', group: 'Navigation', label: 'Self-Learning', hint: 'Auto-Learn', keywords: 'evolution feedback rules', icon: Brain, run: () => onNavigate('learning') },
      { id: 'nav-knowledge', group: 'Navigation', label: 'Knowledge & Memory', hint: 'RAG & Facts', keywords: 'rag docs search memory pin', icon: BookOpen, run: () => onNavigate('knowledge') },
      { id: 'nav-vision', group: 'Navigation', label: 'Vision & Scanner', hint: 'Camera & Files', keywords: 'vision webcam ocr scan entropy magic bytes', icon: ScanEye, run: () => onNavigate('vision') },
      { id: 'nav-pc-window', group: 'Quick actions', label: 'Scan active window / screen live', hint: 'PC Scanner', keywords: 'live screen window tab capture scan desktop', icon: Monitor, run: () => onOpenPcScanner('window') },
      { id: 'nav-pc-system', group: 'Quick actions', label: 'Scan running OS windows & processes', hint: 'PC Scanner', keywords: 'os processes windows running apps', icon: Monitor, run: () => onOpenPcScanner('system') },
      { id: 'nav-pc-files', group: 'Quick actions', label: 'Scan PC files & directories', hint: 'PC Scanner', keywords: 'files folder directory explorer disk space', icon: Monitor, run: () => onOpenPcScanner('files') },
      { id: 'nav-desktop', group: 'Quick actions', label: 'Fullscreen OS Desktop', hint: 'Window Shell', keywords: 'os desktop fullscreen windows laptop mirror clipboard cut copy paste', icon: Laptop, run: () => onNavigate('desktop') },
      { id: 'nav-gestures', group: 'Navigation', label: 'Hand Gesture Control', hint: 'Camera HUD', keywords: 'hand gesture webcam camera pose swipe control handsfree', icon: Hand, run: () => onNavigate('gestures') },
      { id: 'nav-suite', group: 'Navigation', label: 'Research, AI/ML & Security Suite', hint: '12 Tools', keywords: 'research citation bibtex evidence ml tokens cost confusion matrix rag chunk jwt csp dmarc spf password owasp stride roe pentest ethical security', icon: FlaskConical, run: () => onNavigate('suite') },
      { id: 'nav-security', group: 'Navigation', label: 'Security & 3D Ops', hint: 'Process Map', keywords: '3d map nodes processes graph', icon: ShieldCheck, run: () => onNavigate('security') },
      { id: 'nav-startup', group: 'Navigation', label: 'Startup Hub', hint: 'Clients & GRC', keywords: 'startup client retainer soc2 iso27001 gdpr eu ai act model card release gate dataset pii economics margin pricing', icon: Building2, run: () => onNavigate('startup') },
      { id: 'nav-career', group: 'Navigation', label: 'Career & Portfolio', hint: 'Jobs & Freelance', keywords: 'career portfolio case study job application resume ats freelance lead proposal interview', icon: Briefcase, run: () => onNavigate('career') },
      { id: 'nav-tools', group: 'Navigation', label: 'Custom Tools', hint: 'Registry', keywords: 'tools api function', icon: Wrench, run: () => onNavigate('tools') },
      { id: 'nav-workflows', group: 'Navigation', label: 'Workflows', hint: 'Pipelines', keywords: 'pipelines automation toml', icon: GitBranch, run: () => onNavigate('workflows') },
      { id: 'nav-tasks', group: 'Navigation', label: 'Tasks & Approvals', hint: 'Queue', keywords: 'tasks approvals reminders', icon: CheckSquare, run: () => onNavigate('tasks') },
      { id: 'nav-logs', group: 'Navigation', label: 'Operations Log', hint: 'Audit Chain', keywords: 'logs sha256 audit verify trace', icon: Activity, run: () => onNavigate('logs') },
      { id: 'act-settings', group: 'Quick actions', label: 'Settings (Theme, Voice, Backup & Flags)', hint: 'Preferences', keywords: 'settings preferences secrets api key gemini backup health flags bridge theme wake', icon: Settings, run: () => onOpenSettings?.() },
      { id: 'act-new-tool', group: 'Quick actions', label: 'Create new custom tool', hint: 'Action', keywords: 'new add tool create', icon: Plus, run: onNewTool },
      { id: 'act-theme', group: 'Quick actions', label: darkMode ? 'Switch to light mode' : 'Switch to dark mode', hint: 'Appearance', keywords: 'theme dark light color mode', icon: darkMode ? Sun : Moon, run: onToggleTheme },
      { id: 'act-vision', group: 'Quick actions', label: 'Scan a file or inspect image', hint: 'Vision & Scanner', keywords: 'digitalise ocr camera photo', icon: Sparkles, run: () => onNavigate('vision') },
    ],
    [darkMode, onNavigate, onNewTool, onOpenPcScanner, onOpenSettings, onToggleTheme]
  );

  const instant = useMemo(() => runInstantCommand(query), [query]);
  const scanIntent = useMemo(() => detectScanIntent(query), [query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^\/+/, '');
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter') {
        if (scanIntent.matched && scanIntent.target) {
          e.preventDefault();
          onOpenPcScanner(scanIntent.target);
          onClose();
        } else if (instant.matched && instant.navigateTo) {
          e.preventDefault();
          onNavigate(instant.navigateTo as NavSection);
          onClose();
        } else if (filtered[activeIndex] && (!instant.matched || filtered.length === 1)) {
          e.preventDefault();
          filtered[activeIndex].run();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, filtered, instant, onClose, onNavigate, onOpenPcScanner, open, scanIntent]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/45 px-4 pt-[12vh] backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#10161d]">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a page or try /time, /date, /calc 24*15, /uuid…"
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <kbd className="hidden shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 sm:inline dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            ESC
          </kbd>
        </div>

        {scanIntent.matched && scanIntent.target && (
          <div className="flex items-center justify-between gap-3 border-b border-cyan-200/70 bg-cyan-50/70 px-4 py-3 dark:border-cyan-900/60 dark:bg-cyan-950/40">
            <div className="flex min-w-0 items-center gap-2.5">
              <Monitor className="h-4 w-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-cyan-800 dark:text-cyan-300">
                  Live PC scanner trigger
                </p>
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Open {scanIntent.label}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onOpenPcScanner(scanIntent.target!);
                onClose();
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-cyan-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-cyan-800"
            >
              Launch
              <CornerDownLeft className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        )}

        {instant.matched && !scanIntent.matched && (
          <div className="flex items-center justify-between gap-3 border-b border-cyan-200/70 bg-cyan-50/70 px-4 py-3 dark:border-cyan-900/60 dark:bg-cyan-950/40">
            <div className="flex min-w-0 items-center gap-2.5">
              <Zap className="h-4 w-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-cyan-800 dark:text-cyan-300">
                  Instant command · {instant.command}
                </p>
                <p className="truncate font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {instant.reply}
                </p>
              </div>
            </div>
            {instant.navigateTo && (
              <button
                type="button"
                onClick={() => {
                  onNavigate(instant.navigateTo as NavSection);
                  onClose();
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-cyan-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-cyan-800"
              >
                Open
                <CornerDownLeft className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 && !instant.matched && !scanIntent.matched ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No matching commands</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try searching a page name, or type /calc 12*8, /time, /date, or scan current window.
              </p>
            </div>
          ) : filtered.length === 0 ? null : (
            <ul className="space-y-0.5" role="listbox">
              {filtered.map((item, idx) => {
                const Icon = item.icon;
                const isActive = idx === activeIndex;
                return (
                  <li key={item.id} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        item.run();
                        onClose();
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                        isActive
                          ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        <span className="truncate text-sm font-medium">{item.label}</span>
                      </span>
                      <span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">{item.hint}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
          <span>↑↓ Navigate · Enter to run · Esc to close</span>
          <span className="font-mono">Instant: /time /calc /uuid /open</span>
        </div>
      </div>
    </div>
  );
}
