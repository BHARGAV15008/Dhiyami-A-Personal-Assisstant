import {
  ChevronDown,
  ChevronRight,
  Download,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ToolRunOutcome } from '../../server/toolExecutor';
import { ReportMarkdown } from './ReportMarkdown';
import { ScanReportModal } from './ScanReportModal';
import { slugifyToolName } from '../../shared/rules';
import type {
  SafetyTier,
  ToolCategory,
  ToolDefinition,
  ToolKind,
  TransformOperation,
} from '../../shared/types';
import { ExecutionStatusText, formatRelativeTime, SafetyTierText } from './StatusText';

interface ToolsViewProps {
  tools: ToolDefinition[];
  createModalOpen: boolean;
  onCloseCreateModal: () => void;
  onOpenCreateModal: () => void;
  onCreateTool: (payload: Record<string, unknown>) => Promise<void>;
  onToggleTool: (tool: ToolDefinition) => Promise<void>;
  onDeleteTool: (id: string) => Promise<void>;
  onTestTool: (id: string, args: Record<string, unknown>) => Promise<ToolRunOutcome>;
}

const KIND_FILTERS: Array<{ id: 'all' | ToolKind; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'builtin', label: 'Built-in' },
  { id: 'http', label: 'HTTP' },
  { id: 'template', label: 'Template' },
  { id: 'transform', label: 'Transform' },
];

