import { OPEN_SECURITY_STANDARDS } from '../shared/bugBounty';
import type { KnowledgeEntry, LearnedPlaybook } from '../shared/types';

export function buildOpenSecurityKnowledgeEntries(timestamp: string): KnowledgeEntry[] {
  return OPEN_SECURITY_STANDARDS.map((std) => ({
    id: std.id,
    title: std.title,
    sourceType: 'url',
    sourceRef: std.url,
    author: `${std.publisher} (${std.licenseNote})`,
    domain: 'cybersecurity',
    summary: std.summary,
    keyTakeaways: std.keyTakeaways,
    tags: std.tags,
    confidence: 0.96,
    enabled: true,
    usageCount: 0,
    citations: [{ url: std.url, title: std.title }],
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
}

export function buildOpenSecurityPlaybooks(timestamp: string): LearnedPlaybook[] {
  return [
    {
      id: 'pb-api-security-review',
      title: 'OWASP API Security & CORS Hardening Playbook',
      toolName: 'API & Header Defense Suite',
      sourceTitle: 'OWASP API Security Top 10 (2023) & Cheat Sheet Series',
      sourceType: 'url',
      sourceRef: 'https://owasp.org/API-Security/editions/2023/en/0x11-t10/',
      domain: 'cybersecurity',
      category: 'pentest_defense',
      purpose:
        'Defensive API security review playbook covering authorization verification, token/JWT hygiene, CSP/CORS/cookie configuration, static code checks, and rate-limiting controls.',
      prerequisites: [
        'Written authorization confirming target API is in scope.',
        'Captured API response headers, sample JWT configuration, or code snippets.',
      ],
      steps: [
        {
          phase: 'Phase 1 — Scope & Transport',
          title: 'Validate asset scope and response header hardening',
          commandOrAction: 'Check URL in Scope Checker, then run http_header_audit and csp_policy_analyzer.',
          expectedEvidence: 'Verified in-scope status, header score, CORS/cookie attribute findings, and TLS posture.',
          safetyNote: 'Use only captured defensive artifacts from authorized systems.',
        },
        {
          phase: 'Phase 2 — Token & Auth Review',
          title: 'Inspect JWT claims and static source code patterns',
          commandOrAction: 'Run jwt_hygiene_inspector and code_static_audit on sample configs or middleware code.',
          expectedEvidence: 'Checks for alg=none, overly long expirations, hardcoded secrets, and SQL/SSRF sinks.',
        },
        {
          phase: 'Phase 3 — Remediation Plan',
          title: 'Compile prioritized fixes mapped to OWASP API Top 10 & ASVS',
          commandOrAction: 'Document affected endpoint, CWE/OWASP mapping, impact, and concrete fix verification steps.',
          expectedEvidence: 'Triager-ready Markdown report with remediation SLAs and retest checklist.',
        },
      ],
      checklists: [
        'Wildcard Access-Control-Allow-Origin is never combined with credentials',
        'Session cookies enforce Secure, HttpOnly, and SameSite flags',
        'JWT tokens reject "none" algorithm, enforce short expiry, and avoid sensitive payload claims',
        'Every API route enforces server-side object/function authorization checks',
        'Outbound fetches enforce domain/IP allowlists and strict response size caps',
      ],
      mappedDhiyamiTools: [
        'http_header_audit',
        'jwt_hygiene_inspector',
        'csp_policy_analyzer',
        'code_static_audit',
      ],
      reportTemplate: [
        'Executive Summary & Scope Verification',
        'OWASP API Top 10 Coverage Matrix',
        'Evidence-Backed Header, Token & Code Findings',
        'Prioritized Defensive Remediation Plan',
        'Retest Criteria & Official References',
      ],
      safetyRules: [
        'Review only authorized assets verified inside program scope.',
        'Do not run automated offensive attacks or send unauthorized payloads.',
        'Redact real tokens, credentials, and personal data before pasting artifacts.',
      ],
      tags: ['owasp', 'api-security', 'cors', 'jwt', 'bug-bounty', 'defensive'],
      enabled: true,
      runCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'pb-bounty-triage-workflow',
      title: 'Authorized Bug Bounty Triage & Reporting Playbook',
      toolName: 'Bug Bounty Triage Suite',
      sourceTitle: 'NIST SP 800-115, MITRE CWE Top 25 & FIRST CVSS v3.1',
      sourceType: 'url',
      sourceRef: 'https://csrc.nist.gov/publications/detail/sp/800-115/final',
      domain: 'cybersecurity',
      category: 'pentest_defense',
      purpose:
        'Standardized responsible-disclosure workflow for verifying program scope, scoring risk consistently with CVSS v3.1, checking logs/ACLs/AI prompts, and generating crisp remediation-focused reports.',
      prerequisites: [
        'Program Rules of Engagement (in-scope & out-of-scope rules).',
        'Redacted finding evidence, logs, or policy JSON.',
      ],
      steps: [
        {
          phase: 'Phase 1 — Authorization Gate',
          title: 'Verify asset falls strictly inside program scope',
          commandOrAction: 'Validate every asset inside Security Lab > Bug Bounty > Scope Checker.',
          expectedEvidence: 'Confirmed IN_SCOPE verdict with matching rule before drafting report.',
        },
        {
          phase: 'Phase 2 — Evidence & Risk Triage',
          title: 'Analyze logs, firewall rules, and AI guardrails; score CVSS',
          commandOrAction: 'Run log_anomaly_monitor, firewall_policy_audit, ai_prompt_safety_audit, and cvss_threat_scorer.',
          expectedEvidence: 'Deterministic CVSS v3.1 vector, base score, severity band, and SLA.',
        },
        {
          phase: 'Phase 3 — Triager-Ready Report',
          title: 'Grade readiness and export Markdown finding',
          commandOrAction: 'Draft structured report with CWE tag, impact, safe verification notes, fix steps, and retest criteria.',
          expectedEvidence: 'Exported Markdown report scoring >= 82/100 Readiness.',
        },
      ],
      checklists: [
        'Asset explicitly confirmed IN_SCOPE (not matching any out-of-scope exclusion)',
        'Finding tagged with accurate CWE / OWASP category',
        'CVSS v3.1 score reflects realistic preconditions and verified impact',
        'Verification notes remain minimal, safe, and non-destructive',
        'Concrete defensive fix and observable retest criteria included',
      ],
      mappedDhiyamiTools: [
        'cvss_threat_scorer',
        'log_anomaly_monitor',
        'firewall_policy_audit',
        'ai_prompt_safety_audit',
      ],
      reportTemplate: [
        'Finding Header (Asset, Scope, CWE, CVSS v3.1)',
        'Root-Cause Summary',
        'Business & Security Impact',
        'Safe Verification Notes',
        'Defensive Remediation & Retest Criteria',
      ],
      safetyRules: [
        'Stop immediately if an asset is out of scope or unexpectedly exposes sensitive user data.',
        'Never include leaked secrets or raw personal data in reports.',
        'Follow responsible disclosure timelines set by the asset owner.',
      ],
      tags: ['bug-bounty', 'triage', 'cvss', 'cwe', 'nist', 'reporting'],
      enabled: true,
      runCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'pb-modern-api-supplychain',
      title: 'Modern API, GraphQL, SBOM & Cloud-Native Playbook',
      toolName: 'Modern AppSec Suite',
      sourceTitle: 'SLSA v1.0, OpenSSF Scorecard, OWASP LLM/API & CIS K8s',
      sourceType: 'url',
      sourceRef: 'https://slsa.dev/spec/v1.0/',
      domain: 'cybersecurity',
      category: 'pentest_defense',
      purpose:
        'End-to-end defensive review playbook for modern cloud-native stacks covering OpenAPI/REST specs, GraphQL depth/auth posture, CycloneDX SBOM supply-chain integrity, and Dockerfile/Kubernetes Pod Security hardening.',
      prerequisites: [
        'OpenAPI/Swagger JSON spec, GraphQL SDL/config, package.json or CycloneDX SBOM, and Dockerfile or K8s manifest.',
      ],
      steps: [
        {
          phase: 'Phase 1 — API & GraphQL Surface',
          title: 'Audit REST/OpenAPI specs and GraphQL posture',
          commandOrAction: 'Run openapi_security_audit and graphql_posture_audit on supplied specs and configs.',
          expectedEvidence: 'Verified HTTPS transport, OAuth scopes, 429 rate limits, introspection off, and depth caps.',
        },
        {
          phase: 'Phase 2 — Software Supply Chain',
          title: 'Verify dependency pinning, hashes, and install hooks',
          commandOrAction: 'Run sbom_dependency_audit on package.json, requirements.txt, or CycloneDX JSON.',
          expectedEvidence: 'Zero wildcard/HTTP sources, zero risky postinstall scripts, and SHA-256 hashes recorded.',
        },
        {
          phase: 'Phase 3 — Cloud-Native Runtime',
          title: 'Harden Dockerfiles and Kubernetes manifests',
          commandOrAction: 'Run container_k8s_audit and firewall_policy_audit against deployment configs.',
          expectedEvidence: 'Non-root user, readOnlyRootFilesystem, pinned digests, resource limits, and no privileged pods.',
        },
      ],
      checklists: [
        'All OpenAPI servers enforce HTTPS and document HTTP 429 rate-limit responses',
        'GraphQL disables production introspection/debug and enforces depth limits <= 7',
        'No wildcard dependency versions, plaintext HTTP registries, or curl|sh lifecycle scripts',
        'Containers run non-root with pinned base images and readOnlyRootFilesystem',
        'Kubernetes workloads define CPU/memory limits and avoid privileged/hostNetwork flags',
      ],
      mappedDhiyamiTools: [
        'openapi_security_audit',
        'graphql_posture_audit',
        'sbom_dependency_audit',
        'container_k8s_audit',
        'firewall_policy_audit',
      ],
      reportTemplate: [
        'Executive AppSec & Supply-Chain Score Summary',
        'OpenAPI & GraphQL Posture Findings',
        'SBOM & Dependency Risk Breakdown',
        'Dockerfile & Kubernetes Hardening Checklist',
        'Prioritized SLSA / CIS Remediation Plan',
      ],
      safetyRules: [
        'Inspect only authorized repository specs, manifests, and redacted configs.',
        'Do not commit real secrets or private registry tokens into pasted manifests.',
      ],
      tags: ['openapi', 'graphql', 'sbom', 'slsa', 'docker', 'kubernetes', 'devsecops'],
      enabled: true,
      runCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}
