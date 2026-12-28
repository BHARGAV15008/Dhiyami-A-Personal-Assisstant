# Dhiyami

**Dhiyami** is a full-stack, multi-agent AI operations workspace combining conversational assistance (with crisp KaTeX math rendering), multilingual voice interaction, **246 specialized AI agents**, **340 tools**, defensive cybersecurity & 3D operations, self-learning deep research playbooks, computer vision, hand-gesture control, startup operations, and career/portfolio management inside a single installable Progressive Web App (PWA).

> **Live Demo Preview:**
> ![Dhiyami Interactive Walkthrough](docs/screenshots/demo.gif)

---

## Screenshots Gallery

| Overview (Light Mode) | Overview (Dark Mode) |
| :---: | :---: |
| ![Overview Light](docs/screenshots/overview.png) | ![Overview Dark](docs/screenshots/overview-dark.png) |

| Assistant with Rendered KaTeX Math | Multi-Agent Hub (246 Agents) |
| :---: | :---: |
| ![Assistant Math](docs/screenshots/assistant-math.png) | ![Multi-Agent Hub](docs/screenshots/agents.png) |

| Self-Learning & Deep Research | Security & 3D Operations |
| :---: | :---: |
| ![Self-Learning](docs/screenshots/self-learning.png) | ![Security & 3D Ops](docs/screenshots/security-ops.png) |

| Settings (Theme, Wake Word & Status) | Mobile Responsive (`390×844`) |
| :---: | :---: |
| ![Settings Modal](docs/screenshots/settings.png) | <img src="docs/screenshots/mobile.png" width="240" alt="Mobile Overview" /> |

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript 7, Vite 8, Tailwind CSS v4, Lucide React, Simple Icons, Recharts, Code Splitting (`React.lazy` + Suspense) |
| **Math & Markdown** | `react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex`, `katex` (styled equation cards with automatic delimiter normalization) |
| **3D & Computer Vision** | Three.js (WebGL 3D Process Core & Swarm Scanner), MediaPipe Tasks Vision (real-time webcam hand-tracking & Air Cursor) |
| **AI & Voice (Server-Side)** | `@google/genai` (Gemini Interactions API — streaming chat, Google Search grounding, `url_context`, vision, STT & Voice Design TTS), optional ElevenLabs TTS, Web Speech API wake word, Web Audio API orb visualizer |
| **Backend** | Node.js 20+, Express 4 (`server.ts` via `tsx`), `zod` v4 schema validation, Server-Sent Events (SSE) streaming, `dotenv` |
| **Production Reliability** | Brotli/Gzip compression, TTL response caching (`X-Cache`), W3C `traceparent`/`X-Trace-Id` tracing, structured JSON logging, `CircuitBreaker`, `Idempotency-Key` guard, P50/P95/P99 latency metrics, feature flags, `/api/healthz` & `/api/readyz` probes |
| **Storage & Security** | Atomic JSON persistence (`data/dhiyami-store.json` with `.tmp → rename` & rotating `.bak`), hash-chained audit logs, SSRF-guarded `safeFetch`, HMAC webhook verification helper, zero hardcoded secrets |
| **PWA & Tooling** | `vite-plugin-pwa` (Workbox service worker + offline shell), `node:test` + `tsx --test` (**161/161 passing tests** across 28 test files), `tsc --noEmit` |
| **Optional Companion** | Python 3.9+ (`flask`, `flask-cors`, `pyautogui`) loopback-only PC hand-control bridge (`127.0.0.1`) |

> For the full dependency inventory, Gemini model routing matrix, and architecture diagrams, see **[Tech Stack & Architecture Documentation](docs/TECH_STACK.md)**. Production deployment checklists and Compose templates live in **[docs/PRODUCTION_CHECKLIST.md](docs/PRODUCTION_CHECKLIST.md)** and `docker-compose.production.yml`.

---

## Key Highlights

