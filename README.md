# Dhiyami

**Dhiyami** is a full-stack, multi-agent AI operations workspace combining conversational assistance, multilingual voice interaction, defensive cybersecurity tooling, self-learning playbooks, computer vision, hand-gesture control, startup operations, and career/portfolio management inside a single installable Progressive Web App (PWA).

> For detailed library versions, Gemini model routing, architecture diagrams, and security design, see **[Tech Stack & Architecture Documentation](docs/TECH_STACK.md)**.

---

## Screenshots & Live Preview

![Dhiyami Live Demo](docs/assets/dhiyami-demo.webp)

| Overview & Recharts Telemetry | AI Assistant & Pilot Mode |
| :---: | :---: |
| ![Overview & Telemetry](docs/assets/dhiyami-overview.png) | ![AI Assistant & Pilot Mode](docs/assets/dhiyami-assistant.png) |

| 210+ Grouped AI & Security Agents | Hand Gesture Control & PC Bridge |
| :---: | :---: |
| ![AI & Security Agents](docs/assets/dhiyami-agents.png) | ![Hand Gesture Control](docs/assets/dhiyami-gestures.png) |

| Security Lab & 3D Ops | 250+ Grouped Tools & Scan Reports |
| :---: | :---: |
| ![Security & 3D Ops](docs/assets/dhiyami-3d-ops.png) | ![Custom Tools & Security Suite](docs/assets/dhiyami-tools.png) |

---

## Key Highlights

- **OpenUltron-Inspired Pilot Mode & Hands-Free Voice** — Autonomous OS/app **Pilot Mode** (`PilotPanel.tsx`, `POST /api/pilot/plan`) with Yes/No safety confirmation before sensitive actions and `Esc×2` emergency stop, plus a **Hands-free** continuous voice loop and wake-word activation (`Alt+D`, `"Hey Dhiyami"`, `"Ultron"`, `"Hey Maya"`).
- **Multilingual Female Voices & Companion Modes** — Signature **Dhiyami** voice plus female companion & alluring voices (**Maya**, **Aanya**, **Aria**, **Sora**, **Velvet**, **Nisha**, **Elena**, **Zara**) across **23 languages** (including Hindi/Hinglish), with **Friend**, **Girlfriend**, and **Romantic Partner** tone modes.
- **210+ Grouped Specialist Agents & 250+ Real Tools** — **106+ Cybersecurity** agents (10 groups) and **104+ AI/ML** agents (8 groups) paired with **152+ Security** & **105+ AI/ML** tools (`website_security_audit`, `security_scan_report`, `run_specialist_agent`), dynamic prompt-based tool routing, and structured Markdown scan reports.
- **Voice Studio & Cloning** — Preview, select, clone vocal styles from uploaded audio clips or mic recordings, or import external voice metadata from ElevenLabs, Fish Audio, Hugging Face, or direct audio URLs.
- **Multi-Agent Orchestration & Specialist Modes** — Dispatch autonomous agents in parallel and switch the assistant between **Operations Core**, **Software Engineer**, **AI / ML Research**, and **Cybersecurity Analyst** modes with adaptive tone control.
- **Self-Learning Engine & Playbooks** — Ingest web topics, uploaded documents, and URLs to build knowledge entries, synthesize reusable playbooks, record feedback, and run background idle learning cycles with human-approved evolutions.
- **Startup Hub & Business Ops** — Manage AI/ML & security client engagements, compliance readiness checklists, invoices & quotes (with quote-to-invoice conversion), EU AI Act / model cards, release gates, dataset PII/quality scans, SaaS unit economics, and downloadable Client Security Packs (`.md`).
- **Career & Portfolio Hub** — Maintain portfolio case studies, job applications (with reminders), freelance leads, printable Resume & Portfolio Sheet, Cover Letter / Outreach drafts, and Interview Prep Kits.
- **Defensive Security, Passive Website Auditing & 3D Ops** — SSRF-guarded passive website security auditing (`website_security_audit`), static code/header/CSP/CORS/JWT/log/firewall/CVSS audits, bug-bounty checklists, and an interactive **Three.js** 3D Ops scanner with **HDR UnrealBloom** post-processing and 3D particle starfield.
- **Background Hand Gestures & Native Linux `/dev/uinput` Bridge** — Real-time **MediaPipe** webcam hand tracking with an unthrottled Web Worker background loop and zero-dependency Linux `/dev/uinput` (Wayland/Sway & X11) + macOS/Windows local PC bridge (`scripts/dhiyami_pc_bridge.py`).
- **Production Hardening & Cross-Platform Dark UI** — Brotli/Gzip compression, LRU+Redis-ready response cache, Circuit Breaker, Idempotency store, OpenTelemetry-compatible `X-Trace-Id` & P50/P95/P99 latency metrics (`/api/metrics`, `/api/healthz`, `/api/readyz`, `/api/feature-flags`), debounced search, pagination, default Dark Mode, and mobile bottom navigation.
- **Safety Approvals & Audit Chain** — Tiered tool execution (`auto`, confirmation/approval-gated, blocked) with an approval queue, tamper-evident hash-chained operations log, and full JSON backup export/import.
- **Installable PWA & Dark/Light Theme** — Offline-capable service worker via `vite-plugin-pwa`, command palette (`⌘K` / `Ctrl+K`), fullscreen toggle, and balanced light/dark palettes.

