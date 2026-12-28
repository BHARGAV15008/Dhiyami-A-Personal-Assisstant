import type {
  AgentDefinition,
  ComplianceControl,
  ModelCardEntry,
  StartupClient,
  ToolDefinition,
} from '../shared/types';

export function buildStartupTools(timestamp: string): ToolDefinition[] {
  return [
    {
      id: 'tool-dataset-pii-audit',
      name: 'dataset_pii_quality_audit',
      displayName: 'Dataset PII & Quality Scanner',
      description:
        'Scans pasted CSV, JSON, or text datasets before fine-tuning or RAG indexing to detect emails, phone numbers, SSN/card-like sequences, exposed API keys, duplicates, and missing values.',
      category: 'research',
      kind: 'builtin',
      safetyTier: 'auto',
      enabled: true,
      isBuiltin: true,
      parameters: {
        type: 'object',
        properties: {
          dataset: {
            type: 'string',
            description: 'CSV, JSON array, or text sample of dataset rows to inspect defensively.',
          },
        },
        required: ['dataset'],
      },
      sampleArgs: {
        dataset:
          'id,email,notes\n1,alice@example.com,clean ticket\n1,alice@example.com,clean ticket\n2,bob@example.com,',
      },
      runCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'tool-ai-unit-economics',
      name: 'ai_unit_economics_calc',
      displayName: 'AI SaaS Unit Economics Calculator',
      description:
        'Calculates monthly token spend, total COGS, per-customer unit cost, gross margin %, break-even customer count, and suggested Starter / Growth / Enterprise SaaS pricing tiers.',
      category: 'assistant',
      kind: 'builtin',
      safetyTier: 'auto',
      enabled: true,
      isBuiltin: true,
      parameters: {
        type: 'object',
        properties: {
          monthlyCustomers: { type: 'number', description: 'Active paying customers.' },
          avgRequestsPerCustomer: { type: 'number', description: 'Requests per customer per month.' },
          avgInputTokens: { type: 'number', description: 'Average input tokens per request.' },
          avgOutputTokens: { type: 'number', description: 'Average output tokens per request.' },
          inputCostPer1M: { type: 'number', description: 'USD cost per 1M input tokens.' },
          outputCostPer1M: { type: 'number', description: 'USD cost per 1M output tokens.' },
          gpuInfraMonthly: { type: 'number', description: 'Fixed monthly GPU/hosting cost in USD.' },
          supportCostMonthly: { type: 'number', description: 'Fixed monthly ops/support cost in USD.' },
          pricePerCustomerMonthly: { type: 'number', description: 'Monthly subscription price per customer (USD).' },
        },
        required: ['monthlyCustomers', 'avgRequestsPerCustomer', 'pricePerCustomerMonthly'],
      },
      sampleArgs: {
        monthlyCustomers: 25,
        avgRequestsPerCustomer: 1200,
        avgInputTokens: 600,
        avgOutputTokens: 350,
        inputCostPer1M: 1.0,
        outputCostPer1M: 3.0,
        gpuInfraMonthly: 250,
        supportCostMonthly: 150,
        pricePerCustomerMonthly: 59,
      },
      runCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}

export function buildStartupAgents(timestamp: string): AgentDefinition[] {
  return [
    {
      id: 'agent-compliance-lead',
      name: 'Startup Compliance & Trust Lead',
      role: 'SOC 2, ISO 27001, GDPR & EU AI Act',
      description:
        'Maps technical audits to compliance controls, drafts vendor security questionnaire replies, and prepares EU AI Act Model Cards & trust-center summaries for small startups.',
      specialistMode: 'cybersecurity',
      systemPrompt:
        'You are the Startup Compliance & Trust Lead inside Dhiyami. Help small AI/ML and security startups achieve enterprise readiness quickly without legal bloat. Map findings from http_header_audit, sbom_dependency_audit, container_k8s_audit, openapi_security_audit, and ai_prompt_safety_audit to SOC 2, ISO 27001, GDPR, and EU AI Act controls. Draft clear, honest vendor-questionnaire answers strictly grounded in verified evidence. Never fabricate certifications or claim legal compliance sign-off.',
      allowedTools: [
        'http_header_audit',
        'sbom_dependency_audit',
        'container_k8s_audit',
        'openapi_security_audit',
        'ai_prompt_safety_audit',
        'dataset_pii_quality_audit',
        'memory_search',
        'memory_store',
        'notes_to_todos',
      ],
      thinkingLevel: 'high',
      toneMode: 'professional',
      enabled: true,
      isBuiltin: true,
      runCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'agent-ai-product-lead',
      name: 'AI Product & Eval Lead',
      role: 'Evals, Dataset Readiness & Unit Economics',
      description:
        'Audits training/RAG datasets for PII and quality gaps, computes classification metrics and LLM unit economics, and guides profitable pricing tiers for AI SaaS startups.',
      specialistMode: 'ai_ml',
      systemPrompt:
        'You are the AI Product & Eval Lead inside Dhiyami. Support small AI/ML startups shipping reliable, profitable products. Inspect datasets with dataset_pii_quality_audit, compute SaaS COGS/gross margins/break-even tiers with ai_unit_economics_calc, evaluate model quality with ml_confusion_metrics, estimate API token budgets with llm_token_cost_estimator, and size VRAM with ml_compute_estimator. Recommend concrete go/no-go thresholds and pricing adjustments.',
      allowedTools: [
        'dataset_pii_quality_audit',
        'ai_unit_economics_calc',
        'ml_confusion_metrics',
        'llm_token_cost_estimator',
        'ml_compute_estimator',
        'ai_prompt_safety_audit',
        'calculator',
        'memory_store',
      ],
      thinkingLevel: 'medium',
      toneMode: 'professional',
      enabled: true,
      isBuiltin: true,
      runCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}

export function buildSeedStartupClients(timestamp: string): StartupClient[] {
  return [
    {
      id: 'client-finguard',
      name: 'FinGuard API',
      industry: 'FinTech SaaS',
      contactName: 'Riya Sharma (CTO)',
      stage: 'active',
      monthlyRetainerUsd: 4500,
      scopeSummary: 'Authorized OpenAPI v3 review, CORS/cookie hardening, and SOC 2 gap prep.',
      targetDate: '2027-01-12',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'client-mednote',
      name: 'MedNote AI',
      industry: 'Healthcare AI',
      contactName: 'Dr. Arjun Nair',
      stage: 'retest',
      monthlyRetainerUsd: 6200,
      scopeSummary: 'Dataset PII audit, RAG prompt guardrails, and EU AI Act Model Card drafting.',
      targetDate: '2027-01-05',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'client-cloudpulse',
      name: 'CloudPulse Ops',
      industry: 'DevTools',
      contactName: 'Maya Patel (VP Eng)',
      stage: 'retainer',
      monthlyRetainerUsd: 3800,
      scopeSummary: 'Monthly SBOM/SLSA check, Dockerfile/K8s manifest audits, and release gates.',
      targetDate: '2027-01-31',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}

export function buildSeedComplianceControls(timestamp: string): ComplianceControl[] {
  return [
    // SOC 2
    {
      id: 'ctrl-soc2-cc61',
      framework: 'SOC 2',
      code: 'CC6.1',
      title: 'Strong authentication & API authorization controls',
      status: 'passing',
      evidenceNote: 'JWT hygiene and OpenAPI auth defaults verified in Security Lab.',
      mappedTool: 'openapi_security_audit',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-soc2-cc66',
      framework: 'SOC 2',
      code: 'CC6.6',
      title: 'TLS, HSTS, CSP & secure cookie transport hardening',
      status: 'in_progress',
      evidenceNote: 'Production headers reviewed; complete CSP nonce migration.',
      mappedTool: 'http_header_audit',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-soc2-cc72',
      framework: 'SOC 2',
      code: 'CC7.2',
      title: 'Log anomaly monitoring & tamper-evident audit trail',
      status: 'passing',
      evidenceNote: 'SHA-256 audit chain and log anomaly analyzer enabled.',
      mappedTool: 'log_anomaly_monitor',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-soc2-cc81',
      framework: 'SOC 2',
      code: 'CC8.1',
      title: 'Change management & pre-release security gate',
      status: 'in_progress',
      evidenceNote: 'Release Gate checks wired; enforce sign-off on every prod release.',
      mappedTool: 'sbom_dependency_audit',
      updatedAt: timestamp,
    },
    // ISO 27001
    {
      id: 'ctrl-iso-a89',
      framework: 'ISO 27001',
      code: 'A.8.9',
      title: 'Container & Kubernetes hardened configuration baselines',
      status: 'in_progress',
      evidenceNote: 'CIS checks active; enforce non-root & readOnlyRootFilesystem in CI.',
      mappedTool: 'container_k8s_audit',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-iso-a824',
      framework: 'ISO 27001',
      code: 'A.8.24',
      title: 'Strong cryptography & zero hardcoded credentials',
      status: 'passing',
      evidenceNote: 'Static code audit and secret patterns screened before release.',
      mappedTool: 'code_static_audit',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-iso-a828',
      framework: 'ISO 27001',
      code: 'A.8.28',
      title: 'Secure coding & dependency supply-chain integrity',
      status: 'gap',
      evidenceNote: 'Emit signed CycloneDX SBOMs with SHA-256 hashes on release builds.',
      mappedTool: 'sbom_dependency_audit',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-iso-a524',
      framework: 'ISO 27001',
      code: 'A.5.24',
      title: 'Documented incident triage & responsible disclosure SLA',
      status: 'passing',
      evidenceNote: 'CVSS v3.1 SLA bands and Bug Bounty Triage workflow published.',
      mappedTool: 'cvss_threat_scorer',
      updatedAt: timestamp,
    },
    // GDPR
    {
      id: 'ctrl-gdpr-art5',
      framework: 'GDPR',
      code: 'Art. 5',
      title: 'Data minimization & PII scrubbing prior to AI/RAG ingestion',
      status: 'in_progress',
      evidenceNote: 'Dataset PII scanner available; enforce pre-upload check on client CSVs.',
      mappedTool: 'dataset_pii_quality_audit',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-gdpr-art25',
      framework: 'GDPR',
      code: 'Art. 25',
      title: 'Privacy by design in prompts, cookies & session tokens',
      status: 'passing',
      evidenceNote: 'SameSite/HttpOnly/Secure cookie checks and prompt PII screening active.',
      mappedTool: 'ai_prompt_safety_audit',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-gdpr-art32',
      framework: 'GDPR',
      code: 'Art. 32',
      title: 'Perimeter firewall & email spoofing (SPF/DKIM/DMARC) defense',
      status: 'in_progress',
      evidenceNote: 'Verify DMARC enforcement policy moves from p=none to p=reject.',
      mappedTool: 'email_auth_audit',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-gdpr-art33',
      framework: 'GDPR',
      code: 'Art. 33',
      title: '72-hour breach assessment & notification playbook',
      status: 'gap',
      evidenceNote: 'Add customer breach notice template and escalation contacts.',
      updatedAt: timestamp,
    },
    // EU AI Act
    {
      id: 'ctrl-ai-art11',
      framework: 'EU AI Act',
      code: 'Art. 11',
      title: 'Up-to-date AI Model Cards & technical documentation',
      status: 'passing',
      evidenceNote: 'Standardized Model Cards maintained inside Startup Hub.',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-ai-art13',
      framework: 'EU AI Act',
      code: 'Art. 13',
      title: 'Transparency, known limitations & user disclosure notices',
      status: 'in_progress',
      evidenceNote: 'Limitations section drafted; add customer-facing UI disclosure.',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-ai-art14',
      framework: 'EU AI Act',
      code: 'Art. 14',
      title: 'Human-in-the-loop oversight on high-impact actions',
      status: 'passing',
      evidenceNote: 'Outbound email & privileged tools require explicit human approval.',
      updatedAt: timestamp,
    },
    {
      id: 'ctrl-ai-art15',
      framework: 'EU AI Act',
      code: 'Art. 15',
      title: 'Robustness against prompt injection & model regressions',
      status: 'in_progress',
      evidenceNote: 'OWASP LLM guardrail checks active; expand automated eval suite.',
      mappedTool: 'ai_prompt_safety_audit',
      updatedAt: timestamp,
    },
  ];
}

export function buildSeedModelCards(timestamp: string): ModelCardEntry[] {
  return [
    {
      id: 'mc-triage-assistant',
      modelName: 'Dhiyami Security Triage Assistant',
      version: 'v2.0',
      provider: 'Gemini Helium + Deterministic Rules',
      owner: 'Security Lead',
      riskTier: 'limited',
      intendedUse:
        'Assists authorized security teams with defensive header/code/API triage, CVSS v3.1 prioritization, and structured remediation reports.',
      evalMetrics: 'Deterministic rules: 99/99 unit tests passing · CVSS exact match 100% · Median local audit < 5ms.',
      guardrails:
        'Strict defensive-only system rules, untrusted-data isolation, SSRF DNS/IP blocking, and mandatory human approval on outbound actions.',
      limitations:
        'Does not perform active network scanning, exploit generation, or replace formal legal compliance certifications.',
      complianceTags: ['EU AI Act', 'OWASP LLM Top 10', 'SOC 2'],
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'mc-intent-router',
      modelName: 'Support Intent & Priority Classifier',
      version: 'v1.2',
      provider: 'Fine-tuned Lightweight Classifier',
      owner: 'AI Product Lead',
      riskTier: 'minimal',
      intendedUse:
        'Routes incoming startup support tickets into Billing, Bug, Security, or Feature queues prior to human review.',
      evalMetrics: 'F1: 0.91 · Precision: 0.93 · Recall: 0.89 · Balanced Accuracy: 0.92 (holdout n=400).',
      guardrails:
        'Pre-ingestion dataset PII scrubbing via dataset_pii_quality_audit; low-confidence (< 0.70) tickets fall back to human triage.',
      limitations:
        'Evaluated primarily on English ticket excerpts; re-evaluate before enabling on multilingual queues.',
      complianceTags: ['GDPR', 'EU AI Act'],
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}
