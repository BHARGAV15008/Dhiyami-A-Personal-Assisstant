# Dhiyami — Startup, Portfolio, Resume & Freelance Launch Kit

Use this customizable kit alongside [README.md](../README.md) when launching your AI/ML & Cybersecurity startup, updating your portfolio/resume, or pitching freelance clients.

---

## 1. Pre-Publish GitHub Checklist

1. **Rotate & verify secrets:** Ensure the previously exposed key in `DHIYAMI_CHANGES_AND_GUIDE.md` is rotated, and keep `Assistant/.env.local` and `Assistant/.claude/settings.json` out of version control (already excluded via `.gitignore`).
2. **Initialize clean Git history:**
   ```bash
   git init
   git status --short   # verify no .env*, .claude/, or private keys appear
   git add .
   git commit -m "Initial release: Dhiyami AI/ML, Cybersecurity & OS Automation Platform"
   ```
3. **Run pre-push verification:**
   ```bash
   python3 -m compileall -q src scripts && python3 scripts/test_dhiyami_backend.py -v
   cd frontend && npm run build && npx vitest run
   ```

---

## 2. Portfolio Project Summary (Copy for Website / LinkedIn Featured)

**Project:** Dhiyami — Local-First AI/ML, Cybersecurity & OS Automation Workbench  
**Role:** Founder & Lead Systems / AI Security Engineer  
**Stack:** React 19, TypeScript, Vite 8, Tailwind CSS, Zustand, Tauri, MediaPipe Vision, Python 3.14, Linux/Wayland (`swaymsg`, `nmap`, `openssl`, `dig`, `pdftotext`, `espeak-ng`)

**What I Built:**
- Multi-provider LLM router with live SSE streaming and token/USD cost tracking across Groq, Gemini, OpenAI, OpenRouter, NVIDIA NIM, and Anthropic.
- Concurrent 8-agent swarm (`bounty_hunter_agent`, `redteam_agent`, `secops_scanner_agent`, `coder_agent`, `aiml_agent`, `cyber_agent`, `vault_agent`, `custom_agent`) executing parallel missions.
- AI/ML Startup Lab featuring a local PII & secret scrubber, executable OWASP LLM Top 10 / MITRE ATLAS red-team probe suite, workspace secret/SAST/OSV dependency scanner, and multi-model accuracy/latency/cost arena.
- ROE-enforced Pentest & Bug Bounty workbench with HTTP/TLS/CORS/DNS/CT-log recon, scoped `nmap -sV`, CVSS v3.1 scoring, and RAG-enriched Markdown disclosure report generation backed by 24 ingested OWASP guides (`982` chunks).
- Biometric gate (34-D voiceprint + 40-D 3D face landmarks) and 36-gesture Wayland desktop automation.
- Verified with `168` frontend Vitest tests (`35` files) and `13` backend unit/HTTP integration tests.

---

## 3. Resume Bullets (Pick by Target Role)

### AI / ML Engineer
- Designed and built **Dhiyami**, a local-first AI platform supporting live SSE failover across 6 cloud LLM providers, token/USD telemetry, and a multi-model evaluation arena ranking accuracy, JSON schema compliance, latency, and cost.
- Implemented an **AURA Hybrid BM25 RAG** pipeline ingesting PDF/Markdown security books (`pdftotext`) across 982 indexed chunks behind an automatic local PII & API-key redaction proxy.
- Orchestrated an 8-agent concurrent `ThreadPoolExecutor` swarm automating research scouting (`arXiv`, Hugging Face), compute/VRAM sizing, and AI safety evaluations.

### Cybersecurity / AppSec / Red-Team Engineer
- Built an executable **OWASP LLM Top 10 v2.0 & Agentic Red-Team Suite** probing system-prompt leakage, canary exfiltration, indirect RAG injection, and unsafe tool compliance with SHA-256 hash-chained audit logs.
- Created an **ROE-enforced Bug Bounty & DevSecOps Workbench** integrating passive HTTP/TLS/CORS/DNS audits, scoped `nmap -sV` discovery, workspace secret/sink scanning (`shell=True`, committed tokens), `OSV.dev` CVE checks, CVSS v3.1 calculation, and Markdown disclosure report synthesis.
- Engineered multi-modal biometric execution gating (voiceprint + 3D face descriptor verification) and constant-time Bearer/`X-API-Key` API enforcement on local OS control routes.

---

## 4. Productized Startup & Freelance Service Offers

### Package A — AI & LLM Security Red-Team Audit (For AI Startups)
- **Target Client:** Seed/Series-A teams launching AI chatbots, RAG copilots, or tool-calling agents.
- **Scope:** Run OWASP LLM Top 10 + indirect injection + PII exfiltration tests against staging endpoints, deploy outbound PII scrubbing, scan repo secrets/dependencies, and deliver a CVSS-scored Markdown remediation report.

### Package B — Private Local-First RAG & Multi-Agent Copilot Setup
- **Target Client:** Consultancies, legal/ops teams, or engineering orgs needing private document Q&A without vendor lock-in.
- **Scope:** Deploy internal PDF/Markdown RAG ingestion, multi-provider cloud fallback with monthly budget caps, and task-specific automation agents.

### Package C — Pre-Release AppSec & Bug Bounty Readiness Audit
- **Target Client:** SaaS/web startups preparing for launch, SOC2 prep, or public bug bounty programs.
- **Scope:** Scoped external attack-surface assessment (headers, CORS, cookie flags, TLS/DNS/DMARC posture, scoped port inventory), codebase secret/sink remediation, and prioritized CVE patch plan.

---

## 5. Short Freelance / Cold Outreach Pitch Template

> Hi `[Name]`, I saw `[Company]` is shipping `[AI feature / SaaS app]`. I'm `[Your Name]`, founder of `[Startup Name]`, where I build AI security & AppSec automation tools (including an OWASP LLM red-team & RAG workbench in React/Python).  
>
> Before your next release, I can run a fixed-scope **48-hour AI Red-Team + AppSec Audit** covering prompt-injection/PII leakage testing, HTTP/TLS/CORS surface checks, and secret/dependency CVE scanning—delivered as a prioritized CVSS v3.1 remediation report with concrete code fixes.  
>
> Happy to share a 3-minute live walkthrough of our audit workbench if useful this week.
