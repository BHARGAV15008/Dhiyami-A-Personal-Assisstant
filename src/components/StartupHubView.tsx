import {
  Bot,
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  FileText,
  Pencil,
  Plus,
  Receipt,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { buildClientSecurityPackMarkdown } from '../../shared/businessOps';
import { computeComplianceSummary } from '../../shared/startupSuite';
import type {
  AppStatePayload,
  ComplianceControl,
  ComplianceFramework,
  ComplianceStatus,
  StartupClient,
  StartupStage,
} from '../../shared/types';
import { api } from '../api';
import { InvoicesTab } from './InvoicesTab';
import type { NavSection } from './Layout';
import { DatasetEconomicsTab, ModelCardsTab, ReleaseGateTab } from './StartupToolsTabs';

type StartupTab = 'clients' | 'compliance' | 'invoices' | 'release' | 'models' | 'tools';

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface StartupHubViewProps {
  appState: AppStatePayload;
  onStateUpdate: (next: AppStatePayload) => void;
  onNavigate: (section: NavSection) => void;
  onOpenAgent: (agentId: string) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

const STAGE_LABELS: Record<StartupStage, string> = {
  lead: 'Lead',
  scoping: 'Scoping',
  active: 'Active Audit',
  retest: 'Retest Due',
  retainer: 'Retainer',
  completed: 'Completed',
};

const FRAMEWORK_LIST: Array<'all' | ComplianceFramework> = [
  'all',
  'SOC 2',
  'ISO 27001',
  'GDPR',
  'EU AI Act',
];

export function StartupHubView({
  appState,
  onStateUpdate,
  onNavigate,
  onOpenAgent,
  onToast,
}: StartupHubViewProps) {
  const [tab, setTab] = useState<StartupTab>('clients');
  const [showAddClient, setShowAddClient] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [clientBusy, setClientBusy] = useState(false);

  // Add client form
  const [clientName, setClientName] = useState('');
  const [industry, setIndustry] = useState('AI SaaS');
  const [contactName, setContactName] = useState('');
  const [stage, setStage] = useState<StartupStage>('scoping');
  const [retainer, setRetainer] = useState('4000');
  const [scopeSummary, setScopeSummary] = useState('');
  const [targetDate, setTargetDate] = useState('');

  // Compliance filters & inline edits
  const [fwFilter, setFwFilter] = useState<'all' | ComplianceFramework>('all');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingCtrlId, setSavingCtrlId] = useState<string | null>(null);

  const clients = appState.startupClients ?? [];
  const controls = appState.complianceControls ?? [];
  const modelCards = appState.modelCards ?? [];

  const complianceSummary = useMemo(() => computeComplianceSummary(controls), [controls]);
  const filteredControls = useMemo(
    () => (fwFilter === 'all' ? controls : controls.filter((c) => c.framework === fwFilter)),
    [controls, fwFilter]
  );

  const activeClients = clients.filter((c) => c.stage !== 'completed').length;
  const totalRetainerUsd = clients
    .filter((c) => c.stage !== 'completed')
    .reduce((sum, c) => sum + (c.monthlyRetainerUsd || 0), 0);
  const retestsDue = clients.filter((c) => c.stage === 'retest').length;

  const resetClientForm = () => {
    setEditingClientId(null);
    setClientName('');
    setIndustry('AI SaaS');
    setContactName('');
    setStage('scoping');
    setRetainer('4000');
    setScopeSummary('');
    setTargetDate('');
    setShowAddClient(false);
  };

  const startEditClient = (client: StartupClient) => {
    setEditingClientId(client.id);
    setClientName(client.name);
    setIndustry(client.industry);
    setContactName(client.contactName ?? '');
    setStage(client.stage);
    setRetainer(String(client.monthlyRetainerUsd ?? 0));
    setScopeSummary(client.scopeSummary);
    setTargetDate(client.targetDate ?? '');
    setShowAddClient(true);
  };

  const handleAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim() || !scopeSummary.trim()) {
      onToast('Client name and engagement scope are required.', 'error');
      return;
    }
    setClientBusy(true);
    try {
      const payload = {
        name: clientName.trim(),
        industry: industry.trim() || 'Tech Startup',
        contactName: contactName.trim(),
        stage,
        monthlyRetainerUsd: Math.max(0, Number(retainer) || 0),
        scopeSummary: scopeSummary.trim(),
        targetDate: targetDate.trim() || undefined,
      };
      if (editingClientId) {
        const res = await api.updateStartupClient(editingClientId, payload);
        onStateUpdate(res.state);
        onToast(`Updated client "${res.client.name}".`);
      } else {
        const res = await api.createStartupClient(payload);
        onStateUpdate(res.state);
        onToast(`Added client "${res.client.name}".`);
      }
      resetClientForm();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save client.', 'error');
    } finally {
      setClientBusy(false);
    }
  };

  const handleStageChange = async (client: StartupClient, nextStage: StartupStage) => {
    try {
      const res = await api.updateStartupClient(client.id, { stage: nextStage });
      onStateUpdate(res.state);
      onToast(`${client.name} moved to ${STAGE_LABELS[nextStage]}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update stage.', 'error');
    }
  };

  const handleDeleteClient = async (client: StartupClient) => {
    try {
      const res = await api.deleteStartupClient(client.id);
      onStateUpdate(res.state);
      onToast(`Removed client "${client.name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to remove client.', 'error');
    }
  };

  const handleUpdateControl = async (
    ctrl: ComplianceControl,
    patch: { status?: ComplianceStatus; evidenceNote?: string }
  ) => {
    setSavingCtrlId(ctrl.id);
    try {
      const res = await api.updateComplianceControl(ctrl.id, patch);
      onStateUpdate(res.state);
      if (patch.evidenceNote !== undefined) {
        setNoteDrafts((prev) => {
          const next = { ...prev };
          delete next[ctrl.id];
          return next;
        });
      }
      onToast(`Updated ${ctrl.framework} ${ctrl.code}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update control.', 'error');
    } finally {
      setSavingCtrlId(null);
    }
  };

  const handleExportClientPack = (client: StartupClient) => {
    const md = buildClientSecurityPackMarkdown({
      client,
      controls,
      modelCards,
    });
    const slug = client.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
    downloadMarkdown(`${slug}-security-pack.md`, md);
    onToast(`Exported security pack for "${client.name}".`);
  };

  const tabs: Array<{ id: StartupTab; label: string; icon: typeof Briefcase }> = [
    { id: 'clients', label: 'Clients', icon: Briefcase },
    { id: 'compliance', label: 'Compliance', icon: ShieldCheck },
    { id: 'invoices', label: 'Invoices & Quotes', icon: Receipt },
    { id: 'release', label: 'Release Gate', icon: ClipboardCheck },
    { id: 'models', label: 'Model Cards', icon: FileText },
    { id: 'tools', label: 'Dataset & Economics', icon: Database },
  ];

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="no-print flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Startup Hub
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage AI/ML &amp; security client engagements, compliance readiness, pre-release gates, model cards, and SaaS margins.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenAgent('agent-compliance-lead')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Bot className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
            Compliance Lead
          </button>
          <button
            type="button"
            onClick={() => onOpenAgent('agent-ai-product-lead')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Bot className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
            AI Product Lead
          </button>
        </div>
      </div>

      {/* KPI summary */}
      <div className="no-print grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active clients</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {activeClients}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Monthly retainer</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            ${totalRetainerUsd.toLocaleString()}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Retests due</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">
            {retestsDue}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Compliance readiness</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-cyan-800 dark:text-cyan-300">
            {complianceSummary.overallPercent}%
          </p>
        </div>
      </div>

      {/* Tab bar */}
      <div
        role="tablist"
        aria-label="Startup Hub sections"
        className="no-print flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800"
      >
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'border-cyan-700 text-cyan-800 dark:border-cyan-400 dark:text-cyan-300'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* CLIENTS TAB */}
      {tab === 'clients' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Track authorized engagements, retainers, and target sign-off dates.
            </p>
            <button
              type="button"
              onClick={() => {
                if (showAddClient) resetClientForm();
                else setShowAddClient(true);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {showAddClient ? 'Close form' : 'Add client'}
            </button>
          </div>

          {showAddClient && (
            <form
              onSubmit={handleAddClient}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-[#10161d]"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="cli-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Client / startup name
                  </label>
                  <input
                    id="cli-name"
                    required
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="e.g. NovaML Labs"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="cli-industry" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Industry
                  </label>
                  <input
                    id="cli-industry"
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="cli-contact" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Contact person
                  </label>
                  <input
                    id="cli-contact"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="e.g. CTO / Security Lead"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="cli-stage" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Stage
                  </label>
                  <select
                    id="cli-stage"
                    value={stage}
                    onChange={(e) => setStage(e.target.value as StartupStage)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {Object.entries(STAGE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cli-retainer" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Monthly retainer (USD)
                  </label>
                  <input
                    id="cli-retainer"
                    type="number"
                    min={0}
                    value={retainer}
                    onChange={(e) => setRetainer(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="cli-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Target date
                  </label>
                  <input
                    id="cli-date"
                    type="date"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="cli-scope" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Authorized engagement scope
                </label>
                <textarea
                  id="cli-scope"
                  required
                  rows={2}
                  value={scopeSummary}
                  onChange={(e) => setScopeSummary(e.target.value)}
                  placeholder="e.g. OpenAPI review, SBOM hygiene, SOC 2 gap prep, and Model Card sign-off."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={resetClientForm}
                  className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={clientBusy}
                  className="h-8 rounded-lg bg-cyan-700 px-4 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-60"
                >
                  {clientBusy ? 'Saving...' : editingClientId ? 'Update client' : 'Save client'}
                </button>
              </div>
            </form>
          )}

          {clients.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-400">
              No clients yet. Add your first startup engagement above.
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#10161d]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Client</th>
                      <th className="px-4 py-3">Scope</th>
                      <th className="px-4 py-3">Stage</th>
                      <th className="px-4 py-3 text-right">Retainer</th>
                      <th className="px-4 py-3">Target</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {clients.map((client) => (
                      <tr key={client.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{client.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {client.industry}
                            {client.contactName ? ` · ${client.contactName}` : ''}
                          </p>
                        </td>
                        <td className="max-w-xs px-4 py-3.5 align-top text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {client.scopeSummary}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <select
                            aria-label={`Stage for ${client.name}`}
                            value={client.stage}
                            onChange={(e) => void handleStageChange(client, e.target.value as StartupStage)}
                            className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-slate-800 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            {Object.entries(STAGE_LABELS).map(([k, lbl]) => (
                              <option key={k} value={k}>
                                {lbl}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3.5 text-right align-top font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          ${client.monthlyRetainerUsd.toLocaleString()}/mo
                        </td>
                        <td className="px-4 py-3.5 align-top font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                          {client.targetDate || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right align-top">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditClient(client)}
                              aria-label={`Edit client ${client.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-cyan-700 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportClientPack(client)}
                              aria-label={`Export security pack for ${client.name}`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              Pack
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteClient(client)}
                              aria-label={`Delete client ${client.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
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
          )}
        </div>
      )}

      {/* COMPLIANCE TAB */}
      {tab === 'compliance' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {complianceSummary.byFramework.map((fw) => (
              <div
                key={fw.framework}
                className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {fw.framework}
                  </p>
                  <span className="font-mono text-sm font-semibold tabular-nums text-cyan-800 dark:text-cyan-300">
                    {fw.percent}%
                  </span>
                </div>
                <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-cyan-600 transition-all duration-300"
                    style={{ width: `${fw.percent}%` }}
                  />
                </div>
                <p className="mt-2 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  Pass {fw.passing} · Active {fw.inProgress} · Gap {fw.gap}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {FRAMEWORK_LIST.map((fw) => (
                <button
                  key={fw}
                  type="button"
                  onClick={() => setFwFilter(fw)}
                  className={`h-8 rounded-lg border px-3 text-xs font-medium transition-colors ${
                    fwFilter === fw
                      ? 'border-cyan-600 bg-cyan-50 text-cyan-800 dark:border-cyan-500 dark:bg-cyan-950/50 dark:text-cyan-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {fw === 'all' ? 'All frameworks' : fw}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
              Open Security Audits
            </button>
          </div>

          <div className="space-y-3">
            {filteredControls.map((ctrl) => {
              const draftNote = noteDrafts[ctrl.id] ?? ctrl.evidenceNote;
              const isDirty = noteDrafts[ctrl.id] !== undefined && noteDrafts[ctrl.id] !== ctrl.evidenceNote;
              return (
                <div
                  key={ctrl.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        <span className="mr-2 font-mono text-xs text-cyan-800 dark:text-cyan-300">
                          {ctrl.framework} · {ctrl.code}
                        </span>
                        {ctrl.title}
                      </p>
                      {ctrl.mappedTool && (
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Mapped tool: {ctrl.mappedTool}
                        </p>
                      )}
                    </div>
                    <select
                      aria-label={`Status for ${ctrl.framework} ${ctrl.code}`}
                      value={ctrl.status}
                      disabled={savingCtrlId === ctrl.id}
                      onChange={(e) =>
                        void handleUpdateControl(ctrl, { status: e.target.value as ComplianceStatus })
                      }
                      className={`h-8 rounded-lg border px-2.5 text-xs font-medium focus:outline-none ${
                        ctrl.status === 'passing'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : ctrl.status === 'in_progress'
                            ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                            : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                      }`}
                    >
                      <option value="passing">Passing</option>
                      <option value="in_progress">In Progress</option>
                      <option value="gap">Gap</option>
                    </select>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Evidence note for ${ctrl.framework} ${ctrl.code}`}
                      value={draftNote}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({ ...prev, [ctrl.id]: e.target.value }))
                      }
                      placeholder="Add evidence note or link..."
                      className="h-8 min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    />
                    {isDirty && (
                      <button
                        type="button"
                        disabled={savingCtrlId === ctrl.id}
                        onClick={() => void handleUpdateControl(ctrl, { evidenceNote: draftNote })}
                        className="h-8 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-60"
                      >
                        Save note
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* INVOICES & QUOTES TAB */}
      {tab === 'invoices' && (
        <InvoicesTab
          invoices={appState.invoices ?? []}
          clients={clients}
          leads={appState.freelanceLeads ?? []}
          onStateUpdate={onStateUpdate}
          onToast={onToast}
        />
      )}

      {/* RELEASE GATE TAB */}
      {tab === 'release' && <ReleaseGateTab onToast={onToast} />}

      {/* MODEL CARDS TAB */}
      {tab === 'models' && (
        <ModelCardsTab modelCards={modelCards} onStateUpdate={onStateUpdate} onToast={onToast} />
      )}

      {/* DATASET PII & UNIT ECONOMICS TAB */}
      {tab === 'tools' && <DatasetEconomicsTab />}
    </div>
  );
}
