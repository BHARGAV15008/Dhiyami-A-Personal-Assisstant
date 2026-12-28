import { Hand, Maximize2, Minimize2, Plus, RefreshCw, Search, Settings } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { getActionLabel, getGestureMeta, type GestureSystemActionId, type HandGestureId } from '../shared/handGestures';
import type {
  AgentRunRecord,
  AppStatePayload,
  ChatMessage,
  SpecialistMode,
  TaskStatus,
  ToneMode,
  ToolDefinition,
} from '../shared/types';
import { api } from './api';
import { AirCursorOverlay } from './components/AirCursorOverlay';
import { ApprovalBell } from './components/ApprovalBell';
import { CommandPalette } from './components/CommandPalette';
import { DhiyamiLogo } from './components/DhiyamiLogo';
import { DhiyamiWakeOverlay } from './components/DhiyamiWakeOverlay';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GestureMiniHud } from './components/GestureMiniHud';
import { Layout, NAV_ORDER, type NavSection } from './components/Layout';
import { OverviewView } from './components/OverviewView';
import type { PcScannerTab } from './components/PcLiveScannerView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { SkeletonLoader } from './components/SkeletonLoader';
import { WorkspaceModal } from './components/WorkspaceModal';
import { useHandGestureController } from './hooks/useHandGestureController';
import { useWakeWord } from './hooks/useWakeWord';
import { detectScanIntent } from '../shared/pcScanner';

const AgentsView = lazy(() => import('./components/AgentsView').then((m) => ({ default: m.AgentsView })));
const AssistantView = lazy(() => import('./components/AssistantView').then((m) => ({ default: m.AssistantView })));
const DesktopShellView = lazy(() => import('./components/DesktopShellView').then((m) => ({ default: m.DesktopShellView })));
const DomainSuiteView = lazy(() => import('./components/DomainSuiteView').then((m) => ({ default: m.DomainSuiteView })));
const HandGestureView = lazy(() => import('./components/HandGestureView').then((m) => ({ default: m.HandGestureView })));
const KnowledgeMemoryView = lazy(() => import('./components/KnowledgeMemoryView').then((m) => ({ default: m.KnowledgeMemoryView })));
const LogsView = lazy(() => import('./components/LogsView').then((m) => ({ default: m.LogsView })));
const PcLiveScannerView = lazy(() => import('./components/PcLiveScannerView').then((m) => ({ default: m.PcLiveScannerView })));
const SecurityLabView = lazy(() => import('./components/SecurityLabView').then((m) => ({ default: m.SecurityLabView })));
const SelfLearningView = lazy(() => import('./components/SelfLearningView').then((m) => ({ default: m.SelfLearningView })));
const CareerHubView = lazy(() => import('./components/CareerHubView').then((m) => ({ default: m.CareerHubView })));
const StartupHubView = lazy(() => import('./components/StartupHubView').then((m) => ({ default: m.StartupHubView })));
const TasksApprovalsView = lazy(() => import('./components/TasksApprovalsView').then((m) => ({ default: m.TasksApprovalsView })));
const ToolsView = lazy(() => import('./components/ToolsView').then((m) => ({ default: m.ToolsView })));
const VisionDigitaliseView = lazy(() => import('./components/VisionDigitaliseView').then((m) => ({ default: m.VisionDigitaliseView })));
const WorkflowsView = lazy(() => import('./components/WorkflowsView').then((m) => ({ default: m.WorkflowsView })));

function ViewLoadingFallback() {
  return <SkeletonLoader variant="view" count={3} label="Loading view" />;
}

interface ToastMessage {
  id: number;
  tone: 'ok' | 'error';
  text: string;
}

