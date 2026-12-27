import {
  Check,
  Plus,
  ScanLine,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  ApprovalRequest,
  MemoryItem,
  OperationalTask,
  ReminderItem,
  TaskPriority,
  TaskStatus,
  ToolDefinition,
} from '../../shared/types';
import {
  ApprovalStatusText,
  formatRelativeTime,
  PriorityText,
  TaskStatusText,
} from './StatusText';
import { TaskScanner3D, type ScanNodeItem } from './TaskScanner3D';

interface TasksApprovalsViewProps {
  approvals: ApprovalRequest[];
  tasks: OperationalTask[];
  memories: MemoryItem[];
  reminders: ReminderItem[];
  tools: ToolDefinition[];
  onDecideApproval: (id: string, decision: 'approved' | 'denied') => Promise<void>;
  busyApprovalId: string | null;
  onCreateTask: (payload: Record<string, unknown>) => Promise<void>;
  onUpdateTaskStatus: (id: string, status: TaskStatus) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onCreateMemory: (content: string, category: string) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onCreateReminder: (text: string, dueAt: string) => Promise<void>;
  onToggleReminder: (id: string) => Promise<void>;
  onDeleteReminder: (id: string) => Promise<void>;
}

type TabKey = 'approvals' | 'tasks' | 'memory';