export function ToolsView({
  tools,
  createModalOpen,
  onCloseCreateModal,
  onOpenCreateModal,
  onCreateTool,
  onToggleTool,
  onDeleteTool,
  onTestTool,
}: ToolsViewProps) {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | ToolKind>('all');
  const [domainFilter, setDomainFilter] = useState<'all' | 'cybersecurity' | 'ai_ml' | 'general'>('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [testingTool, setTestingTool] = useState<ToolDefinition | null>(null);
  const [testArgsJson, setTestArgsJson] = useState('{}');
  const [testResult, setTestResult] = useState<ToolRunOutcome | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [testRunning, setTestRunning] = useState(false);

  // Create form state
  const [displayName, setDisplayName] = useState('');
  const [toolName, setToolName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<'http' | 'template' | 'transform'>('http');
  const [category, setCategory] = useState<ToolCategory>('integration');
  const [safetyTier, setSafetyTier] = useState<SafetyTier>('auto');
  const [httpMethod, setHttpMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [httpUrl, setHttpUrl] = useState('https://api.github.com/repos/{owner}/{repo}');
  const [httpBody, setHttpBody] = useState('');
  const [templateText, setTemplateText] = useState('{"title":"{title}","owner":"{owner}"}');
  const [templateFormat, setTemplateFormat] = useState<'text' | 'json'>('json');
  const [transformOp, setTransformOp] = useState<TransformOperation>('text_stats');
  const [schemaText, setSchemaText] = useState(
    JSON.stringify(
      {
        type: 'object',
        properties: {
          owner: { type: 'string', description: 'Repository owner' },
          repo: { type: 'string', description: 'Repository name' },
        },
        required: ['owner', 'repo'],
      },
      null,
      2
    )
  );
  const [createError, setCreateError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const resolveToolDomain = (t: ToolDefinition): 'cybersecurity' | 'ai_ml' | 'general' => {
    if (t.domain) return t.domain;
    if (t.category === 'security') return 'cybersecurity';
    if (t.category === 'ai_ml') return 'ai_ml';
    return 'general';
  };

  const resolveToolGroup = (t: ToolDefinition): string => {
    if (t.group && t.group.trim()) return t.group.trim();
    const dom = resolveToolDomain(t);
    if (dom === 'cybersecurity') return 'Core Defensive Security Tools';
    if (dom === 'ai_ml') return 'Core AI / ML Tools';
    return `Core ${t.category.charAt(0).toUpperCase()}${t.category.slice(1)} Tools`;
  };

  const securityGroupLabels = useMemo(
    () =>
      Array.from(
        new Set(tools.filter((t) => resolveToolDomain(t) === 'cybersecurity').map(resolveToolGroup))
      ).sort(),
    [tools]
  );

  const availableGroups = useMemo(() => {
    const scope = domainFilter === 'all' ? tools : tools.filter((t) => resolveToolDomain(t) === domainFilter);
    return Array.from(new Set(scope.map(resolveToolGroup))).sort();
  }, [tools, domainFilter]);

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tools.filter((t) => {
      if (kindFilter !== 'all' && t.kind !== kindFilter) return false;
      const dom = resolveToolDomain(t);
      if (domainFilter !== 'all' && dom !== domainFilter) return false;
      const grp = resolveToolGroup(t);
      if (groupFilter !== 'all' && grp !== groupFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.displayName.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        grp.toLowerCase().includes(q)
      );
    });
  }, [tools, search, kindFilter, domainFilter, groupFilter]);

  const groupedTools = useMemo(() => {
    const map = new Map<string, ToolDefinition[]>();
    for (const t of filteredTools) {
      const grp = resolveToolGroup(t);
      const list = map.get(grp) ?? [];
      list.push(t);
      map.set(grp, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredTools]);

  const isGroupExpanded = (grp: string, idx: number): boolean => {
    if (search.trim() || groupFilter !== 'all') return true;
    if (grp in expandedGroups) return expandedGroups[grp];
    return idx < 2;
  };

  const openTester = (tool: ToolDefinition) => {
    setTestingTool(tool);
    setTestArgsJson(JSON.stringify(tool.sampleArgs ?? {}, null, 2));
    setTestResult(null);
    setTestError(null);
  };

  const runTest = async () => {
    if (!testingTool) return;
    setTestError(null);
    let parsed: Record<string, unknown>;
    try {
      const value = JSON.parse(testArgsJson);
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        setTestError('Arguments must be a JSON object.');
        return;
      }
      parsed = value as Record<string, unknown>;
    } catch {
      setTestError('Arguments must be valid JSON.');
      return;
    }

    setTestRunning(true);
    try {
      const outcome = await onTestTool(testingTool.id, parsed);
      setTestResult(outcome);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Test execution failed.');
    } finally {
      setTestRunning(false);
    }
  };

  const handleKindChange = (nextKind: 'http' | 'template' | 'transform') => {
    setKind(nextKind);
    if (nextKind === 'http') {
      setSchemaText(
        JSON.stringify(
          {
            type: 'object',
            properties: {
              owner: { type: 'string', description: 'Repository owner' },
              repo: { type: 'string', description: 'Repository name' },
            },
            required: ['owner', 'repo'],
          },
          null,
          2
        )
      );
    } else if (nextKind === 'template') {
      setSchemaText(
        JSON.stringify(
          {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Title field' },
              owner: { type: 'string', description: 'Assignee or owner' },
            },
            required: ['title'],
          },
          null,
          2
        )
      );
    } else {
      setSchemaText(
        JSON.stringify(
          {
            type: 'object',
            properties: {
              text: { type: 'string', description: 'Input text to transform' },
            },
            required: ['text'],
          },
          null,
          2
        )
      );
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    let parsedSchema: Record<string, unknown>;
    try {
      parsedSchema = JSON.parse(schemaText) as Record<string, unknown>;
      if (parsedSchema.type !== 'object' || typeof parsedSchema.properties !== 'object') {
        setCreateError('Schema must be a JSON Schema object with a "properties" map.');
        return;
      }
    } catch {
      setCreateError('Parameter schema must be valid JSON.');
      return;
    }

    const payload: Record<string, unknown> = {
      name: slugifyToolName(toolName || displayName),
      displayName: displayName.trim(),
      description: description.trim(),
      category,
      kind,
      safetyTier,
      enabled: true,
      parameters: parsedSchema,
    };

    if (kind === 'http') {
      payload.httpConfig = {
        method: httpMethod,
        url: httpUrl.trim(),
        ...(httpBody.trim() ? { bodyTemplate: httpBody.trim() } : {}),
      };
    } else if (kind === 'template') {
      payload.templateConfig = {
        template: templateText,
        outputFormat: templateFormat,
      };
    } else {
      payload.transformConfig = {
        operation: transformOp,
      };
    }

    setSaving(true);
    try {
      await onCreateTool(payload);
      setDisplayName('');
      setToolName('');
      setDescription('');
      onCloseCreateModal();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to save custom tool.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Custom tool registry
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Add HTTP webhooks, structured templates, or deterministic transforms and bind them to Dhiyami.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setScanModalOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-cyan-600/50 bg-cyan-50 px-3.5 py-2 text-sm font-medium text-cyan-800 transition-colors hover:bg-cyan-100 whitespace-nowrap dark:border-cyan-500/40 dark:bg-cyan-950/50 dark:text-cyan-200 dark:hover:bg-cyan-950"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            Scan Report
          </button>
          <button
            type="button"
            onClick={onOpenCreateModal}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Tool
          </button>
        </div>
      </div>

      {/* Domain + Filter bar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-nowrap items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70" role="tablist" aria-label="Filter tools by domain">
            {([
              { id: 'all', label: 'All' },
              { id: 'cybersecurity', label: 'Cybersecurity' },
              { id: 'ai_ml', label: 'AI / ML' },
              { id: 'general', label: 'Core & Custom' },
            ] as const).map((df) => {
              const count = df.id === 'all' ? tools.length : tools.filter((t) => resolveToolDomain(t) === df.id).length;
              return (
                <button
                  key={df.id}
                  type="button"
                  role="tab"
                  aria-selected={domainFilter === df.id}
                  onClick={() => {
                    setDomainFilter(df.id);
                    setGroupFilter('all');
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    domainFilter === df.id
                      ? 'bg-white text-cyan-800 shadow-sm dark:bg-[#10161d] dark:text-cyan-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {df.label} <span className="ml-1 font-mono text-[11px] opacity-75 tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70">
            {KIND_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setKindFilter(f.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  kindFilter === f.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-[#10161d] dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <label htmlFor="tool-search" className="sr-only">
                Search tools
              </label>
              <input
                id="tool-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tools, groups, checks…"
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-100"
              />
            </div>
            <label htmlFor="tool-group-filter" className="sr-only">
              Filter tools by group
            </label>
            <select
              id="tool-group-filter"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-200"
            >
              <option value="all">All groups ({availableGroups.length})</option>
              {availableGroups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <button
              type="button"
              onClick={() => {
                const all: Record<string, boolean> = {};
                for (const [grp] of groupedTools) all[grp] = true;
                setExpandedGroups(all);
              }}
              className="hover:text-cyan-700 dark:hover:text-cyan-400"
            >
              Expand all
            </button>
            <button
              type="button"
              onClick={() => {
                const all: Record<string, boolean> = {};
                for (const [grp] of groupedTools) all[grp] = false;
                setExpandedGroups(all);
              }}
              className="hover:text-cyan-700 dark:hover:text-cyan-400"
            >
              Collapse all
            </button>
            <span>
              {filteredTools.length} / {tools.length} in {groupedTools.length} groups
            </span>
          </div>
        </div>
      </div>

      {/* Grouped Tool Accordions */}
      <div className="space-y-3">
        {groupedTools.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-slate-800 dark:bg-[#10161d]">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No matching tools</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Try clearing your filter or create a new custom tool integration.
            </p>
          </div>
        ) : (
          groupedTools.map(([groupName, groupList], groupIdx) => {
            const expanded = isGroupExpanded(groupName, groupIdx);
            return (
              <div
                key={groupName}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]"
              >
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpandedGroups((prev) => ({ ...prev, [groupName]: !expanded }))}
                  className="flex w-full items-center justify-between gap-2 bg-slate-50/80 px-5 py-3 text-left dark:bg-slate-900/50"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {expanded ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                    )}
                    <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {groupName}
                    </span>
                  </span>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {groupList.length} tools
                  </span>
                </button>

                {expanded && (
                  <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="px-5 py-2.5">Tool</th>
                          <th className="px-4 py-2.5">Type</th>
                          <th className="px-4 py-2.5">Safety</th>
                          <th className="px-4 py-2.5 text-right">Runs</th>
                          <th className="px-4 py-2.5 text-right">Enabled</th>
                          <th className="px-5 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {groupList.map((tool) => (
                          <tr key={tool.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-5 py-3">
                              <p className="font-medium text-slate-900 dark:text-slate-100">{tool.displayName}</p>
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                <span className="font-mono">{tool.name}</span>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span>{tool.category}</span>
                              </p>
                              <p className="mt-1 max-w-lg text-xs text-slate-600 dark:text-slate-400">
                                {tool.description}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {tool.kind}
                            </td>
                            <td className="px-4 py-3">
                              <SafetyTierText tier={tool.safetyTier} />
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                              <div>{tool.runCount}</div>
                              <div className="font-sans text-[11px] text-slate-400">
                                {formatRelativeTime(tool.lastRunAt)}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={tool.enabled}
                                aria-label={`Toggle ${tool.displayName}`}
                                disabled={tool.safetyTier === 'blocked'}
                                onClick={() => onToggleTool(tool)}
                                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 disabled:opacity-40 ${
                                  tool.enabled ? 'bg-cyan-700' : 'bg-slate-300 dark:bg-slate-700'
                                }`}
                              >
                                <span
                                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                    tool.enabled ? 'translate-x-4.5' : 'translate-x-0.5'
                                  }`}
                                />
                              </button>
                            </td>
                            <td className="px-5 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openTester(tool)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  <Play className="h-3 w-3" aria-hidden="true" />
                                  Run
                                </button>
                                {!tool.isBuiltin && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteTool(tool.id)}
                                    aria-label={`Delete ${tool.displayName}`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Create Tool Modal */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="new-tool-title">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h3 id="new-tool-title" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Create custom tool
              </h3>
              <button
                type="button"
                onClick={onCloseCreateModal}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 p-6">
              {createError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {createError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="tool-display-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Display name
                  </label>
                  <input
                    id="tool-display-name"
                    required
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      if (!toolName) setToolName(slugifyToolName(e.target.value));
                    }}
                    placeholder="GitHub Repo Stats"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="tool-id-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tool identifier
                  </label>
                  <input
                    id="tool-id-name"
                    required
                    value={toolName}
                    onChange={(e) => setToolName(e.target.value)}
                    placeholder="github_repo_stats"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="tool-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Description
                </label>
                <textarea
                  id="tool-desc"
                  required
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what this tool does so the assistant knows when to invoke it."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="tool-kind" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Execution type
                  </label>
                  <select
                    id="tool-kind"
                    value={kind}
                    onChange={(e) => handleKindChange(e.target.value as 'http' | 'template' | 'transform')}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="http">HTTP request</option>
                    <option value="template">Template formatter</option>
                    <option value="transform">Safe transform</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="tool-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Category
                  </label>
                  <select
                    id="tool-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ToolCategory)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="security">security</option>
                    <option value="ai_ml">ai_ml</option>
                    <option value="integration">integration</option>
                    <option value="developer">developer</option>
                    <option value="productivity">productivity</option>
                    <option value="automation">automation</option>
                    <option value="research">research</option>
                    <option value="assistant">assistant</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="tool-safety" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Safety tier
                  </label>
                  <select
                    id="tool-safety"
                    value={safetyTier}
                    onChange={(e) => setSafetyTier(e.target.value as SafetyTier)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="auto">Auto (runs immediately)</option>
                    <option value="confirm">Confirm (requires approval)</option>
                    <option value="blocked">Blocked</option>
                  </select>
                </div>
              </div>

              {kind === 'http' && (
                <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <div>
                      <label htmlFor="http-method" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Method
                      </label>
                      <select
                        id="http-method"
                        value={httpMethod}
                        onChange={(e) => setHttpMethod(e.target.value as typeof httpMethod)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <option value="GET">GET</option>
                        <option value="POST">POST</option>
                        <option value="PUT">PUT</option>
                        <option value="PATCH">PATCH</option>
                        <option value="DELETE">DELETE</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label htmlFor="http-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Endpoint URL (use {'{param}'} placeholders)
                      </label>
                      <input
                        id="http-url"
                        required
                        value={httpUrl}
                        onChange={(e) => setHttpUrl(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  {httpMethod !== 'GET' && httpMethod !== 'DELETE' && (
                    <div>
                      <label htmlFor="http-body" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Body template (optional JSON)
                      </label>
                      <textarea
                        id="http-body"
                        rows={3}
                        value={httpBody}
                        onChange={(e) => setHttpBody(e.target.value)}
                        placeholder='{"event":"{event}","message":"{message}"}'
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  )}
                </div>
              )}

              {kind === 'template' && (
                <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <label htmlFor="template-text" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Output template
                    </label>
                    <select
                      aria-label="Template output format"
                      value={templateFormat}
                      onChange={(e) => setTemplateFormat(e.target.value as 'text' | 'json')}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="json">JSON</option>
                      <option value="text">Plain text</option>
                    </select>
                  </div>
                  <textarea
                    id="template-text"
                    rows={3}
                    value={templateText}
                    onChange={(e) => setTemplateText(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              )}

              {kind === 'transform' && (
                <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                  <label htmlFor="transform-op" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Built-in transform operation
                  </label>
                  <select
                    id="transform-op"
                    value={transformOp}
                    onChange={(e) => setTransformOp(e.target.value as TransformOperation)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="text_stats">Text statistics (words, chars, lines)</option>
                    <option value="json_prettify">Parse & validate JSON</option>
                    <option value="extract_action_items">Extract action items & priorities</option>
                    <option value="timestamp_format">Normalize UTC timestamp</option>
                    <option value="base64_encode">Base64 encode text</option>
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="tool-schema" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Parameters JSON Schema
                </label>
                <textarea
                  id="tool-schema"
                  rows={6}
                  value={schemaText}
                  onChange={(e) => setSchemaText(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onCloseCreateModal}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-cyan-700 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save tool'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Test Tool Drawer Modal */}
      {testingTool && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="test-tool-title">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h3 id="test-tool-title" className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Test {testingTool.displayName}
                </h3>
                <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{testingTool.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setTestingTool(null)}
                aria-label="Close test dialog"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-6">
              <div>
                <label htmlFor="test-args-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Arguments JSON
                </label>
                <textarea
                  id="test-args-input"
                  rows={6}
                  value={testArgsJson}
                  onChange={(e) => setTestArgsJson(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {testError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {testError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTestingTool(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={testRunning}
                  onClick={runTest}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {testRunning ? 'Running…' : 'Run test'}
                </button>
              </div>

              {testResult && (
                <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <ExecutionStatusText status={testResult.status} />
                    <span className="font-mono text-slate-500 tabular-nums">{testResult.durationMs}ms</span>
                  </div>
                  {(() => {
                    const out = testResult.output as Record<string, unknown> | null;
                    const md = out && typeof out.markdownReport === 'string' ? out.markdownReport : null;
                    const score = out && typeof out.score === 'number' ? out.score : null;
                    const grade = out && typeof out.grade === 'string' ? out.grade : null;
                    if (!md) {
                      return (
                        <pre className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                          {testResult.error ? testResult.error : JSON.stringify(testResult.output, null, 2)}
                        </pre>
                      );
                    }
                    return (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {score !== null && grade ? `Score ${score}/100 · Grade ${grade}` : 'Structured Report Ready'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `${testingTool.name}-report.md`;
                              a.click();
                              URL.revokeObjectURL(url);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            <Download className="h-3 w-3" />
                            Download .md
                          </button>
                        </div>
                        <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                          <ReportMarkdown content={md} />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ScanReportModal
        open={scanModalOpen}
        onClose={() => setScanModalOpen(false)}
        groups={securityGroupLabels}
      />
    </div>
  );
}