- **Bespoke Brand & Wake-Up Experience** — Custom faceted **Dhiyami** crest logo (`DhiyamiLogo.tsx` & `public/icon.svg`) with an atmospheric fullscreen wake-up overlay triggered by clicking **Wake** in the top bar, pressing **`Alt+D`**, or enabling opt-in voice wake (`"Dhiyami"` / `"Hey Dhiyami"`).
- **Rich Math & Structured Chat** — Assistant responses and reports render crisp **KaTeX** display/inline equations inside scrollable equation cards with automatic `\[...\]` / `\(...\)` normalization, stacked step derivations, and formatted numbered lists.
- **Multilingual Signature Woman Voice** — Default **Dhiyami** signature voice across **23 language options** with automatic script and Hinglish detection (`Auto (all languages)` by default), plus Voice Studio cloning and metadata imports.
- **246 Specialized AI Agents & 340 Tools** — Grouped across **Cybersecurity (145 agents)**, **AI / ML (96 agents)**, **Engineering (2)**, and **Operations (3)** with parallel batch dispatching, tool allowlists, and downloadable scan reports.
- **Advanced Self-Learning & Deep Research** — Combine Google Search grounding, live URL reading (SSRF-guarded up to 5 URLs), uploaded books/PDFs/documents, and pasted notes from other AIs to produce **Implementation Blueprints**, **Tool Playbooks**, and human-approved self-evolution proposals.
- **Settings Center** — Accessible from the top header gear icon, sidebar footer, or `⌘K` command palette with **General** (Theme, Wake Word, read-only server AI service status), **Backup & Health**, **Production & Flags**, and **PC Bridge Setup** tabs.
- **Startup Hub & Career Hub** — Manage AI/ML & security client engagements, compliance readiness, invoices & quotes, EU AI Act model cards, release gates, dataset PII scans, SaaS unit economics, portfolio case studies, job applications, freelance leads, and interview prep.
- **Defensive Security & 3D Ops** — Authorized defensive tooling: static code audit, HTTP header hardening, log anomaly triage, firewall ACL audit, CVSS v3.1 scoring, AI prompt-injection/safety audits, bug-bounty checklists, and an interactive **Three.js** 3D task/ops scanner.
- **Vision, PC Scan & Hand Gestures** — Multimodal image/document analysis & digitization, live system/process map, virtual OS desktop shell, and **MediaPipe** webcam hand-gesture Air Cursor control (plus an optional loopback-only Python bridge).
- **Installable PWA & Responsive UI** — Offline-capable service worker, command palette (`⌘K` / `Ctrl+K`), skeleton loaders, toast notifications, balanced light/dark/system themes, and responsive mobile bottom navigation.

---

## Workspace Modules (17 Sections)

| Section | Purpose |
| --- | --- |
| **Overview** | Operations summary, execution volume chart (Recharts), Startup & Career Pulse KPIs, pending approvals, and recent logs |
| **Assistant** | Streaming chat with KaTeX math, specialist modes, adaptive tone, bound tool toggles, Voice Orb HUD, and Voice Studio |
| **AI Agents** | 246 grouped specialized AI agents with tool allowlists, parallel batch dispatch, 3D swarm view, and scan report generation |
| **Self-Learning** | Deep research & implementation mastery, web/book/URL/doc ingestion, playbooks, reports, feedback & idle auto-learning |
| **Knowledge & Memory** | Persistent memories and chunked keyword-ranked knowledge base |
| **Vision & Scanner** | Image analysis and document digitization |
| **PC & Screen Scan** | Live system telemetry, process node map, window/file browser, and optional bridge status |
| **OS Desktop** | Interactive in-browser desktop shell environment |
| **Hand Gestures** | Real-time MediaPipe hand-tracking studio, gesture mappings, and floating mini HUD |
| **Tool Suite** | Built-in deterministic calculators, estimators, and domain utilities |
| **Security & 3D Ops** | Defensive security lab, bug-bounty workflows, modern audits, and 3D process core |
| **Startup Hub** | Clients, compliance controls, invoices & quotes, release gates, model cards, dataset PII scans & economics |
| **Career & Portfolio** | Portfolio projects, job applications, freelance leads, resume sheet, outreach drafts & interview prep |
| **Custom Tools** | Create, edit, test, and enable/disable custom tools (340 active catalog tools + custom) |
| **Workflows** | Multi-step workflow builder, runner, and TOML export |
| **Tasks & Approvals** | Queued tasks, reminders, and human-in-the-loop approval decisions |
| **Operations Log** | Searchable execution history with cryptographic audit-chain verification |

---

## Quick Start

### Prerequisites

