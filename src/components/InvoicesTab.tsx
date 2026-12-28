import {
  ArrowRightLeft,
  Check,
  Copy,
  Download,
  FilePlus2,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  buildInvoiceDraftFromQuote,
  buildInvoiceMarkdown,
  computeInvoiceTotals,
  summarizeInvoices,
} from '../../shared/businessOps';
import type {
  AppStatePayload,
  FreelanceLead,
  InvoiceDocKind,
  InvoiceLineItem,
  InvoiceRecord,
  InvoiceStatus,
  StartupClient,
} from '../../shared/types';
import { api } from '../api';

interface InvoicesTabProps {
  invoices: InvoiceRecord[];
  clients: StartupClient[];
  leads: FreelanceLead[];
  onStateUpdate: (next: AppStatePayload) => void;
  onToast: (text: string, tone?: 'ok' | 'error') => void;
}

const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  paid: 'Paid',
  overdue: 'Overdue',
};

function todayIso(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function fmtUsd(value: number): string {
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function InvoicesTab({
  invoices,
  clients,
  leads,
  onStateUpdate,
  onToast,
}: InvoicesTabProps) {
  const [selectedId, setSelectedId] = useState<string>(invoices[0]?.id ?? '');
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const [kind, setKind] = useState<InvoiceDocKind>('invoice');
  const [number, setNumber] = useState(`INV-${new Date().getUTCFullYear()}-${String(invoices.length + 1).padStart(3, '0')}`);
  const [issuerName, setIssuerName] = useState('Dhiyami Advisory');
  const [issuerEmail, setIssuerEmail] = useState('technogenius1500@gmail.com');
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [issueDate, setIssueDate] = useState(todayIso(0));
  const [dueDate, setDueDate] = useState(todayIso(14));
  const [taxRatePct, setTaxRatePct] = useState(0);
  const [notes, setNotes] = useState('Payment due within 14 days via bank transfer.');
  const [linkedSource, setLinkedSource] = useState('');
  const [items, setItems] = useState<InvoiceLineItem[]>([
    { description: 'AI / Security Advisory & Implementation', quantity: 1, unitPriceUsd: 2500 },
  ]);

  const summary = useMemo(() => summarizeInvoices(invoices), [invoices]);
  const selected = invoices.find((i) => i.id === selectedId) ?? invoices[0] ?? null;
  const draftTotals = useMemo(() => computeInvoiceTotals(items, taxRatePct), [items, taxRatePct]);
  const selectedTotals = useMemo(
    () => (selected ? computeInvoiceTotals(selected.items, selected.taxRatePct) : null),
    [selected]
  );

  const fillFromClient = (client: StartupClient) => {
    setKind('invoice');
    setClientName(client.name);
    setLinkedSource(client.name);
    setItems([
      {
        description: `${client.name} — ${client.scopeSummary.slice(0, 120)}`,
        quantity: 1,
        unitPriceUsd: client.monthlyRetainerUsd || 2500,
      },
    ]);
    setShowCreate(true);
    onToast(`Loaded "${client.name}" into new invoice.`);
  };

  const fillFromLead = (lead: FreelanceLead) => {
    setKind(lead.stage === 'won' ? 'invoice' : 'quote');
    setClientName(lead.clientName);
    setLinkedSource(lead.projectTitle);
    setItems([
      {
        description: `${lead.projectTitle} (${lead.timeline})`,
        quantity: 1,
        unitPriceUsd: lead.budgetUsd || 2000,
      },
    ]);
    setShowCreate(true);
    onToast(`Loaded "${lead.projectTitle}" into ${lead.stage === 'won' ? 'invoice' : 'quote'}.`);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanItems = items.filter((it) => it.description.trim().length > 0);
    if (!clientName.trim() || cleanItems.length === 0) {
      onToast('Client name and at least one line item are required.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api.createInvoice({
        number: number.trim() || `INV-${Date.now().toString().slice(-4)}`,
        kind,
        status: 'draft',
        issuerName: issuerName.trim() || 'Dhiyami Advisory',
        issuerEmail: issuerEmail.trim() || undefined,
        clientName: clientName.trim(),
        clientEmail: clientEmail.trim() || undefined,
        issueDate,
        dueDate,
        taxRatePct: Number(taxRatePct) || 0,
        items: cleanItems,
        notes: notes.trim(),
        linkedSource: linkedSource.trim() || undefined,
      });
      onStateUpdate(res.state);
      setSelectedId(res.invoice.id);
      setShowCreate(false);
      setClientName('');
      setClientEmail('');
      setLinkedSource('');
      setNumber(`INV-${new Date().getUTCFullYear()}-${String((res.state.invoices?.length ?? 1) + 1).padStart(3, '0')}`);
      onToast(`Created ${res.invoice.kind} ${res.invoice.number}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create document.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (inv: InvoiceRecord, status: InvoiceStatus) => {
    try {
      const res = await api.updateInvoice(inv.id, { status });
      onStateUpdate(res.state);
      onToast(`${inv.number} marked ${STATUS_LABELS[status]}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    }
  };

  const handleConvertQuote = async (quote: InvoiceRecord) => {
    setBusy(true);
    try {
      const existingInvoices = invoices.filter((i) => i.kind === 'invoice').length;
      const draft = buildInvoiceDraftFromQuote(quote, existingInvoices);
      const res = await api.createInvoice(draft);
      onStateUpdate(res.state);
      setSelectedId(res.invoice.id);
      onToast(`Converted ${quote.number} → ${res.invoice.number}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to convert quote.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (inv: InvoiceRecord) => {
    try {
      const res = await api.deleteInvoice(inv.id);
      onStateUpdate(res.state);
      if (selectedId === inv.id) setSelectedId('');
      onToast(`Removed ${inv.number}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete document.', 'error');
    }
  };

  const handleCopyMd = async () => {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(buildInvoiceMarkdown(selected));
      setCopied(true);
      onToast(`${selected.number} copied as Markdown.`);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('Could not copy to clipboard.', 'error');
    }
  };

  const statusTone = (status: InvoiceStatus) =>
    status === 'paid'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
      : status === 'overdue'
        ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
        : status === 'sent'
          ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
          : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300';

  return (
    <div className="space-y-5">
      {/* KPI row */}
      <div className="no-print grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Paid revenue</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            ${summary.paidTotal.toLocaleString()}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Outstanding</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">
            ${summary.outstandingTotal.toLocaleString()}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Overdue</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-rose-700 dark:text-rose-400">
            ${summary.overdueTotal.toLocaleString()}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Draft quotes / invs</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            ${summary.draftTotal.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Actions & Quick Import */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {clients.slice(0, 2).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => fillFromClient(c)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <FilePlus2 className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
              Bill {c.name}
            </button>
          ))}
          {leads.slice(0, 1).map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => fillFromLead(l)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#10161d] dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <FilePlus2 className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
              Quote {l.clientName}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
        >
          <Plus className="h-3.5 w-3.5" />
          {showCreate ? 'Close form' : 'New invoice / quote'}
        </button>
      </div>

      {/* Create form */}
      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="no-print rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-[#10161d]"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="inv-kind" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Type</label>
              <select id="inv-kind" value={kind} onChange={(e) => setKind(e.target.value as InvoiceDocKind)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                <option value="invoice">Invoice</option>
                <option value="quote">Quote</option>
              </select>
            </div>
            <div>
              <label htmlFor="inv-num" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Number</label>
              <input id="inv-num" required value={number} onChange={(e) => setNumber(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
            </div>
            <div>
              <label htmlFor="inv-issue" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Issue date</label>
              <input id="inv-issue" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
            </div>
            <div>
              <label htmlFor="inv-due" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Due date</label>
              <input id="inv-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
            </div>
            <div>
              <label htmlFor="inv-issuer" className="block text-xs font-medium text-slate-700 dark:text-slate-300">From (your startup)</label>
              <input id="inv-issuer" required value={issuerName} onChange={(e) => setIssuerName(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
            </div>
            <div>
              <label htmlFor="inv-issuer-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Your email</label>
              <input id="inv-issuer-email" value={issuerEmail} onChange={(e) => setIssuerEmail(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
            </div>
            <div>
              <label htmlFor="inv-client" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Bill to (client)</label>
              <input id="inv-client" required value={clientName} onChange={(e) => setClientName(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
            </div>
            <div>
              <label htmlFor="inv-tax" className="block text-xs font-medium text-slate-700 dark:text-slate-300">Tax (%)</label>
              <input id="inv-tax" type="number" min={0} max={50} step="0.5" value={taxRatePct} onChange={(e) => setTaxRatePct(Number(e.target.value) || 0)} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Line items</p>
              <button
                type="button"
                onClick={() => setItems((prev) => [...prev, { description: '', quantity: 1, unitPriceUsd: 0 }])}
                className="text-xs font-medium text-cyan-700 hover:text-cyan-800 dark:text-cyan-400"
              >
                + Add row
              </button>
            </div>
            {items.map((row, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <input
                  placeholder="Description"
                  value={row.description}
                  onChange={(e) =>
                    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, description: e.target.value } : it)))
                  }
                  className="col-span-6 h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  min={0.1}
                  step="0.5"
                  aria-label="Quantity"
                  value={row.quantity}
                  onChange={(e) =>
                    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, quantity: Number(e.target.value) || 0 } : it)))
                  }
                  className="col-span-2 h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  min={0}
                  step="1"
                  aria-label="Unit price USD"
                  value={row.unitPriceUsd}
                  onChange={(e) =>
                    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, unitPriceUsd: Number(e.target.value) || 0 } : it)))
                  }
                  className="col-span-3 h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={items.length === 1}
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Remove line item"
                  className="col-span-1 inline-flex h-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <p className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300">
              Total: ${draftTotals.total.toFixed(2)} USD (Subtotal ${draftTotals.subtotal.toFixed(2)} + Tax ${draftTotals.taxAmount.toFixed(2)})
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">Cancel</button>
              <button type="submit" disabled={busy} className="h-8 rounded-lg bg-cyan-700 px-4 text-xs font-medium text-white hover:bg-cyan-800 disabled:opacity-60">
                {busy ? 'Saving...' : 'Save document'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* List + Printable Sheet */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="no-print space-y-2.5 lg:col-span-5">
          {invoices.map((inv) => {
            const tot = computeInvoiceTotals(inv.items, inv.taxRatePct);
            const active = selected?.id === inv.id;
            return (
              <div
                key={inv.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedId(inv.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(inv.id);
                  }
                }}
                className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                  active
                    ? 'border-cyan-600 bg-cyan-50/40 dark:border-cyan-500 dark:bg-cyan-950/25'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#10161d]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-cyan-800 dark:text-cyan-300">
                      {inv.number} · {inv.kind.toUpperCase()}
                    </p>
                    <p className="mt-0.5 truncate font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {inv.clientName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDelete(inv);
                    }}
                    aria-label={`Delete ${inv.number}`}
                    className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <select
                    aria-label={`Status for ${inv.number}`}
                    value={inv.status}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => void handleStatusChange(inv, e.target.value as InvoiceStatus)}
                    className={`h-7 rounded-lg border px-2 text-xs font-medium focus:outline-none ${statusTone(inv.status)}`}
                  >
                    {Object.entries(STATUS_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    ${tot.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            );
          })}
          {invoices.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-[#10161d]">
              No invoices or quotes yet.
            </div>
          )}
        </div>

        {selected && selectedTotals && (
          <div className="print-sheet rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-[#10161d]">
            <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Print-ready preview
              </p>
              <div className="flex flex-wrap gap-2">
                {selected.kind === 'quote' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConvertQuote(selected)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cyan-600/40 bg-cyan-50 px-2.5 text-xs font-medium text-cyan-800 hover:bg-cyan-100 disabled:opacity-60 dark:bg-cyan-950/40 dark:text-cyan-300"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Convert to Invoice
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopyMd()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadMarkdown(`${selected.number.toLowerCase()}.md`, buildInvoiceMarkdown(selected))}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  .md
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print / PDF
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-800 dark:text-cyan-400">
                  {selected.kind}
                </p>
                <h3 className="mt-0.5 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                  {selected.number}
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  {selected.issuerName}
                  {selected.issuerEmail ? ` · ${selected.issuerEmail}` : ''}
                </p>
              </div>
              <div className="text-right text-xs text-slate-600 dark:text-slate-400">
                <p className="font-semibold text-slate-900 dark:text-slate-100">Bill To: {selected.clientName}</p>
                {selected.clientEmail && <p>{selected.clientEmail}</p>}
                <p className="mt-1 font-mono tabular-nums">Issued: {selected.issueDate}</p>
                <p className="font-mono tabular-nums">Due: {selected.dueDate}</p>
              </div>
            </div>

            <table className="mt-6 w-full text-left text-xs">
              <thead className="border-y border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-2 font-medium">Description</th>
                  <th className="py-2 text-right font-medium">Qty</th>
                  <th className="py-2 text-right font-medium">Rate</th>
                  <th className="py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {selected.items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 pr-3 text-slate-800 dark:text-slate-200">{it.description}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{it.quantity}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      ${fmtUsd(it.unitPriceUsd)}
                    </td>
                    <td className="py-2.5 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                      ${fmtUsd(it.quantity * it.unitPriceUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 flex justify-end">
              <div className="w-56 space-y-1 text-xs">
                <div className="flex justify-between text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                  <span>Subtotal</span>
                  <span>${fmtUsd(selectedTotals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                  <span>Tax ({selected.taxRatePct}%)</span>
                  <span>${fmtUsd(selectedTotals.taxAmount)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-semibold font-mono tabular-nums text-slate-900 dark:border-slate-700 dark:text-slate-100">
                  <span>Total (USD)</span>
                  <span>${fmtUsd(selectedTotals.total)}</span>
                </div>
              </div>
            </div>

            {selected.notes && (
              <div className="mt-5 border-t border-slate-200 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <p className="font-medium text-slate-800 dark:text-slate-200">Notes &amp; terms</p>
                <p className="mt-1 whitespace-pre-wrap">{selected.notes}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
