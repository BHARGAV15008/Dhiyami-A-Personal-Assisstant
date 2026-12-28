import {
  Activity,
  BookOpen,
  Bot,
  Brain,
  Briefcase,
  Building2,
  CheckSquare,
  FlaskConical,
  GitBranch,
  Hand,
  Laptop,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Mic,
  Monitor,
  Moon,
  ScanEye,
  Settings,
  ShieldCheck,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { DhiyamiLogo } from './DhiyamiLogo';
import { PWAInstallButton } from './PWAInstallButton';

export type NavSection =
  | 'overview'
  | 'assistant'
  | 'agents'
  | 'learning'
  | 'knowledge'
  | 'vision'
  | 'pc'
  | 'desktop'
  | 'gestures'
  | 'suite'
  | 'security'
  | 'startup'
  | 'career'
  | 'tools'
  | 'workflows'
  | 'tasks'
  | 'logs';

export const NAV_ORDER: NavSection[] = [
  'overview',
  'assistant',
  'agents',
  'learning',
  'knowledge',
  'vision',
  'pc',
  'desktop',
  'gestures',
  'suite',
  'security',
  'startup',
  'career',
  'tools',
  'workflows',
  'tasks',
  'logs',
];

interface LayoutProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  pendingApprovals: number;
  pendingEvolutions?: number;
  darkMode: boolean;
  themeMode?: 'light' | 'dark' | 'system';
  onToggleTheme: () => void;
  onOpenWake?: () => void;
  onOpenWorkspace?: () => void;
  headerAction?: ReactNode;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'assistant', label: 'Assistant', icon: MessageSquare },
  { id: 'agents', label: 'AI Agents', icon: Bot },
  { id: 'learning', label: 'Self-Learning', icon: Brain },
  { id: 'knowledge', label: 'Knowledge & Memory', icon: BookOpen },
  { id: 'vision', label: 'Vision & Scanner', icon: ScanEye },
  { id: 'pc', label: 'PC & Screen Scan', icon: Monitor },
  { id: 'desktop', label: 'OS Desktop', icon: Laptop },
  { id: 'gestures', label: 'Hand Gestures', icon: Hand },
  { id: 'suite', label: 'Tool Suite', icon: FlaskConical },
  { id: 'security', label: 'Security & 3D Ops', icon: ShieldCheck },
  { id: 'startup', label: 'Startup Hub', icon: Building2 },
  { id: 'career', label: 'Career & Portfolio', icon: Briefcase },
  { id: 'tools', label: 'Custom Tools', icon: Wrench },
  { id: 'workflows', label: 'Workflows', icon: GitBranch },
  { id: 'tasks', label: 'Tasks & Approvals', icon: CheckSquare },
  { id: 'logs', label: 'Operations Log', icon: Activity },
];

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Overview',
  assistant: 'Assistant',
  agents: 'AI Agents',
  learning: 'Self-Learning',
  knowledge: 'Knowledge & Memory',
  vision: 'Vision & Scanner',
  pc: 'PC & Screen Scan',
  desktop: 'OS Desktop',
  gestures: 'Hand Gestures',
  suite: 'Tool Suite',
  security: 'Security & 3D Ops',
  startup: 'Startup Hub',
  career: 'Career & Portfolio',
  tools: 'Custom Tools',
  workflows: 'Workflows',
  tasks: 'Tasks & Approvals',
  logs: 'Operations Log',
};

function BrandMark() {
  return <DhiyamiLogo size={28} className="transition-transform duration-150 group-hover:scale-105" />;
}

export function Layout({
  activeSection,
  onNavigate,
  pendingApprovals,
  pendingEvolutions = 0,
  darkMode,
  themeMode,
  onToggleTheme,
  onOpenWake,
  onOpenWorkspace,
  headerAction,
  children,
}: LayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSelect = (id: NavSection) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#0b0f14] dark:text-slate-100">
      {/* Mobile overlay backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[248px] shrink-0 flex-col border-r border-slate-200 bg-white transition-transform duration-150 lg:static lg:translate-x-0 dark:border-slate-800 dark:bg-[#10161d] ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => handleSelect('overview')}
            className="group flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 rounded-md"
          >
            <BrandMark />
            <span className="font-display text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              Dhiyami
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-4">
          <ul className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              const showCount =
                (item.id === 'tasks' && pendingApprovals > 0) ||
                (item.id === 'learning' && pendingEvolutions > 0);
              const badgeCount = item.id === 'tasks' ? pendingApprovals : pendingEvolutions;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${
                      isActive
                        ? 'bg-cyan-50 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {showCount && (
                      <span className="font-mono text-xs font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                        {badgeCount}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="space-y-1 border-t border-slate-200 px-3 py-3 dark:border-slate-800">
          <PWAInstallButton />
          {onOpenWorkspace && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenWorkspace();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
            >
              <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate whitespace-nowrap">Settings</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            title="Cycle theme: Light / Dark / System"
            className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              {themeMode === 'system' ? (
                <Laptop className="h-4 w-4 shrink-0" />
              ) : darkMode ? (
                <Moon className="h-4 w-4 shrink-0" />
              ) : (
                <Sun className="h-4 w-4 shrink-0" />
              )}
              {themeMode === 'system' ? 'Theme: System' : darkMode ? 'Theme: Dark' : 'Theme: Light'}
            </span>
          </button>
          <p className="mt-1 px-3 text-xs text-slate-500 dark:text-slate-500 truncate">
            Operations workspace
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 dark:border-slate-800 dark:bg-[#10161d]">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-500 sm:inline whitespace-nowrap dark:text-slate-400">
                Dhiyami
              </span>
              <span className="hidden text-slate-300 sm:inline dark:text-slate-600" aria-hidden="true">
                /
              </span>
              <h1 className="truncate font-display text-[15px] font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                {SECTION_TITLES[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">{headerAction}</div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 pt-6 pb-20 sm:px-6 lg:px-8 lg:pb-6">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>

        {/* Mobile bottom quick-navigation bar for cross-platform ergonomics */}
        <nav
          aria-label="Mobile quick navigation"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-[#10161d]/95"
          style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            onClick={() => handleSelect('overview')}
            className={`flex flex-col items-center gap-0.5 rounded-lg px-3 py-1 text-[10px] font-medium ${
              activeSection === 'overview'
                ? 'text-cyan-700 dark:text-cyan-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <LayoutDashboard className="h-4 w-4" />
            Home
          </button>
          <button
            type="button"
            onClick={() => handleSelect('assistant')}
            className={`flex flex-col items-center gap-0.5 rounded-lg px-3 py-1 text-[10px] font-medium ${
              activeSection === 'assistant'
                ? 'text-cyan-700 dark:text-cyan-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            Chat
          </button>
          {onOpenWake && (
            <button
              type="button"
              onClick={onOpenWake}
              aria-label="Wake Dhiyami by voice"
              className="flex h-10 w-10 -mt-3 items-center justify-center rounded-full bg-cyan-700 text-white shadow-md hover:bg-cyan-800"
            >
              <Mic className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSelect('career')}
            className={`flex flex-col items-center gap-0.5 rounded-lg px-3 py-1 text-[10px] font-medium ${
              activeSection === 'career'
                ? 'text-cyan-700 dark:text-cyan-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Briefcase className="h-4 w-4" />
            Freelance
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex flex-col items-center gap-0.5 rounded-lg px-3 py-1 text-[10px] font-medium text-slate-500 dark:text-slate-400"
          >
            <Menu className="h-4 w-4" />
            More
          </button>
        </nav>
      </div>
    </div>
  );
}