- **Node.js** `20+` (ESM runtime, native `node:test` support)
- **npm** (or Bun, matching the repo's `bun.lock`)
- A **Gemini API key** (`GEMINI_API_KEY`) configured via environment variable or hosting secrets panel (**never hardcoded**)
- *(Optional)* **Python 3.9+** only if you want to run the local PC hand-control bridge script

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your values (`.env` is gitignored — never commit real secrets):

```bash
cp .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI/Voice) | Server-side key for `@google/genai` (chat, vision, search, STT, TTS, voice cloning). |
| `APP_URL` | Optional | Public URL where the app is hosted (for self-referential links/endpoints). |
| `ELEVENLABS_API_KEY` | Optional | Enables direct ElevenLabs voice lookup and TTS playback in Voice Studio. |
| `DISABLE_HMR` | Optional | Set to `true` to disable Vite HMR/file watching. |
| `REDIS_URL` | Optional | External Redis endpoint for multi-node cache scaling (in-memory TTL cache runs by default). |
| `DATABASE_URL` | Optional | PostgreSQL connection string for production multi-user deployments. |
| `WEBHOOK_SIGNING_SECRET` | Optional | Secret for HMAC-SHA256 webhook signature verification. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Optional | OpenTelemetry collector endpoint for distributed trace export. |
| `COOKIE_SECURE` / `STAGING_MODE` | Optional | Production cookie security and staging toggles. |

### 3. Run in Development

```bash
npm run dev
```

Starts the Express server with Vite middleware on **`http://localhost:3000`**.

### 4. Build & Run in Production

```bash
npm run build
npm start
```

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start full-stack dev server (`tsx server.ts`) on port `3000` |
| `npm run build` | Build production frontend & PWA service worker into `dist/` |
| `npm start` | Start production server (`node --import tsx server.ts`) |
| `npm run preview` | Preview built Vite bundle |
| `npm run lint` | Type-check the full codebase (`tsc --noEmit`) |
| `npm test` | Run unit tests (`tsx --test shared/*.test.ts server/*.test.ts`) |
| `npm run clean` | Remove build outputs (`dist`, `server.js`) |

---

## Project Structure

```text
.
├── index.html                   # App shell, metadata, PWA tags, Google Fonts
├── metadata.json                # Platform capabilities & app metadata
├── package.json                 # Scripts & dependencies
├── tsconfig.json                # TypeScript compiler config (noEmit, bundler)
├── vite.config.ts               # Vite 8 + React + Tailwind v4 + VitePWA config
├── docker-compose.production.yml# Optional Redis, Postgres, Nginx & OTEL stack
├── server.ts                    # Express API server, compression, cache, tracing & Vite middleware
├── LICENSE                      # MIT License
├── .env.example                 # Template environment variables (zero secrets)
├── .gitignore                   # Blocks secrets, keys, runtime data, backups & logs
├── data/                        # Runtime JSON store (gitignored!)
├── docs/
│   ├── TECH_STACK.md            # Detailed tech stack, models & architecture docs
│   ├── PRODUCTION_CHECKLIST.md  # Production hardening & scaling checklist
│   └── screenshots/             # README screenshots & animated demo.gif
├── public/                      # App icons & PWA assets
├── scripts/
│   └── dhiyami_pc_bridge.py     # Optional loopback-only local OS gesture bridge
├── shared/                      # Isomorphic types, pure logic & unit tests
│   ├── mathFormat.ts            # KaTeX delimiter & step-list normalizer
│   ├── deepLearning.ts          # Deep research & implementation mastery helpers
│   ├── production.ts            # TTL cache, circuit breaker, latency metrics & flags
│   └── *.test.ts                # Unit tests (node:test)
├── server/                      # Server engines, store, seed & security tests
└── src/                         # React 19 SPA (48 modular components)
```

---

## Security & Secret Hygiene

- **Zero hardcoded secrets**: All credentials (`GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `WEBHOOK_SIGNING_SECRET`, etc.) are read exclusively from `process.env` inside `server/` and are never returned by any API endpoint or rendered in client UI. (Matches in `*.test.ts` and `SecurityLabView.tsx` are strictly synthetic placeholder strings for testing secret-scrubbing detectors.)
- **Hardened `.gitignore`**: Excludes `.env`, `.env.*` (while keeping `.env.example`), `*.pem`/`*.key`/`*.p12`/`*.pfx`/`*.jks`, `*credentials.json`, `*secrets.json`, `service-account*.json`, `firebase-adminsdk*.json`, `data/`, `backups/`, `*.bak`, `*.sqlite*`, `*.db`, `*.dump`, `*.pcap*`, `*.har`, local pairing tokens, logs, `.playwright-cli/`, and `.aistudio/`.
- **SSRF protection**: Remote fetches for deep research, ingestion, and audio URLs pass through `server/safeFetch.ts`.
- **Human-in-the-loop approvals**: Risky tool actions pause in **Tasks & Approvals** before executing.
- **Authorized defensive scope**: Built-in security tools are strictly defensive and remediation-focused for authorized audits.
- **Atomic storage**: Writes go to `.tmp` and rename atomically over `data/dhiyami-store.json` with a rotating `.bak` copy.

---

## Testing & Verification

```bash
# Run unit test suite (shared/* and server/*)
npm test

# Type-check with TypeScript
npm run lint

# Build production bundle & service worker
npm run build
```

Current verified status: **161/161 unit tests passing** across 28 test files, clean `tsc --noEmit`, and clean Vite production build.

---

## License

Licensed under the **[MIT License](LICENSE)**.
