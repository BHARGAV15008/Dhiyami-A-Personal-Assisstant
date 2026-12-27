import {
  Download,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ToolDefinition, WorkflowDefinition, WorkflowRunRecord } from '../../shared/types';
import { ExecutionStatusText, formatRelativeTime, formatShortTimestamp } from './StatusText';
import { TaskScanner3D, type ScanNodeItem } from './TaskScanner3D';

interface WorkflowsViewProps {
  workflows: WorkflowDefinition[];
  workflowRuns: WorkflowRunRecord[];
  tools: ToolDefinition[];
  onRunWorkflow: (id: string, inputs: Record<string, string>) => Promise<WorkflowRunRecord>;
  onCreateWorkflow: (payload: Record<string, unknown>) => Promise<void>;
  onDeleteWorkflow: (id: string) => Promise<void>;
  onExportToml: (id: string) => Promise<string>;
}

export function WorkflowsView({
  workflows,
  workflowRuns,
  tools,
  onRunWorkflow,
  onCreateWorkflow,
  onDeleteWorkflow,
  onExportToml,
}: WorkflowsViewProps) {
  const [selectedId, setSelectedId] = useState<string>(workflows[0]?.id ?? '');
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [latestRun, setLatestRun] = useState<WorkflowRunRecord | null>(null);
  const [tomlPreview, setTomlPreview] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Create modal state
  const [wfName, setWfName] = useState('');
  const [wfSlug, setWfSlug] = useState('');
  const [wfDesc, setWfDesc] = useState('');
  const [wfStepTool, setWfStepTool] = useState('notes_to_todos');
  const [wfStepLabel, setWfStepLabel] = useState('Extract action items');
  const [wfStepArgs, setWfStepArgs] = useState('{"text": "{input}"}');
  const [wfStepKey, setWfStepKey] = useState('result');
  const [createError, setCreateError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selected = workflows.find((w) => w.id === selectedId) ?? workflows[0] ?? null;

  useEffect(() => {
    if (!selected) return;
    setSelectedId(selected.id);
    const defaults: Record<string, string> = {};
    for (const v of selected.inputVariables) {
      defaults[v.name] = v.defaultValue;
    }
    setInputs(defaults);
    setRunError(null);
    const prior = workflowRuns.find((r) => r.workflowId === selected.id) ?? null;
    setLatestRun(prior);
  }, [selected?.id, workflows.length]);

  const handleRun = async () => {
    if (!selected) return;
    setRunning(true);
    setRunError(null);
    try {
      const record = await onRunWorkflow(selected.id, inputs);
      setLatestRun(record);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Workflow execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleExport = async () => {
    if (!selected) return;
    const text = await onExportToml(selected.id);
    setTomlPreview(text);
  };

  const handleDownloadToml = () => {
    if (!tomlPreview || !selected) return;
    const blob = new Blob([tomlPreview], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selected.slug}.toml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setSaving(true);
    try {
      await onCreateWorkflow({
        name: wfName.trim(),
        slug: wfSlug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, ''),
        description: wfDesc.trim(),
        inputVariables: [{ name: 'input', label: 'Primary input', defaultValue: '' }],
        steps: [
          {
            toolName: wfStepTool,
            label: wfStepLabel.trim() || 'Step 1',
            argumentsTemplate: wfStepArgs.trim(),
            outputKey: wfStepKey.trim() || 'result',
          },
        ],
      });
      setWfName('');
      setWfSlug('');
      setWfDesc('');
      setCreateOpen(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create workflow.');
    } finally {
      setSaving(false);
    }
  };

  const toolChoices = ['think', ...tools.filter((t) => t.safetyTier !== 'blocked').map((t) => t.name)];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Workflows
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Multi-step Dhiyami skill pipelines with variable inputs, step traces, and TOML export.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New workflow
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left workflow list */}
        <aside className="lg:col-span-4 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
            {workflows.length} pipelines
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {workflows.map((wf) => {
              const active = wf.id === selected?.id;
              return (
                <li key={wf.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(wf.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      active
                        ? 'bg-cyan-50/80 dark:bg-cyan-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <p
                      className={`text-sm font-medium ${
                        active
                          ? 'text-cyan-900 dark:text-cyan-300'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {wf.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{wf.slug}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{wf.steps.length} {wf.steps.length === 1 ? 'step' : 'steps'}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{wf.runCount} {wf.runCount === 1 ? 'run' : 'runs'}</span>
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Right detail pane */}
        <div className="lg:col-span-8 space-y-5">
          {!selected ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-slate-800 dark:bg-[#10161d]">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No workflows configured</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Create a custom workflow pipeline to chain tools together.
              </p>
            </div>
          ) : (
            <>
              <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#10161d]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {selected.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{selected.slug}.toml</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{selected.source}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>Last run {formatRelativeTime(selected.lastRunAt)}</span>
                    </p>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                      {selected.description}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExport}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Export TOML
                    </button>
                    {selected.source === 'custom' && (
                      <button
                        type="button"
                        onClick={() => onDeleteWorkflow(selected.id)}
                        aria-label={`Delete ${selected.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Steps chain */}
                <div className="mt-5 border-t border-slate-200 pt-5 dark:border-slate-800">
                  <h4 className="text-xs font-medium text-slate-500 dark:text-slate-400">Pipeline steps</h4>
                  <ol className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {selected.steps.map((step, index) => (
                      <li key={step.id} className="px-4 py-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {index + 1}. {step.label}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            <span className="font-mono text-cyan-800 dark:text-cyan-400">{step.toolName}</span>
                            <span className="mx-1.5" aria-hidden="true">→</span>
                            <span className="font-mono">{step.outputKey}</span>
                          </span>
                        </div>
                        <p className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {step.argumentsTemplate}
                        </p>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* 3D Pipeline visualizer */}
                <div className="mt-5">
                  <TaskScanner3D
                    nodes={selected.steps.map((s): ScanNodeItem => {
                      const prev = latestRun?.stepResults.find((sr) => sr.stepId === s.id);
                      return {
                        id: s.id,
                        label: s.label,
                        category: s.toolName,
                        status: running
                          ? 'scanning'
                          : prev?.status === 'ok'
                          ? 'completed'
                          : prev?.status === 'error'
                          ? 'error'
                          : 'queued',
                      };
                    })}
                    scanning={running}
                    scanLabel={running ? `Executing ${selected.name}` : `${selected.name} pipeline topology`}
                    scanProgress={running ? 62 : 0}
                    heightClass="h-[220px]"
                    compact={true}
                  />
                </div>

                {/* Input variables form */}
                <div className="mt-5 space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
                  <h4 className="text-xs font-medium text-slate-500 dark:text-slate-400">Run inputs</h4>
                  {selected.inputVariables.map((v) => (
                    <div key={v.name}>
                      <label
                        htmlFor={`wf-var-${v.name}`}
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        {v.label} <span className="font-mono text-slate-400">({`{${v.name}}`})</span>
                      </label>
                      {(v.defaultValue.includes('\n') || v.defaultValue.length > 80) ? (
                        <textarea
                          id={`wf-var-${v.name}`}
                          rows={3}
                          value={inputs[v.name] ?? ''}
                          onChange={(e) => setInputs((prev) => ({ ...prev, [v.name]: e.target.value }))}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      ) : (
                        <input
                          id={`wf-var-${v.name}`}
                          value={inputs[v.name] ?? ''}
                          onChange={(e) => setInputs((prev) => ({ ...prev, [v.name]: e.target.value }))}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      )}
                    </div>
                  ))}

                  {runError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                      {runError}
                    </div>
                  )}

                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={running}
                      onClick={handleRun}
                      className="inline-flex items-center gap-2 rounded-lg bg-cyan-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Play className="h-4 w-4" aria-hidden="true" />
                      {running ? 'Running workflow…' : 'Run workflow'}
                    </button>
                  </div>
                </div>
              </section>

              {/* Latest run output */}
              {latestRun && (
                <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#10161d]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                    <div>
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Latest execution output
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatShortTimestamp(latestRun.startedAt)} · {latestRun.totalDurationMs}ms total
                      </p>
                    </div>
                    <ExecutionStatusText status={latestRun.status} />
                  </div>

                  <div className="mt-4 space-y-3">
                    {latestRun.stepResults.map((sr) => (
                      <div key={sr.stepId} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {sr.label}{' '}
                            <span className="font-mono text-slate-500">({sr.toolName})</span>
                          </span>
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-slate-500 tabular-nums">{sr.durationMs}ms</span>
                            <ExecutionStatusText status={sr.status} />
                          </div>
                        </div>
                        <pre className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                          {sr.output}
                        </pre>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {/* TOML Export Modal */}
      {tomlPreview && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="toml-export-title">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h3 id="toml-export-title" className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {selected.slug}.toml
              </h3>
              <button
                type="button"
                onClick={() => setTomlPreview(null)}
                aria-label="Close TOML preview"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-6">
              <pre className="max-h-80 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                {tomlPreview}
              </pre>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTomlPreview(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleDownloadToml}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download file
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Workflow Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="create-wf-title">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h3 id="create-wf-title" className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Create custom workflow
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4 p-6">
              {createError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {createError}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="wf-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Name
                  </label>
                  <input
                    id="wf-name"
                    required
                    value={wfName}
                    onChange={(e) => {
                      setWfName(e.target.value);
                      if (!wfSlug) {
                        setWfSlug(
                          e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '-')
                            .replace(/^-+|-+$/g, '')
                        );
                      }
                    }}
                    placeholder="Release Triage"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="wf-slug" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Slug
                  </label>
                  <input
                    id="wf-slug"
                    required
                    value={wfSlug}
                    onChange={(e) => setWfSlug(e.target.value)}
                    placeholder="release-triage"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="wf-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Description
                </label>
                <input
                  id="wf-desc"
                  required
                  value={wfDesc}
                  onChange={(e) => setWfDesc(e.target.value)}
                  placeholder="Extract urgent items from release channel notes."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="wf-step-tool" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Step tool
                  </label>
                  <select
                    id="wf-step-tool"
                    value={wfStepTool}
                    onChange={(e) => setWfStepTool(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {toolChoices.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="wf-step-key" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Output key
                  </label>
                  <input
                    id="wf-step-key"
                    required
                    value={wfStepKey}
                    onChange={(e) => setWfStepKey(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="wf-step-label" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Step label
                </label>
                <input
                  id="wf-step-label"
                  required
                  value={wfStepLabel}
                  onChange={(e) => setWfStepLabel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="wf-step-args" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Arguments template JSON (use {'{input}'})
                </label>
                <textarea
                  id="wf-step-args"
                  rows={3}
                  value={wfStepArgs}
                  onChange={(e) => setWfStepArgs(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save workflow'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