export function TasksApprovalsView({
  approvals,
  tasks,
  memories,
  reminders,
  tools,
  onDecideApproval,
  busyApprovalId,
  onCreateTask,
  onUpdateTaskStatus,
  onDeleteTask,
  onCreateMemory,
  onDeleteMemory,
  onCreateReminder,
  onToggleReminder,
  onDeleteReminder,
}: TasksApprovalsViewProps) {
  const [tab, setTab] = useState<TabKey>('approvals');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskTool, setTaskTool] = useState('');
  const [memoryContent, setMemoryContent] = useState('');
  const [memoryCategory, setMemoryCategory] = useState('ops');
  const [reminderText, setReminderText] = useState('');
  const [reminderDue, setReminderDue] = useState('Tomorrow 09:00 UTC');
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const [scanningTaskId, setScanningTaskId] = useState<string | null>(null);

  const taskNodes: ScanNodeItem[] = useMemo(
    () =>
      tasks.map((t) => ({
        id: t.id,
        label: t.title,
        category: t.assignedTool ?? 'task',
        status:
          scanningTaskId === t.id
            ? 'scanning'
            : t.status === 'completed'
            ? 'completed'
            : t.status === 'in_progress'
            ? 'scanning'
            : t.status === 'failed'
            ? 'error'
            : 'queued',
      })),
    [tasks, scanningTaskId]
  );

  const triggerTaskScan = (taskId: string) => {
    setFocusedTaskId(taskId);
    setScanningTaskId(taskId);
    window.setTimeout(() => {
      setScanningTaskId((curr) => (curr === taskId ? null : curr));
    }, 2400);
  };

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const resolvedApprovals = approvals.filter((a) => a.status !== 'pending');

  const submitTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    await onCreateTask({
      title: taskTitle.trim(),
      description: taskDesc.trim(),
      priority: taskPriority,
      ...(taskTool ? { assignedTool: taskTool } : {}),
    });
    setTaskTitle('');
    setTaskDesc('');
    setTaskTool('');
  };

  const submitMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memoryContent.trim()) return;
    await onCreateMemory(memoryContent.trim(), memoryCategory);
    setMemoryContent('');
  };

  const submitReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reminderText.trim()) return;
    await onCreateReminder(reminderText.trim(), reminderDue.trim() || 'Today');
    setReminderText('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Tasks & approvals
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Review safety-gated actions, manage queued tasks, and maintain Dhiyami memory and reminders.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70">
          {(
            [
              { id: 'approvals', label: `Approvals (${pendingApprovals.length})` },
              { id: 'tasks', label: `Tasks (${tasks.length})` },
              { id: 'memory', label: 'Memory & Reminders' },
            ] as Array<{ id: TabKey; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-[#10161d] dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Approvals tab */}
      {tab === 'approvals' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Awaiting decision
              </h3>
            </div>
            {pendingApprovals.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">All clear</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  No confirmation-tier actions are waiting right now.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {pendingApprovals.map((item) => {
                  const busy = busyApprovalId === item.id;
                  return (
                    <li key={item.id} className="space-y-3 px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {item.description}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono">{item.toolName}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>requested by {item.requestedBy}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{formatRelativeTime(item.createdAt)}</span>
                          </p>
                        </div>
                        <ApprovalStatusText status={item.status} />
                      </div>
                      <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                        {JSON.stringify(item.payload, null, 2)}
                      </pre>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onDecideApproval(item.id, 'approved')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Approve & execute
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onDecideApproval(item.id, 'denied')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          Deny
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {resolvedApprovals.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
              <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Resolved history
                </h3>
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {resolvedApprovals.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{item.description}</p>
                      <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{item.toolName}</span>
                        {item.resolutionNote && (
                          <>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{item.resolutionNote}</span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <ApprovalStatusText status={item.status} />
                      <span className="text-slate-400 tabular-nums">{formatRelativeTime(item.resolvedAt)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* Tasks tab */}
      {tab === 'tasks' && (
        <div className="space-y-5">
          {tasks.length > 0 && (
            <TaskScanner3D
              nodes={taskNodes}
              activeNodeId={scanningTaskId ?? focusedTaskId ?? tasks[0]?.id ?? null}
              scanning={Boolean(scanningTaskId)}
              scanLabel={
                scanningTaskId
                  ? `Inspecting: ${tasks.find((t) => t.id === scanningTaskId)?.title ?? 'Task'}`
                  : focusedTaskId
                  ? `Selected: ${tasks.find((t) => t.id === focusedTaskId)?.title ?? 'Task'}`
                  : 'Task queue topology'
              }
              scanProgress={scanningTaskId ? 68 : 0}
              heightClass="h-[260px]"
              compact={true}
              onSelectNode={(id) => setFocusedTaskId(id)}
            />
          )}
          <form
            onSubmit={submitTask}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-12 dark:border-slate-800 dark:bg-[#10161d]"
          >
            <div className="sm:col-span-4">
              <label htmlFor="new-task-title" className="sr-only">
                Task title
              </label>
              <input
                id="new-task-title"
                required
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="New task title…"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="new-task-desc" className="sr-only">
                Description
              </label>
              <input
                id="new-task-desc"
                value={taskDesc}
                onChange={(e) => setTaskDesc(e.target.value)}
                placeholder="Short notes (optional)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-2">
              <select
                aria-label="Task priority"
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <select
                aria-label="Assign tool"
                value={taskTool}
                onChange={(e) => setTaskTool(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">No tool</option>
                {tools.map((t) => (
                  <option key={t.id} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-1 flex justify-end">
              <button
                type="submit"
                className="inline-flex h-[38px] w-full items-center justify-center rounded-lg bg-cyan-700 px-3 text-sm font-medium text-white hover:bg-cyan-800"
                aria-label="Add task"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </form>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-5 py-3">Task</th>
                    <th className="px-4 py-3">Priority</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Tool</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {tasks.map((task) => (
                    <tr key={task.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{task.title}</p>
                        {task.description && (
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {task.description}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <PriorityText priority={task.priority} />
                      </td>
                      <td className="px-4 py-3.5">
                        <TaskStatusText status={task.status} />
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {task.assignedTool || '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => triggerTaskScan(task.id)}
                            aria-label={`Scan ${task.title} in 3D`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-cyan-800 hover:bg-cyan-50 dark:border-slate-700 dark:text-cyan-300 dark:hover:bg-cyan-950/50"
                          >
                            <ScanLine className="h-3 w-3" />
                            3D Scan
                          </button>
                          <select
                            aria-label={`Change status for ${task.title}`}
                            value={task.status}
                            onChange={(e) => onUpdateTaskStatus(task.id, e.target.value as TaskStatus)}
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                          >
                            <option value="queued">Queued</option>
                            <option value="in_progress">In progress</option>
                            <option value="completed">Completed</option>
                            <option value="failed">Failed</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => onDeleteTask(task.id)}
                            aria-label={`Delete task ${task.title}`}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Memory & Reminders tab */}
      {tab === 'memory' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Memory store
            </h3>
            <form onSubmit={submitMemory} className="mt-3 flex gap-2">
              <input
                required
                value={memoryContent}
                onChange={(e) => setMemoryContent(e.target.value)}
                placeholder="Save a fact or policy for Dhiyami…"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <select
                aria-label="Memory category"
                value={memoryCategory}
                onChange={(e) => setMemoryCategory(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="ops">ops</option>
                <option value="policy">policy</option>
                <option value="research">research</option>
                <option value="general">general</option>
              </select>
              <button
                type="submit"
                className="rounded-lg bg-cyan-700 px-3 py-2 text-xs font-medium text-white hover:bg-cyan-800 whitespace-nowrap"
              >
                Add
              </button>
            </form>
            <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
              {memories.map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm text-slate-800 dark:text-slate-200">{m.content}</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>{m.category}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{m.source}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{formatRelativeTime(m.createdAt)}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteMemory(m.id)}
                    aria-label="Delete memory note"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#10161d]">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Reminders
            </h3>
            <form onSubmit={submitReminder} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                required
                value={reminderText}
                onChange={(e) => setReminderText(e.target.value)}
                placeholder="Reminder text…"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <input
                value={reminderDue}
                onChange={(e) => setReminderDue(e.target.value)}
                placeholder="Due label"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:w-40 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                className="rounded-lg bg-cyan-700 px-3 py-2 text-xs font-medium text-white hover:bg-cyan-800 whitespace-nowrap"
              >
                Add
              </button>
            </form>
            <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
              {reminders.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 py-3">
                  <label className="flex cursor-pointer items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={r.completed}
                      onChange={() => onToggleReminder(r.id)}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
                    />
                    <span className="min-w-0">
                      <span
                        className={`block text-sm ${
                          r.completed
                            ? 'text-slate-400 line-through dark:text-slate-500'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {r.text}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                        {r.dueAt}
                      </span>
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onDeleteReminder(r.id)}
                    aria-label="Delete reminder"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