export default function App() {
  const [section, setSection] = useState<NavSection>('overview');
  const [state, setState] = useState<AppStatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createToolOpen, setCreateToolOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [wakeOpen, setWakeOpen] = useState(false);
  const [wakeTranscript, setWakeTranscript] = useState('');
  const [wakeWordEnabled, setWakeWordEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhiyami_wake_word_enabled') === '1';
    } catch {
      return false;
    }
  });
  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [pcScannerTab, setPcScannerTab] = useState<PcScannerTab>('window');
  const [focusAgentId, setFocusAgentId] = useState<string | null>(null);
  const [focusAgentNonce, setFocusAgentNonce] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browser may block programmatic fullscreen without gesture
    }
  }, []);
  const [assistantSending, setAssistantSending] = useState(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [streamingUserMsg, setStreamingUserMsg] = useState<ChatMessage | null>(null);
  const [streamingReply, setStreamingReply] = useState<string>('');
  const [workspaceZoom, setWorkspaceZoom] = useState<number>(100);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const openWakeScreen = useCallback((initialText = '') => {
    setWakeTranscript(initialText);
    setWakeOpen(true);
  }, []);

  const toggleWakeWord = useCallback(() => {
    setWakeWordEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('dhiyami_wake_word_enabled', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const wakeWord = useWakeWord({
    enabled: wakeWordEnabled,
    paused: wakeOpen,
    onWake: (trailingCommand) => {
      openWakeScreen(trailingCommand);
    },
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        openWakeScreen('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openWakeScreen]);

  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'system'>(() => {
    try {
      const saved = localStorage.getItem('dhiyami_theme');
      if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
      return 'system';
    } catch {
      return 'system';
    }
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const darkMode = themeMode === 'system' ? systemPrefersDark : themeMode === 'dark';

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('dhiyami_theme', themeMode);
    } catch {
      // Ignore storage errors
    }
  }, [darkMode, themeMode]);

  const cycleTheme = useCallback(() => {
    setThemeMode((prev) => (prev === 'light' ? 'dark' : prev === 'dark' ? 'system' : 'light'));
  }, []);

  const showToast = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    const id = Date.now();
    setToast({ id, tone, text });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3500);
  }, []);

  const refreshState = useCallback(async () => {
    try {
      setLoadError(null);
      const next = await api.getState();
      setState(next);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load dashboard state.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  const handleDecideApproval = useCallback(async (id: string, decision: 'approved' | 'denied') => {
    setBusyApprovalId(id);
    try {
      await api.decideApproval(id, decision);
      await refreshState();
      showToast(decision === 'approved' ? 'Action approved and executed.' : 'Action denied.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update approval.', 'error');
    } finally {
      setBusyApprovalId(null);
    }
  }, [refreshState, showToast]);

  const stateRef = useRef(state);
  const sectionRef = useRef(section);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    sectionRef.current = section;
  }, [section]);

  const cursorPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const inAppClipboardRef = useRef<string>('');
  const executeEditCommand = useCallback(
    (cmd: 'edit_copy' | 'edit_cut' | 'edit_paste' | 'edit_select_all' | 'edit_undo') => {
      const active = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
      const isTextField =
        active && (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && /text|search|url|email/i.test(active.type)));

      const applyTextReplacement = (el: HTMLInputElement | HTMLTextAreaElement, text: string) => {
        const start = el.selectionStart ?? el.value.length;
        const end = el.selectionEnd ?? el.value.length;
        const setter = Object.getOwnPropertyDescriptor(
          el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
          'value'
        )?.set;
        const nextVal = el.value.slice(0, start) + text + el.value.slice(end);
        setter?.call(el, nextVal);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        const caret = start + text.length;
        requestAnimationFrame(() => el.setSelectionRange(caret, caret));
      };

      try {
        if (cmd === 'edit_select_all') {
          if (isTextField) {
            active.focus();
            active.select();
          } else {
            document.execCommand('selectAll');
          }
          showToast('Selected all text.');
          return;
        }
        if (cmd === 'edit_undo') {
          document.execCommand('undo');
          showToast('Undo triggered.');
          return;
        }
        if (cmd === 'edit_copy') {
          const sel = isTextField
            ? active.value.slice(active.selectionStart ?? 0, active.selectionEnd ?? 0)
            : window.getSelection()?.toString() ?? '';
          if (sel) {
            inAppClipboardRef.current = sel;
            void navigator.clipboard?.writeText(sel).catch(() => {});
          }
          document.execCommand('copy');
          showToast(sel ? `Copied (${sel.length} chars).` : 'Select text first to copy.');
          return;
        }
        if (cmd === 'edit_cut') {
          const sel = isTextField
            ? active.value.slice(active.selectionStart ?? 0, active.selectionEnd ?? 0)
            : window.getSelection()?.toString() ?? '';
          if (sel) {
            inAppClipboardRef.current = sel;
            void navigator.clipboard?.writeText(sel).catch(() => {});
            if (isTextField) {
              applyTextReplacement(active, '');
            } else {
              document.execCommand('cut');
            }
            showToast(`Cut (${sel.length} chars).`);
          } else {
            showToast('Select text first to cut.');
          }
          return;
        }
        if (cmd === 'edit_paste') {
          const pasteFallback = () => {
            if (inAppClipboardRef.current && isTextField) {
              applyTextReplacement(active, inAppClipboardRef.current);
              showToast(`Pasted (${inAppClipboardRef.current.length} chars).`);
              return true;
            }
            return false;
          };
          if (navigator.clipboard?.readText && isTextField) {
            void navigator.clipboard
              .readText()
              .then((text) => {
                const valueToPaste = text || inAppClipboardRef.current;
                if (!valueToPaste) {
                  showToast('Clipboard is empty.');
                  return;
                }
                inAppClipboardRef.current = valueToPaste;
                applyTextReplacement(active, valueToPaste);
                showToast(`Pasted (${valueToPaste.length} chars).`);
              })
              .catch(() => {
                if (!pasteFallback()) {
                  document.execCommand('paste');
                  showToast('Paste triggered.');
                }
              });
          } else if (!pasteFallback()) {
            document.execCommand('paste');
            showToast('Paste triggered.');
          }
        }
      } catch {
        showToast('Focus a text box to use edit shortcuts.', 'error');
      }
    },
    [showToast]
  );

  const handleGestureAction = useCallback(
    (action: GestureSystemActionId, gesture: HandGestureId) => {
      const gLabel = getGestureMeta(gesture).label;
      const readScrollStep = () => {
        try {
          const raw = localStorage.getItem('dhiyami_gesture_config_v1');
          const parsed = raw ? (JSON.parse(raw) as { scrollStepPx?: number }) : null;
          if (parsed && typeof parsed.scrollStepPx === 'number' && Number.isFinite(parsed.scrollStepPx)) {
            return Math.max(120, Math.min(900, Math.round(parsed.scrollStepPx)));
          }
        } catch {
          // Ignore parse errors
        }
        return 360;
      };
      const step = readScrollStep();
      const scrollMain = (delta: number) => {
        const el = document.querySelector('main');
        if (el) el.scrollBy({ top: delta, behavior: 'smooth' });
      };

      switch (action) {
        case 'air_click': {
          const { x, y } = cursorPosRef.current;
          const el = document.elementFromPoint(x, y) as HTMLElement | null;
          if (el) {
            el.focus?.();
            el.click?.();
            showToast(`${gLabel} → Clicked ${el.getAttribute('aria-label') || el.innerText?.trim().slice(0, 22) || 'item'}`);
          } else {
            showToast(`${gLabel} → Click`);
          }
          return;
        }
        case 'air_double_click': {
          const { x, y } = cursorPosRef.current;
          const el = document.elementFromPoint(x, y) as HTMLElement | null;
          if (el) {
            el.focus?.();
            el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
            showToast(`${gLabel} → Double-clicked ${el.getAttribute('aria-label') || el.innerText?.trim().slice(0, 20) || 'item'}`);
          } else {
            showToast(`${gLabel} → Double Click`);
          }
          return;
        }
        case 'air_right_click': {
          const { x, y } = cursorPosRef.current;
          const el = document.elementFromPoint(x, y) as HTMLElement | null;
          if (el) {
            el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
            showToast(`${gLabel} → Right-clicked item`);
          } else {
            showToast(`${gLabel} → Right Click`);
          }
          return;
        }
        case 'zoom_in':
          setWorkspaceZoom((z) => {
            const next = Math.min(160, z + 10);
            showToast(`${gLabel} → Zoom ${next}%`);
            return next;
          });
          return;
        case 'zoom_out':
          setWorkspaceZoom((z) => {
            const next = Math.max(60, z - 10);
            showToast(`${gLabel} → Zoom ${next}%`);
            return next;
          });
          return;
        case 'zoom_reset':
          setWorkspaceZoom(100);
          showToast(`${gLabel} → Zoom reset to 100%`);
          return;
        case 'scan_windows':
          setSection('pc');
          break;
        case 'edit_copy':
        case 'edit_cut':
        case 'edit_paste':
        case 'edit_select_all':
        case 'edit_undo':
          executeEditCommand(action);
          return;
        case 'window_switch':
        case 'nav_next_page': {
          const idx = NAV_ORDER.indexOf(sectionRef.current);
          setSection(NAV_ORDER[(idx + 1) % NAV_ORDER.length]);
          break;
        }
        case 'nav_prev_page': {
          const idx = NAV_ORDER.indexOf(sectionRef.current);
          setSection(NAV_ORDER[(idx - 1 + NAV_ORDER.length) % NAV_ORDER.length]);
          break;
        }
        case 'toggle_fullscreen':
          void toggleFullscreen();
          break;
        case 'nav_os_desktop':
          setSection('desktop');
          if (!document.fullscreenElement) void toggleFullscreen();
          break;
        case 'nav_overview':
          setSection('overview');
          break;
        case 'nav_assistant':
          setSection('assistant');
          break;
        case 'nav_agents':
          setSection('agents');
          break;
        case 'nav_pc':
          setSection('pc');
          break;
        case 'nav_suite':
          setSection('suite');
          break;
        case 'nav_security':
          setSection('security');
          break;
        case 'open_palette':
          setPaletteOpen((open) => !open);
          break;
        case 'toggle_theme':
          cycleTheme();
          break;
        case 'scroll_up':
          scrollMain(-step);
          break;
        case 'scroll_down':
          scrollMain(step);
          break;
        case 'scroll_left': {
          const el = document.querySelector('main');
          if (el) el.scrollBy({ left: -step, behavior: 'smooth' });
          break;
        }
        case 'scroll_right': {
          const el = document.querySelector('main');
          if (el) el.scrollBy({ left: step, behavior: 'smooth' });
          break;
        }
        case 'approve_next':
        case 'deny_next': {
          const nextPending = stateRef.current?.approvals.find((a) => a.status === 'pending');
          if (!nextPending) {
            showToast(`${gLabel}: no pending approvals right now.`);
            return;
          }
          void handleDecideApproval(nextPending.id, action === 'approve_next' ? 'approved' : 'denied');
          return;
        }
        default:
          return;
      }
      showToast(`${gLabel} → ${getActionLabel(action)}`);
    },
    [executeEditCommand, handleDecideApproval, showToast, toggleFullscreen]
  );

  const gestures = useHandGestureController(handleGestureAction);

  useEffect(() => {
    if (gestures.snapshot.cursor.visible) {
      cursorPosRef.current = { x: gestures.snapshot.cursor.x, y: gestures.snapshot.cursor.y };
    }
  }, [gestures.snapshot.cursor.visible, gestures.snapshot.cursor.x, gestures.snapshot.cursor.y]);

  const handleCreateTool = async (payload: Record<string, unknown>) => {
    await api.createTool(payload);
    await refreshState();
    showToast('Custom tool saved.');
  };

  const handleToggleTool = async (tool: ToolDefinition) => {
    try {
      await api.updateTool(tool.id, { enabled: !tool.enabled });
      await refreshState();
      showToast(`${tool.displayName} ${tool.enabled ? 'disabled' : 'enabled'}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to toggle tool.', 'error');
    }
  };

  const handleDeleteTool = async (id: string) => {
    try {
      await api.deleteTool(id);
      await refreshState();
      showToast('Custom tool deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete tool.', 'error');
    }
  };

  const handleTestTool = async (id: string, args: Record<string, unknown>) => {
    const outcome = await api.testTool(id, args);
    await refreshState();
    return outcome;
  };

  const handleRunWorkflow = async (id: string, inputs: Record<string, string>) => {
    const record = await api.runWorkflow(id, inputs);
    await refreshState();
    return record;
  };

  const handleCreateWorkflow = async (payload: Record<string, unknown>) => {
    await api.createWorkflow(payload);
    await refreshState();
    showToast('Workflow created.');
  };

  const handleDeleteWorkflow = async (id: string) => {
    try {
      await api.deleteWorkflow(id);
      await refreshState();
      showToast('Workflow removed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete workflow.', 'error');
    }
  };

  const handleCreateTask = async (payload: Record<string, unknown>) => {
    try {
      await api.createTask(payload);
      await refreshState();
      showToast('Task added to queue.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create task.', 'error');
    }
  };

  const handleUpdateTaskStatus = async (id: string, status: TaskStatus) => {
    try {
      await api.updateTask(id, { status });
      await refreshState();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update task.', 'error');
    }
  };

  const handleDeleteTask = async (id: string) => {
    try {
      await api.deleteTask(id);
      await refreshState();
      showToast('Task deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete task.', 'error');
    }
  };

  const handleCreateMemory = async (content: string, category: string) => {
    try {
      await api.createMemory(content, category);
      await refreshState();
      showToast('Memory saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save memory.', 'error');
    }
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      await api.deleteMemory(id);
      await refreshState();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete memory.', 'error');
    }
  };

  const handleCreateReminder = async (text: string, dueAt: string) => {
    try {
      await api.createReminder(text, dueAt);
      await refreshState();
      showToast('Reminder added.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add reminder.', 'error');
    }
  };

  const handleToggleReminder = async (id: string) => {
    try {
      await api.toggleReminder(id);
      await refreshState();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update reminder.', 'error');
    }
  };

  const handleDeleteReminder = async (id: string) => {
    try {
      await api.deleteReminder(id);
      await refreshState();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete reminder.', 'error');
    }
  };

  const handleAssistantSend = async (
    prompt: string,
    thinkingLevel: string,
    specialistMode: SpecialistMode,
    enabledToolNames: string[],
    toneMode: ToneMode = 'auto'
  ): Promise<ChatMessage | null> => {
    const scanIntent = detectScanIntent(prompt);
    if (scanIntent.matched && scanIntent.target) {
      setPcScannerTab(scanIntent.target);
      setSection('pc');
      showToast(`Opened ${scanIntent.label}.`);
      return null;
    }

    setAssistantSending(true);
    setAssistantError(null);
    setStreamingReply('');
    setStreamingUserMsg({
      id: `pending-${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: new Date().toISOString(),
    });
    const now = new Date();
    try {
      const response = await api.runAssistantStream(
        {
          prompt,
          thinkingLevel,
          specialistMode,
          toneMode,
          localHour: now.getHours(),
          localDay: now.getDay(),
          enabledToolNames,
        },
        {
          onStart: ({ userMessage }) => {
            setStreamingUserMsg(userMessage);
          },
          onDelta: (chunk) => {
            setStreamingReply((prev) => prev + chunk);
          },
        }
      );
      setState(response.state);
      return response.assistantMessage;
    } catch (err) {
      setAssistantError(err instanceof Error ? err.message : 'Assistant request failed.');
      return null;
    } finally {
      setAssistantSending(false);
      setStreamingUserMsg(null);
      setStreamingReply('');
    }
  };

  const handleAssistantClear = async () => {
    await api.clearAssistant();
    setAssistantError(null);
    await refreshState();
  };

  const handleAssistantFeedback = async (payload: {
    messageId: string;
    rating: 'up' | 'down' | 'correction';
    userPrompt: string;
    assistantReply: string;
    correctionNote?: string;
    specialistMode?: SpecialistMode;
  }) => {
    try {
      const res = await api.submitFeedback(payload);
      setState(res.state);
      showToast(
        res.knowledgeEntry
          ? `Learned: ${res.knowledgeEntry.title}`
          : payload.rating === 'up'
            ? 'Feedback saved.'
            : 'Improvement note recorded.'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save feedback.', 'error');
    }
  };

  const handleCreateAgent = async (payload: Record<string, unknown>) => {
    await api.createAgent(payload);
    await refreshState();
    showToast('AI agent created.');
  };

  const handleUpdateAgent = async (id: string, patch: Record<string, unknown>) => {
    await api.updateAgent(id, patch);
    await refreshState();
    showToast('AI agent updated.');
  };

  const handleDeleteAgent = async (id: string) => {
    try {
      await api.deleteAgent(id);
      await refreshState();
      showToast('AI agent deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete agent.', 'error');
    }
  };

  const handleRunAgent = async (
    id: string,
    prompt: string,
    batchId?: string,
    toneMode?: ToneMode
  ): Promise<AgentRunRecord> => {
    const now = new Date();
    const { run, state: next } = await api.runAgent(id, {
      prompt,
      batchId,
      toneMode,
      localHour: now.getHours(),
      localDay: now.getDay(),
    });
    setState(next);
    return run;
  };

  const headerAction = (
    <div className="flex items-center gap-1.5 sm:gap-2">
      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        aria-label="Open command palette"
        className="inline-flex h-8 w-8 sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-200 px-0 sm:px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        <Search className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Search</span>
        <kbd className="hidden rounded border border-slate-200 bg-slate-50 px-1 py-0.2 font-mono text-[10px] text-slate-400 md:inline dark:border-slate-700 dark:bg-slate-800">
          ⌘K
        </kbd>
      </button>

      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
        className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />}
      </button>

      <button
        type="button"
        onClick={() => openWakeScreen('')}
        aria-label="Wake Dhiyami"
        title="Wake Dhiyami (Alt+D)"
        className={`relative hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
          wakeWord.listening
            ? 'border-cyan-500/60 bg-cyan-50 text-cyan-800 dark:border-cyan-500/50 dark:bg-cyan-950/40 dark:text-cyan-300'
            : 'border-slate-200 text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white'
        }`}
      >
        <DhiyamiLogo size={16} />
        <span className="hidden md:inline">Wake</span>
        {wakeWord.listening && (
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-500 animate-pulse" aria-hidden="true" />
        )}
      </button>

      <button
        type="button"
        onClick={() => setSection('gestures')}
        aria-label="Hand gesture control"
        title="Hand Gesture Control"
        className={`relative hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors shrink-0 ${
          gestures.status === 'active'
            ? 'border-emerald-500/60 bg-emerald-50 text-emerald-700 dark:border-emerald-500/50 dark:bg-emerald-950/40 dark:text-emerald-300'
            : gestures.status === 'paused'
              ? 'border-amber-400/60 bg-amber-50 text-amber-700 dark:border-amber-500/50 dark:bg-amber-950/40 dark:text-amber-300'
              : 'border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
        }`}
      >
        <Hand className="h-3.5 w-3.5" aria-hidden="true" />
        {gestures.status === 'active' && (
          <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
        )}
      </button>

      <button
        type="button"
        onClick={() => setWorkspaceModalOpen(true)}
        aria-label="Open settings"
        title="Settings"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        <Settings className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {state && (
        <ApprovalBell
          approvals={state.approvals}
          busyApprovalId={busyApprovalId}
          onDecide={handleDecideApproval}
          onOpenAll={() => setSection('tasks')}
        />
      )}

      {section === 'overview' ? (
        <button
          type="button"
          onClick={() => {
            setSection('tools');
            setCreateToolOpen(true);
          }}
          aria-label="New Tool"
          title="New Tool"
          className="inline-flex h-8 w-8 sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-cyan-700 px-0 sm:px-3 text-xs font-medium text-white transition-colors hover:bg-cyan-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">New Tool</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void refreshState()}
          aria-label="Refresh"
          title="Refresh"
          className="inline-flex h-8 w-8 sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-0 sm:px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      )}
    </div>
  );

  return (
    <Layout
      activeSection={section}
      onNavigate={setSection}
      pendingApprovals={state?.summary.pendingApprovals ?? 0}
      pendingEvolutions={(state?.evolutions ?? []).filter((e) => e.status === 'pending').length}
      darkMode={darkMode}
      themeMode={themeMode}
      onToggleTheme={cycleTheme}
      onOpenWake={() => openWakeScreen('')}
      onOpenWorkspace={() => setWorkspaceModalOpen(true)}
      headerAction={headerAction}
    >
      {loading && (
        <div className="space-y-4">
          <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
            ))}
          </div>
        </div>
      )}

      {!loading && loadError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <p className="font-medium">Could not load Dhiyami</p>
          <p className="mt-1 text-xs">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void refreshState();
            }}
            className="mt-3 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && state && (
        <ErrorBoundary key={section} label="This view" onReset={() => setSection('overview')}>
          <Suspense fallback={<ViewLoadingFallback />}>
            <div style={workspaceZoom !== 100 ? { zoom: `${workspaceZoom}%` } : undefined}>
              {section === 'overview' && (
            <OverviewView
              summary={state.summary}
              appState={state}
              onNavigate={setSection}
              onDecideApproval={handleDecideApproval}
              busyApprovalId={busyApprovalId}
              darkMode={darkMode}
            />
          )}

          {section === 'assistant' && (
            <AssistantView
              messages={state.messages}
              tools={state.tools}
              agents={state.agents}
              voiceProfiles={state.voiceProfiles ?? []}
              elevenlabsConfigured={state.summary.elevenlabsConfigured}
              geminiConfigured={state.summary.geminiConfigured}
              darkMode={darkMode}
              onSend={handleAssistantSend}
              onClear={handleAssistantClear}
              onOpenApprovals={() => setSection('tasks')}
              onFeedback={handleAssistantFeedback}
              onStateUpdate={setState}
              sending={assistantSending}
              streamingUserMsg={streamingUserMsg}
              streamingReply={streamingReply}
              errorMessage={assistantError}
            />
          )}

          {section === 'agents' && (
            <AgentsView
              agents={state.agents}
              agentRuns={state.agentRuns}
              tools={state.tools}
              geminiConfigured={state.summary.geminiConfigured}
              focusAgentId={focusAgentId}
              focusNonce={focusAgentNonce}
              onCreateAgent={handleCreateAgent}
              onUpdateAgent={handleUpdateAgent}
              onDeleteAgent={handleDeleteAgent}
              onRunAgent={handleRunAgent}
            />
          )}

          {section === 'learning' && (
            <SelfLearningView
              knowledge={state.knowledge ?? []}
              playbooks={state.playbooks ?? []}
              playbookReports={state.playbookReports ?? []}
              feedback={state.feedback ?? []}
              evolutions={state.evolutions ?? []}
              learningSettings={state.learningSettings}
              autoLearnHistory={state.autoLearnHistory ?? []}
              autoLearnStatus={state.autoLearnStatus}
              agents={state.agents}
              geminiConfigured={state.summary.geminiConfigured}
              onStateUpdate={setState}
              onToast={showToast}
            />
          )}

          {section === 'knowledge' && (
            <KnowledgeMemoryView
              kbDocs={state.kbDocs ?? []}
              memories={state.memories}
              onStateUpdate={setState}
              onToast={showToast}
            />
          )}

          {section === 'vision' && (
            <VisionDigitaliseView
              digitalisedDocs={state.digitalisedDocs ?? []}
              geminiConfigured={state.summary.geminiConfigured}
              onStateUpdate={setState}
              onToast={showToast}
            />
          )}

          {section === 'pc' && (
            <PcLiveScannerView
              initialTab={pcScannerTab}
              geminiConfigured={state.summary.geminiConfigured}
              onStateUpdate={setState}
              onToast={showToast}
            />
          )}

          {section === 'gestures' && (
            <HandGestureView
              config={gestures.config}
              setConfig={gestures.setConfig}
              updateMapping={gestures.updateMapping}
              resetConfig={gestures.resetConfig}
              status={gestures.status}
              errorMessage={gestures.errorMessage}
              snapshot={gestures.snapshot}
              recentEvents={gestures.recentEvents}
              stream={gestures.stream}
              workspaceZoom={workspaceZoom}
              onZoomChange={setWorkspaceZoom}
              onStartCamera={() => void gestures.startCamera()}
              onStopCamera={gestures.stopCamera}
              onTogglePause={gestures.togglePause}
              onSimulateGesture={gestures.simulateGesture}
            />
          )}

          {section === 'suite' && (
            <DomainSuiteView
              onOpenSecurity3D={() => setSection('security')}
              onOpenAgent={(agentId) => {
                setFocusAgentId(agentId);
                setFocusAgentNonce((n) => n + 1);
                setSection('agents');
              }}
            />
          )}

          {section === 'security' && (
            <SecurityLabView
              appState={state}
              tasks={state.tasks}
              workflows={state.workflows}
              tools={state.tools}
              onTestTool={handleTestTool}
              onRefreshState={refreshState}
              onNavigate={setSection}
            />
          )}

          {section === 'startup' && (
            <StartupHubView
              appState={state}
              onStateUpdate={setState}
              onNavigate={setSection}
              onOpenAgent={(agentId) => {
                setFocusAgentId(agentId);
                setFocusAgentNonce((n) => n + 1);
                setSection('agents');
              }}
              onToast={showToast}
            />
          )}

          {section === 'career' && (
            <CareerHubView
              appState={state}
              onStateUpdate={setState}
              onOpenAgent={(agentId) => {
                setFocusAgentId(agentId);
                setFocusAgentNonce((n) => n + 1);
                setSection('agents');
              }}
              onToast={showToast}
            />
          )}

          {section === 'tools' && (
            <ToolsView
              tools={state.tools}
              createModalOpen={createToolOpen}
              onOpenCreateModal={() => setCreateToolOpen(true)}
              onCloseCreateModal={() => setCreateToolOpen(false)}
              onCreateTool={handleCreateTool}
              onToggleTool={handleToggleTool}
              onDeleteTool={handleDeleteTool}
              onTestTool={handleTestTool}
            />
          )}

          {section === 'workflows' && (
            <WorkflowsView
              workflows={state.workflows}
              workflowRuns={state.workflowRuns}
              tools={state.tools}
              onRunWorkflow={handleRunWorkflow}
              onCreateWorkflow={handleCreateWorkflow}
              onDeleteWorkflow={handleDeleteWorkflow}
              onExportToml={api.getWorkflowToml}
            />
          )}

          {section === 'tasks' && (
            <TasksApprovalsView
              approvals={state.approvals}
              tasks={state.tasks}
              memories={state.memories}
              reminders={state.reminders}
              tools={state.tools}
              onDecideApproval={handleDecideApproval}
              busyApprovalId={busyApprovalId}
              onCreateTask={handleCreateTask}
              onUpdateTaskStatus={handleUpdateTaskStatus}
              onDeleteTask={handleDeleteTask}
              onCreateMemory={handleCreateMemory}
              onDeleteMemory={handleDeleteMemory}
              onCreateReminder={handleCreateReminder}
              onToggleReminder={handleToggleReminder}
              onDeleteReminder={handleDeleteReminder}
            />
          )}

            {section === 'logs' && <LogsView logs={state.logs} auditChain={state.auditChain} />}
            </div>
          </Suspense>
        </ErrorBoundary>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={setSection}
        onOpenPcScanner={(targetTab) => {
          setPcScannerTab(targetTab);
          setSection('pc');
        }}
        onOpenSettings={() => setWorkspaceModalOpen(true)}
        darkMode={darkMode}
        onToggleTheme={cycleTheme}
        onNewTool={() => {
          setSection('tools');
          setCreateToolOpen(true);
        }}
      />

      {/* Fullscreen OS Desktop Shell overlay */}
      {section === 'desktop' && (
        <ErrorBoundary label="OS Desktop" onReset={() => setSection('overview')}>
          <Suspense fallback={<ViewLoadingFallback />}>
            <DesktopShellView
              isFullscreen={isFullscreen}
              onToggleFullscreen={() => void toggleFullscreen()}
              onExitDesktop={() => setSection('overview')}
              onNavigate={setSection}
              gestureStatus={gestures.status}
              onStartGestures={() => void gestures.startCamera()}
              onTogglePauseGestures={gestures.togglePause}
              onStopGestures={gestures.stopCamera}
              onEditCommand={executeEditCommand}
              workspaceZoom={workspaceZoom}
              onZoomChange={setWorkspaceZoom}
              onToast={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Persistent hidden video element keeps hand landmark tracking alive across all pages */}
      <video ref={gestures.videoRef} muted playsInline className="sr-only" aria-hidden="true" />

      {/* Live Air Cursor rendered across full viewport and OS Desktop */}
      <AirCursorOverlay
        visible={gestures.snapshot.cursor.visible}
        x={gestures.snapshot.cursor.x}
        y={gestures.snapshot.cursor.y}
        clicking={gestures.snapshot.cursor.clicking}
        dragging={gestures.snapshot.cursor.dragging}
        holdProgress={gestures.snapshot.holdProgress}
        label={
          gestures.snapshot.cursor.modeLabel ??
          (gestures.snapshot.cursor.dragging
            ? 'Dragging'
            : gestures.snapshot.gesture
              ? getGestureMeta(gestures.snapshot.gesture).label
              : undefined)
        }
      />

      {section !== 'gestures' && (
        <GestureMiniHud
          stream={gestures.stream}
          status={gestures.status}
          snapshot={gestures.snapshot}
          mirror={gestures.config.mirrorCamera}
          showSkeleton={gestures.config.showSkeleton}
          mappedActionLabel={
            gestures.snapshot.gesture
              ? getActionLabel(gestures.config.mappings[gestures.snapshot.gesture])
              : undefined
          }
          onTogglePause={gestures.togglePause}
          onStop={gestures.stopCamera}
          onOpenStudio={() => setSection('gestures')}
        />
      )}

      <WorkspaceModal
        open={workspaceModalOpen}
        onClose={() => setWorkspaceModalOpen(false)}
        onStateRestored={(nextState) => setState(nextState)}
        onToast={showToast}
        themeMode={themeMode}
        onSetThemeMode={setThemeMode}
        wakeWordEnabled={wakeWordEnabled}
        wakeWordSupported={wakeWord.supported}
        wakeWordListening={wakeWord.listening}
        onToggleWakeWord={toggleWakeWord}
      />

      <DhiyamiWakeOverlay
        open={wakeOpen}
        initialTranscript={wakeTranscript}
        wakeWordEnabled={wakeWordEnabled}
        wakeWordSupported={wakeWord.supported}
        wakeWordError={wakeWord.error}
        onToggleWakeWord={toggleWakeWord}
        onClose={() => setWakeOpen(false)}
        onNavigate={(nextSection) => setSection(nextSection)}
        onSubmitPrompt={(prompt) => {
          setSection('assistant');
          const enabledToolNames = (state?.tools ?? []).filter((t) => t.enabled).map((t) => t.name);
          let savedTone: ToneMode = 'auto';
          try {
            const raw = localStorage.getItem('dhiyami_tone_mode') as ToneMode | null;
            if (raw && ['auto', 'professional', 'casual', 'incident', 'friend', 'partner', 'confidante'].includes(raw)) {
              savedTone = raw;
            }
          } catch {
            // ignore
          }
          void handleAssistantSend(prompt, 'medium', 'operations', enabledToolNames, savedTone);
        }}
      />

      <OfflineIndicator />

      {toast && (
        <div
          role="status"
          className={`fixed right-5 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-sm ${
            section === 'desktop' ? 'bottom-16 z-[80]' : 'bottom-5 z-50'
          } ${
            toast.tone === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200'
              : 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
          }`}
        >
          {toast.text}
        </div>
      )}
    </Layout>
  );
}