---

## Workspace Modules (18 Sections)

| Section | Purpose |
| --- | --- |
| **Overview** | Operations summary, execution volume chart (Recharts), Startup & Career Pulse KPIs, pending approvals, and recent logs |
| **Assistant** | Streaming chat, specialist modes, adaptive tone, bound tool toggles, full-screen Voice Orb HUD, and Voice Studio |
| **AI Agents** | Create, manage, and batch-dispatch specialized AI agents |
| **Self-Learning** | Web/document/URL ingestion, knowledge synthesis, playbooks, reports, feedback, and idle auto-learning |
| **Knowledge & Memory** | Persistent memories and chunked keyword-ranked knowledge base |
| **Vision & Scanner** | Image analysis and document digitization |
| **PC & Screen Scan** | Live system telemetry, process node map, window/file browser, and optional bridge status |
| **OS Desktop** | Interactive in-browser desktop shell environment |
| **Hand Gestures** | Real-time MediaPipe hand-tracking studio, gesture mappings, and floating mini HUD |
| **Tool Suite** | Built-in deterministic calculators, estimators, and domain utilities |
| **Security & 3D Ops** | Defensive security lab, bug-bounty workflows, modern audits, and 3D task scanner |
| **Startup Hub** | Clients, compliance controls, invoices & quotes, release gates, model cards, dataset PII scans & economics |
| **Career & Portfolio** | Portfolio projects, job applications, freelance leads, resume sheet, outreach drafts & interview prep |
| **Custom Tools** | Create, edit, test, and enable/disable custom tool definitions |
| **Workflows** | Multi-step workflow builder, runner, and TOML export |
| **Tasks & Approvals** | Queued tasks, reminders, and human-in-the-loop approval decisions |
| **Operations Log** | Searchable execution history with cryptographic audit-chain verification |
| **Settings → Secrets** | Attach and rotate `GEMINI_API_KEY` / `ELEVENLABS_API_KEY` server-side without restarting; shows live readiness for assistant replies, voice synthesis, and mic transcription |

---

## Quick Start

### Prerequisites

- **Node.js** `20+` (ESM runtime, native `node:test` support)
- **npm** (or Bun, matching the repo's `bun.lock`)
- A **Gemini API key** (`GEMINI_API_KEY`) for AI chat, vision, transcription, voice design, and TTS features
- *(Optional)* **Python 3.9+** only if you want to run the local PC hand-control bridge script

### 1. Clone & Install Dependencies

```bash
git clone -b version2 https://github.com/BHARGAV15008/Dhiyami-A-Personal-Assisstant.git
cd Dhiyami-A-Personal-Assisstant
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your values (never commit `.env` or real secrets):

```bash
cp .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI/Voice) | Server-side key for `@google/genai` (chat, vision, STT, TTS, voice cloning). Can also be attached in the app under **Settings → Secrets** and persists to `data/dhiyami-secrets.json` (0600, gitignored). |
| `APP_URL` | Optional | Public URL where the app is hosted (for self-referential links/endpoints). |
| `ELEVENLABS_API_KEY` | Optional | Enables direct ElevenLabs voice lookup and TTS playback in Voice Studio. |
| `DISABLE_HMR` | Optional | Set to `true` to disable Vite HMR/file watching (used in hosted studio environments). |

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

