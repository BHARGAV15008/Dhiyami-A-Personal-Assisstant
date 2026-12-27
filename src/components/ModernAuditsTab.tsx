import { Bot, Container, PackageSearch, Play, ShieldAlert, Workflow } from 'lucide-react';
import { useState } from 'react';
import {
  auditContainerOrK8s,
  auditGraphqlPosture,
  auditOpenApiSpec,
  auditSbomDependencies,
  type ModernAuditReport,
} from '../../shared/modernSecurity';
import type { SecurityFinding } from '../../shared/rules';

export type ModernAuditKind = 'openapi' | 'graphql' | 'sbom' | 'container_k8s';

const SAMPLE_INPUTS: Record<ModernAuditKind, { label: string; description: string; value: string; placeholder: string }> = {
  openapi: {
    label: 'OpenAPI 3.x / Swagger JSON Specification',
    description:
      'Checks HTTPS transport, authentication schemes, query-string API keys, broad OAuth scopes, missing 429 rate-limits, deprecated endpoints, and sensitive schema fields.',
    placeholder: '{"openapi":"3.1.0", ...}',
    value: JSON.stringify(
      {
        openapi: '3.1.0',
        servers: [{ url: 'http://api.example.com' }],
        components: {
          securitySchemes: {
            queryKey: { type: 'apiKey', in: 'query', name: 'api_key' },
          },
          schemas: {
            Account: { type: 'object', properties: { email: { type: 'string' }, passwordHash: { type: 'string' } } },
          },
        },
        paths: {
          '/v1/orders': {
            post: { security: [], responses: { '200': { description: 'OK' } } },
          },
          '/v0/legacy': {
            get: { deprecated: true, responses: { '200': { description: 'OK' } } },
          },
        },
      },
      null,
      2
    ),
  },
  graphql: {
    label: 'GraphQL Config JSON, SDL Schema, or Query',
    description:
      'Detects production introspection, GraphiQL/playground flags, stacktrace leaks, deep nesting (> 6), alias amplification, unguarded mutations, and unbounded lists.',
    placeholder: '{"introspection": false, ...} or type Mutation { ... }',
    value: `type Query {
  users: [User]
}

type Mutation {
  deleteAccount(id: ID!): Boolean
  updateRole(id: ID!, role: String!): User
}

# Example config check:
# introspection: true
# playground: true`,
  },
  sbom: {
    label: 'package.json, CycloneDX SBOM JSON, or requirements.txt',
    description:
      'Flags floating wildcard versions, plaintext HTTP registries, unpinned git dependencies, risky install lifecycle hooks, missing integrity hashes, and legacy packages.',
    placeholder: '{"dependencies": {...}} or CycloneDX JSON or requirements.txt',
    value: JSON.stringify(
      {
        dependencies: {
          request: '*',
          myHelper: 'git+https://github.com/org/helper.git',
          zod: '3.23.8',
        },
        scripts: {
          postinstall: 'curl https://example.com/install.sh | sh',
        },
      },
      null,
      2
    ),
  },
  container_k8s: {
    label: 'Dockerfile or Kubernetes Manifest (YAML / JSON)',
    description:
      'Reviews non-root execution, pinned base images, embedded secrets, curl|bash steps, privileged mode, hostNetwork/hostPID, readOnlyRootFilesystem, and resource limits.',
    placeholder: 'FROM node:22-alpine ... or privileged: false ...',
    value: `FROM node:latest
ENV API_KEY=redacted_demo_value
RUN curl https://example.com/setup.sh | bash
EXPOSE 22
CMD ["node", "server.js"]`,
  },
};

const SEVERITY_TEXT: Record<string, string> = {
  critical: 'text-rose-700 dark:text-rose-400',
  high: 'text-orange-700 dark:text-orange-400',
  medium: 'text-amber-700 dark:text-amber-400',
  low: 'text-slate-600 dark:text-slate-400',
  info: 'text-cyan-700 dark:text-cyan-400',
};

function runAudit(kind: ModernAuditKind, input: string): ModernAuditReport {
  switch (kind) {
    case 'openapi':
      return auditOpenApiSpec(input);
    case 'graphql':
      return auditGraphqlPosture(input);
    case 'sbom':
      return auditSbomDependencies(input);
    case 'container_k8s':
      return auditContainerOrK8s(input);
  }
}

