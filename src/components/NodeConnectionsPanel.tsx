import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { useMemo } from 'react';
import {
  computeNodeConnections,
  type EdgeImpact,
  type ProcessEdge,
  type ProcessNode,
} from '../../shared/processGraph';
import { SoftwareAppIcon } from './SoftwareAppIcon';

interface NodeConnectionsPanelProps {
  nodeId: string;
  nodes: ProcessNode[];
  edges: ProcessEdge[];
  theme?: 'dark' | 'adaptive';
  onJumpToNode?: (nodeId: string) => void;
}

const IMPACT_META: Record<
  EdgeImpact,
  { label: string; dot: string; textDark: string; textLight: string }
> = {
  critical: {
    label: 'Critical',
    dot: 'bg-rose-500',
    textDark: 'text-rose-300',
    textLight: 'text-rose-700 dark:text-rose-300',
  },
  warning: {
    label: 'Warning',
    dot: 'bg-amber-400',
    textDark: 'text-amber-300',
    textLight: 'text-amber-700 dark:text-amber-300',
  },
  active: {
    label: 'Active',
    dot: 'bg-cyan-400',
    textDark: 'text-cyan-300',
    textLight: 'text-cyan-700 dark:text-cyan-300',
  },
  healthy: {
    label: 'Safe',
    dot: 'bg-emerald-500',
    textDark: 'text-emerald-300',
    textLight: 'text-emerald-700 dark:text-emerald-300',
  },
};

export function NodeConnectionsPanel({
  nodeId,
  nodes,
  edges,
  theme = 'adaptive',
  onJumpToNode,
}: NodeConnectionsPanelProps) {
  const isDark = theme === 'dark';
  const summary = useMemo(
    () => computeNodeConnections(nodeId, nodes, edges),
    [nodeId, nodes, edges]
  );

  const combined = [
    ...summary.outgoing.map((item) => ({ ...item, dir: 'out' as const })),
    ...summary.incoming.map((item) => ({ ...item, dir: 'in' as const })),
  ];

  const totalLinks = combined.length;

  return (
    <div data-testid="node-connections-panel">
      <div className="flex items-center justify-between gap-2">
        <p className={isDark ? 'font-semibold text-white' : 'font-semibold text-slate-900 dark:text-slate-100'}>
          Connected links & impact ({totalLinks})
        </p>
      </div>

      {/* Color-coded impact count strip */}
      <div className="mt-2 grid grid-cols-4 gap-1.5 font-mono text-[10px] tabular-nums">
        {(['critical', 'warning', 'active', 'healthy'] as const).map((imp) => {
          const meta = IMPACT_META[imp];
          return (
            <div
              key={imp}
              className={
                isDark
                  ? 'rounded-md border border-slate-800 bg-[#070c12] px-1.5 py-1 text-center'
                  : 'rounded-md border border-slate-200 bg-slate-50 px-1.5 py-1 text-center dark:border-slate-800 dark:bg-slate-950'
              }
            >
              <div className="inline-flex items-center gap-1">
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
                <span className={isDark ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}>
                  {meta.label}
                </span>
              </div>
              <p className={`mt-0.5 text-[11px] font-semibold ${isDark ? meta.textDark : meta.textLight}`}>
                {summary.counts[imp]}
              </p>
            </div>
          );
        })}
      </div>

      {totalLinks === 0 ? (
        <p className={isDark ? 'mt-2 text-[11px] text-slate-400' : 'mt-2 text-[11px] text-slate-500 dark:text-slate-400'}>
          Isolated node — no active dependencies currently visible.
        </p>
      ) : (
        <ul className="mt-2 max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
          {combined.slice(0, 10).map(({ edge, node, dir }) => {
            const meta = IMPACT_META[edge.impact];
            const DirIcon = dir === 'out' ? ArrowUpRight : ArrowDownLeft;
            return (
              <li key={`${dir}-${edge.id}`}>
                <button
                  type="button"
                  onClick={() => onJumpToNode?.(node.id)}
                  title={edge.reason}
                  className={
                    isDark
                      ? 'flex w-full items-center justify-between gap-2 rounded-md border border-slate-800/90 bg-[#081018] px-2 py-1.5 text-left transition-colors hover:border-cyan-500/50 hover:bg-[#0e1a26]'
                      : 'flex w-full items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-left transition-colors hover:border-cyan-500/50 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#081018] dark:hover:bg-[#0e1a26]'
                  }
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {node.softwareApp && (
                      <SoftwareAppIcon app={node.softwareApp} size="xs" dark={isDark} />
                    )}
                    <span className="min-w-0">
                      <span
                        className={`block truncate text-[11px] font-medium ${
                          isDark ? 'text-slate-100' : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {node.title}
                      </span>
                      <span
                        className={`block truncate text-[9.5px] ${
                          isDark ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {edge.reason}
                      </span>
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <DirIcon
                      className={`h-3 w-3 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span className={`h-2 w-2 rounded-full ${meta.dot}`} aria-hidden="true" />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