- `npm run build` compiles the React/PWA frontend into `dist/`.
- `npm start` runs `node --import tsx server.ts` serving both `/api/*` and the production bundle.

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
├── server.ts                    # Express API server & Vite middleware entry point
├── data/
│   └── dhiyami-store.json       # Atomic JSON persistence store (runtime-generated)
├── docs/
│   └── TECH_STACK.md            # Detailed tech stack, models & architecture docs
├── public/
│   ├── icon.svg                 # Dhiyami vector app crest icon
│   ├── apple-touch-icon.png     # iOS home screen icon
│   └── pwa-*.png                # PWA install & maskable icons
├── scripts/
│   └── dhiyami_pc_bridge.py     # Optional loopback-only local OS gesture bridge
├── shared/                      # Isomorphic TypeScript types, pure logic & unit tests
│   ├── types.ts                 # Shared domain models & API contracts
│   ├── voices.ts                # Signature voice, 23 languages & script/Hinglish detector
│   ├── wakeWord.ts              # Wake-word matching, greetings & quick-nav resolver
│   ├── rules.ts                 # Tone resolution, TTS text prep, static/security analyzers
│   ├── specialists.ts           # Assistant specialist persona definitions
│   ├── businessOps.ts           # Invoice math, quote-to-invoice, interview prep & exports
│   ├── startupSuite.ts          # Compliance summaries, PII scan, unit economics, release gate
│   ├── careerSuite.ts           # Portfolio/job/lead helpers
│   ├── bugBounty.ts             # Authorized bug-bounty methodology helpers
│   ├── modernSecurity.ts        # Modern AI/cloud security audit helpers
│   ├── handGestures.ts          # Gesture classification & action mapping logic
│   ├── pcBridge.ts / pcScanner.ts
│   ├── backup.ts / learning.ts / playbooks.ts / processGraph.ts / suite.ts
│   └── *.test.ts                # Pure logic unit tests (node:test)
├── server/                      # Server-side engines, store, seed & security tests
│   ├── store.ts                 # Atomic JSON store (.tmp -> rename) + backup & migrations
│   ├── seed.ts                  # Initial workspace seed data
│   ├── gemini.ts                # @google/genai clients, chat, TTS & STT helpers
│   ├── voiceEngine.ts           # Multilingual TTS, voice cloning & external lookup
│   ├── agentRunner.ts           # Parallel agent execution runner
│   ├── toolExecutor.ts          # Tiered tool invocation & safety gates
│   ├── learningEngine.ts        # Ingestion, synthesis & evolution engine
│   ├── idleLearner.ts           # Background idle self-learning scheduler
│   ├── playbookEngine.ts        # Playbook execution engine
│   ├── safeFetch.ts             # SSRF-guarded external HTTP fetcher
│   ├── auditChain.ts            # Tamper-evident hash-chained audit logs
│   ├── systemMonitor.ts         # Runtime telemetry collector
│   ├── pcScanner.ts             # Workspace/window scanning helpers
│   ├── softwareIconLookup.ts    # Process/app icon resolver
│   └── *Catalog.ts / securityStandards.ts / security.test.ts
└── src/                         # React 19 SPA frontend
    ├── main.tsx                 # React entry point
    ├── index.css                # Tailwind v4 theme tokens & compositor-only animations
    ├── api.ts                   # Typed REST & SSE streaming client
    ├── App.tsx                  # Shell, navigation, shortcuts (Alt+D, ⌘K), Wake trigger
    ├── hooks/
    │   ├── useWakeWord.ts       # Opt-in continuous Web Speech wake-word listener
    │   ├── useHandGestureController.ts
    │   └── usePWAInstall.ts
    └── components/              # 43 modular UI views, modals, overlays & 3D widgets
        ├── DhiyamiLogo.tsx      # Bespoke animated SVG brand mark
        ├── DhiyamiWakeOverlay.tsx
        ├── AssistantView.tsx    # Chat, Voice Mode HUD & Voice Studio integration
        ├── VoiceStudioModal.tsx # Voice library, language selector, clone & import
        ├── VoiceOrb.tsx         # Audio-reactive visual orb
        ├── StartupHubView.tsx / InvoicesTab.tsx / StartupToolsTabs.tsx
        ├── CareerHubView.tsx / CareerShowcaseTab.tsx
        ├── SecurityLabView.tsx / BugBountyPanel.tsx / ModernAuditsTab.tsx
        ├── TaskScanner3D.tsx    # Three.js 3D operations scanner
        └── ...