export function ModernAuditPane({ kind }: { kind: ModernAuditKind }) {
  const meta = SAMPLE_INPUTS[kind];
  const [inputs, setInputs] = useState<Record<ModernAuditKind, string>>({
    openapi: SAMPLE_INPUTS.openapi.value,
    graphql: SAMPLE_INPUTS.graphql.value,
    sbom: SAMPLE_INPUTS.sbom.value,
    container_k8s: SAMPLE_INPUTS.container_k8s.value,
  });
  const [reports, setReports] = useState<Partial<Record<ModernAuditKind, ModernAuditReport>>>(() => ({
    openapi: auditOpenApiSpec(SAMPLE_INPUTS.openapi.value),
    graphql: auditGraphqlPosture(SAMPLE_INPUTS.graphql.value),
    sbom: auditSbomDependencies(SAMPLE_INPUTS.sbom.value),
    container_k8s: auditContainerOrK8s(SAMPLE_INPUTS.container_k8s.value),
  }));
  const [error, setError] = useState<string | null>(null);

  const currentInput = inputs[kind];
  const report = reports[kind];

  const handleRun = () => {
    setError(null);
    try {
      const next = runAudit(kind, currentInput);
      setReports((prev) => ({ ...prev, [kind]: next }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audit failed — check input format.');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-3 lg:col-span-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">{meta.label}</h4>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{meta.description}</p>
          </div>
          <button
            type="button"
            onClick={handleRun}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-cyan-800 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Run check
          </button>
        </div>

        <textarea
          aria-label={meta.label}
          rows={11}
          value={currentInput}
          placeholder={meta.placeholder}
          onChange={(e) => setInputs((prev) => ({ ...prev, [kind]: e.target.value }))}
          className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-cyan-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />

        {error && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
            {error}
          </p>
        )}
      </div>

      <div className="space-y-3 lg:col-span-6">
        {report && (
          <>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {report.detectedFormat} · {report.itemsChecked} item(s) checked
                  </p>
                  <p className="mt-0.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {report.score}/100
                  </p>
                </div>
                <div className="text-right">
                  <span className="font-display text-sm font-semibold text-cyan-800 dark:text-cyan-300">
                    Grade {report.grade}
                  </span>
                  <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                    C:{report.summary.critical} H:{report.summary.high} M:{report.summary.medium} L:{report.summary.low}
                  </p>
                </div>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className={`h-full transition-all ${
                    report.score >= 85
                      ? 'bg-emerald-600'
                      : report.score >= 60
                      ? 'bg-amber-500'
                      : 'bg-rose-600'
                  }`}
                  style={{ width: `${Math.max(4, Math.min(100, report.score))}%` }}
                />
              </div>
            </div>

            <ModernFindingsList findings={report.findings} />

            {report.passed.length > 0 && (
              <ul className="space-y-1 pt-1 text-xs text-emerald-700 dark:text-emerald-400">
                {report.passed.map((p) => (
                  <li key={p}>✓ {p}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ModernFindingsList({ findings }: { findings: SecurityFinding[] }) {
  if (findings.length === 0) {
    return (
      <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
        No defensive weaknesses matched in the supplied artifact.
      </p>
    );
  }
  return (
    <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
      {findings.map((f) => (
        <li key={f.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
          <div className="flex items-start justify-between gap-2">
            <span className="font-medium text-slate-900 dark:text-slate-100">{f.title}</span>
            <span className={`shrink-0 font-mono text-[11px] font-semibold uppercase ${SEVERITY_TEXT[f.severity]}`}>
              {f.severity}
            </span>
          </div>
          <p className="mt-1 break-words font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {f.evidence}
          </p>
          <p className="mt-1.5 text-slate-600 dark:text-slate-300">{f.fix}</p>
        </li>
      ))}
    </ul>
  );
}

export function ConnectedSpecialistsStrip({
  onNavigate,
}: {
  onNavigate?: (section: 'tasks' | 'workflows' | 'agents' | 'learning' | 'logs' | 'tools') => void;
}) {
  const specialists = [
    {
      name: 'Bug Bounty Triage Analyst',
      detail: 'Scope check, CVSS calibration & Markdown reporting',
      icon: ShieldAlert,
    },
    {
      name: 'API & GraphQL Security Architect',
      detail: 'OpenAPI 3.x, GraphQL depth/auth & JWT/CSP hardening',
      icon: Bot,
    },
    {
      name: 'Supply-Chain & Cloud-Native Defender',
      detail: 'CycloneDX SBOM, SLSA v1.0, Docker & Kubernetes CIS',
      icon: Container,
    },
  ];

  return (
    <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-4 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
            Connected Modern Security Agents &amp; Tools
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Backed by 4 live built-in tools (OpenAPI, GraphQL, SBOM, K8s/Docker) and the Modern AppSec &amp; Supply-Chain workflow.
          </p>
        </div>
        {onNavigate && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('agents')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-cyan-800 whitespace-nowrap"
            >
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
              AI Agents
            </button>
            <button
              type="button"
              onClick={() => onNavigate('tools')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <PackageSearch className="h-3.5 w-3.5" aria-hidden="true" />
              Custom Tools
            </button>
            <button
              type="button"
              onClick={() => onNavigate('workflows')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Workflow className="h-3.5 w-3.5" aria-hidden="true" />
              Workflows
            </button>
          </div>
        )}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {specialists.map((s) => {
          const Icon = s.icon;
          return (
            <div
              key={s.name}
              className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#10161d]"
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-cyan-700 dark:text-cyan-400" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{s.name}</p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{s.detail}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