```

---

## Core API Overview

All routes are served from `server.ts` under `/api/*` with `zod` input validation:

- **System & Backup**: `GET /api/health`, `GET /api/state`, `GET /api/backup/export`, `POST /api/backup/import`, `POST /api/audit/verify`, `GET /api/system/telemetry`
- **Assistant & Voice**: `POST /api/assistant/run`, `POST /api/assistant/stream` (SSE), `POST /api/assistant/clear`, `POST /api/assistant/speak`, `POST /api/assistant/transcribe`, `GET /api/voices`, `POST /api/voices/clone`, `POST /api/voices/import-by-id`, `DELETE /api/voices/:id`
- **Agents, Tools & Workflows**: CRUD + run/test/dispatch routes under `/api/agents/*`, `/api/tools/*`, `/api/workflows/*`, `/api/tasks/*`, `/api/approvals/:id/decide`, `/api/reminders/*`
- **Self-Learning & Knowledge**: `/api/learning/ingest/{web,document,upload,url,synthesize}`, `/api/learning/playbooks/*`, `/api/learning/feedback`, `/api/learning/evolutions/*`, `/api/learning/auto/*`, `/api/memories/*`, `/api/kb/*`
- **Startup & Career Ops**: `/api/startup/{clients,controls,model-cards,invoices}/*`, `/api/career/{portfolio,jobs,leads,profile}/*`
- **Vision, Nodes & PC**: `/api/vision/analyze`, `/api/digitalise/*`, `/api/nodes/control`, `/api/pc/{windows,files,preview,mkdir,rename,item,bridge-script,bridge-status}`, `/api/software/icon`

---

## Optional Local PC Hand-Control Bridge

To let Dhiyami's **Air Cursor**, **Hand Gestures**, and **Pilot Mode** control mouse, keyboard, and URL actions across all OS windows:

- **Linux (Wayland / Sway / Hyprland / GNOME / KDE & X11):** Zero external packages needed—uses Python's stdlib HTTP server + native `/dev/uinput`:
  ```bash
  python3 scripts/dhiyami_pc_bridge.py
  ```
- **macOS / Windows:** Install `pyautogui` (`pip install pyautogui`) and run `python3 scripts/dhiyami_pc_bridge.py`.

Safety guarantees built into the bridge script:
- Binds strictly to **`127.0.0.1:47821`** (loopback only, never network-exposed) and requires `X-Dhiyami-Token`.
- Zero keylogging, zero screenshots, no hidden persistence — stop anytime with `Ctrl+C`.

---

## Voice Wake-Up Shortcuts

- **Click `Wake`** in the top header bar
- **Press `Alt+D`** anywhere in the workspace
- **Enable voice wake** inside the Wake-Up overlay to call `"Dhiyami"` or `"Hey Dhiyami"` hands-free (opt-in and saved in `localStorage` so your browser never prompts for mic access unexpectedly)
- **Press `Esc`** or click outside to close the Wake-Up overlay

> **Note:** Voice wake word uses the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) and is available in browsers that support it (such as Chromium/Edge/Chrome). Server-side voice replies and transcription use Gemini Audio models and work across modern browsers.

---

## Security & Safety Notes

- **Secrets stay server-side**: `GEMINI_API_KEY` and optional `ELEVENLABS_API_KEY` are only read inside `server/` and never exposed to the browser bundle.
- **SSRF protection**: Remote fetches for learning ingestion, voice sample URLs, and external resources pass through `server/safeFetch.ts` and URL validation rules.
- **Human-in-the-loop approvals**: Risky tool actions pause in `Tasks & Approvals` before executing.
- **Authorized defensive scope**: Built-in security tools are strictly defensive and remediation-focused for authorized audits.
- **Atomic storage**: Writes go to `.tmp` and rename atomically over `data/dhiyami-store.json` with a `.bak` backup copy.

---

## Testing & Verification

```bash
# Run unit test suite (141 tests across shared/* and server/*)
npm test

# Type-check with TypeScript
npm run lint

# Build production bundle & service worker
npm run build
```

---

## Community, Security & License

- **Repository**: [BHARGAV15008/Dhiyami-A-Personal-Assisstant](https://github.com/BHARGAV15008/Dhiyami-A-Personal-Assisstant) (active development on branch `version2`)
- **[`LICENSE`](LICENSE)** — MIT License (`Copyright (c) 2026 BHARGAV15008`)
- **[`SECURITY.md`](SECURITY.md)** — Defensive security architecture, secret isolation, and responsible disclosure
- **[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)** — Community standards
- **[`docs/TECH_STACK.md`](docs/TECH_STACK.md)** — Full dependency breakdown, Gemini model routing matrix, persistence design, and UI/design-system tokens
