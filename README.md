<div align="center">

<img src="./docs/images/dhiyami-hero.jpg" alt="Dhiyami — Unified AI & Self-Learning Assistant" width="100%" />

# Dhiyami

**Unified AI, Voice, 3D Humanoid Interface, Self-Learning Lab & Production Ops Studio**

[![React 19](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite 8](https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite&logoColor=white)](https://vite.dev)
[![Express](https://img.shields.io/badge/Express-4-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL-000000?style=flat-square&logo=threedotjs&logoColor=white)](https://threejs.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=flat-square)](./LICENSE)

[Live Demo](https://ais-pre-vq2zg5ib2nzgv5odsdaoem-896056317001.asia-east1.run.app) · [Features](#-key-features) · [Learning Lab](#-self-learning--expertise-lab) · [Security & Ops](#-security--production-hub) · [Tech Stack](#-tech-stack) · [Quick Start](#-quick-start)

</div>

---

## Live Demo

Try the hosted preview directly in your browser:

- **Shared Demo URL**: [`https://ais-pre-vq2zg5ib2nzgv5odsdaoem-896056317001.asia-east1.run.app`](https://ais-pre-vq2zg5ib2nzgv5odsdaoem-896056317001.asia-east1.run.app)

### Quick Demo Walkthrough
1. **Chat & Companion (`/`, `/companion`)** — Start a streaming conversation, switch personas/voices, or open the Command Palette with `⌘K` / `Ctrl+K`.
2. **Dhiyami Voice & 3D Humanoid (`/dhiyami`)** — Switch to the **Humanoid** look to interact with the native Three.js glowing crimson-and-gold neural bust hologram with live speech and hands-free voice controls.
3. **Self-Learning Lab (`/learning`)** — Study topics via live **Google Search**, **any public URL**, **books/PDFs/documents**, or **Cross-AI synthesis**; query your knowledge base via BM25 retrieval; verify comprehension with quizzes; and turn learned knowledge into step-by-step build plans in **Implementation Studio**.
4. **Security & AI Hub (`/security-hub`)** — Inspect static security findings, AI red-team checklists, and prompt-injection/PII safety utilities.
5. **Production Hub (`/production`)** — Claim or enter your server-side admin passcode, optionally enroll **RFC 6238 TOTP 2FA** (QR code + recovery codes), and monitor live latency percentiles, cache hit rate, circuit breaker state, health probes, and local snapshot backups.

---

## Key Features

- **Streaming AI Chat & Research**: Multi-turn Gemini-powered conversations with Markdown, syntax highlighting, KaTeX math rendering, live Google Search grounding with clickable citations, and automatic learned-knowledge injection.
- **Native 3D Humanoid Hologram (`/dhiyami`)**: Real-time Three.js WebGL hologram bundled natively with adaptive software-GL pacing, glowing neural synapses, and voice-reactive animation — zero external CDN or sandboxed iframe blockers.
- **Voice, Vision & Hand Gestures (`/dhiyami`, `/gestures`, `/hand-bg`, `/auth`)**: Browser speech controls, MediaPipe vision/hand-gesture tracking (including focal zoom gestures), and face/voice authentication workspace.
- **Self-Learning & Expertise Engine (`/learning`)**: Persistent BM25-ranked knowledge base spanning web search, URL extraction, PDF/document reading, multi-AI synthesis, comprehension grading, and implementation blueprints.
- **Security, Ops & Observability (`/security-hub`, `/production`, `/ops`, `/logs`)**: Server-side `scrypt` passcode verification, TOTP 2FA with replay protection, TTL caching, sliding-window rate limits, circuit breakers, async job queues, health probes (`/healthz`, `/readyz`), and snapshot backups.
- **Desktop Ready**: Optional Tauri 2 desktop packaging support (`@tauri-apps/api`, dialog, and updater plugins).

---

## Self-Learning & Expertise Lab

<img src="./docs/images/dhiyami-learning-lab.jpg" alt="Dhiyami Self-Learning & Expertise Lab" width="100%" />

| Mode | What It Does |
| --- | --- |
| **Google & Web** | Live Google Search grounding (`gemini-helium` Interactions API) that extracts verified facts, citations, principles, pitfalls, code patterns, and quiz checks. |
| **Browse URL** | Fetches public `http`/`https` webpages behind strict private-IP/redirect guards, strips boilerplate HTML, preserves headings, chunks text, and synthesizes study notes. |
| **Books & Docs** | Upload PDFs (≤ 6 MB multimodal reading), Markdown, TXT, HTML, or JSON — or paste excerpts — into overlapping paragraph-aware chunks. |
| **Cross-AI** | Compare answers from multiple AI models side by side (or run automated Architect / Critic / Implementer review) with optional Google Search fact-checking. |
| **Library & Build** | Instant BM25 search, domain mastery tracking, comprehension verification quizzes, **Implementation Studio** code/plan generation, and a **Brain Auto-Use** toggle that feeds learned knowledge into Chat & Voice. |

---

## Security & Production Hub

<img src="./docs/images/dhiyami-security-ops.jpg" alt="Dhiyami Security & Production Operations" width="100%" />

### Verified Safeguards
- **No Hardcoded Secrets**: All API keys (`GEMINI_API_KEY`) and admin credentials (`ADMIN_OPS_PASSCODE`) are read exclusively from server-side `process.env` (see `.env.example`).
- **Server-Side AI Proxy**: Browser clients never receive `GEMINI_API_KEY`; all Gemini and search-grounding calls execute inside `server.ts`.
- **Two-Factor Auth (2FA)**: Production Hub supports RFC 6238 TOTP authenticator apps with QR enrollment, `scrypt`-hashed passcodes/recovery codes, replay prevention, and short-lived server-verified session tokens.
- **Safe URL Fetching**: `/api/learning/learn-url` restricts schemes to `http:` / `https:`, blocks loopback/private/metadata IP ranges, caps redirects, enforces timeouts, and limits payload size.
- **Strict `.gitignore`**: Protects `.env*`, private keys/certificates (`*.pem`, `*.key`, `*.p12`), runtime stores (`data/ops-admin.json`, `data/knowledge-base.json`, `data/backups/`), logs, local uploads (`public/assets/aistudio/`), and browser-test artifacts from being committed.

> **Before deploying or sharing a fork**: Configure `GEMINI_API_KEY` and `ADMIN_OPS_PASSCODE` in your host's environment/Secrets panel (never commit `.env`), or complete the first-run Production Hub setup immediately after launch.

---

## Route Map

| Route | Page | Purpose |
| --- | --- | --- |
| `/` | Chat | Streaming AI chat, research mode, markdown & KaTeX |
| `/companion` | Companion & Voices | Persona switcher, relationship modes & voice controls |
| `/dhiyami` | Dhiyami Voice | Full-screen 3D humanoid hologram & voice assistant |
| `/learning` | Learning Lab | Google Search, URL, Book/PDF, Cross-AI & BM25 studio |
| `/gestures` | Gestures | MediaPipe camera hand-gesture controller |
| `/hand-bg` | Hand Background | Full-screen interactive gesture canvas |
| `/auth` | Face & Voice Auth | Biometric enrollment & verification studio |
| `/unified` | Unified Studio | Multi-module workspace view |
| `/dashboard` | Dashboard | Usage, token savings & activity analytics |
| `/data-sources` | Data Sources | Connected source management |
| `/agents` | Agents | Agent definitions & approval workflows |
| `/ops` | Ops Center | Developer utilities & static analysis tools |
| `/security-hub` | Security & AI Hub | Security scanner, red-team & safety controls |
| `/production` | Production Hub | Protected ops telemetry, 2FA, probes & backups |
| `/logs` | Logs | Runtime event & request inspection |
| `/settings` | Settings | Theme, model, speech & workspace preferences |
| `/get-started` | Get Started | Onboarding & local setup guide |

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript 7, Vite 8, React Router 8, Tailwind CSS 4, `@base-ui/react`, Motion, Lucide React, Sonner |
| **State & Visualization** | Zustand 5, Recharts 3, React Markdown (`remark-gfm`, `remark-math`, `rehype-katex`, `rehype-highlight`), KaTeX, QRCode |
| **3D & Computer Vision** | Three.js (`three`), MediaPipe Tasks Vision (`@mediapipe/tasks-vision`) |
| **Backend** | Node.js, Express 4, TypeScript (`tsx` in dev, `esbuild` bundle in production), WebSockets (`ws`) |
| **AI & Retrieval** | Google GenAI SDK (`@google/genai`) Interactions API with `google_search` grounding, multimodal PDF reading, custom BM25 lexical ranking engine (`server/learningEngine.ts`) |
| **Security & Reliability** | `scrypt` password hashing, RFC 6238 TOTP 2FA (`server/totp.ts`), HMAC signatures, TTL cache, sliding-window rate limiter, circuit breaker, async retry queue (`server/reliability.ts`) |
| **Desktop & Tooling** | Tauri 2 plugins (API, dialog, updater), Node.js built-in test runner (`node:test`) |

---

## Quick Start

### Prerequisites
- **Node.js 20+** (or **Bun**)
- A Gemini API key for live AI and Google Search learning (configured via environment variables)

### Local Setup

```bash
# 1. Install dependencies
npm install

# 2. Copy the environment template (never commit your .env file)
cp .env.example .env

# 3. Add your secrets to .env:
#    GEMINI_API_KEY=<your-gemini-api-key>
#    ADMIN_OPS_PASSCODE=<strong-passcode-10+-chars>

# 4. Run the full-stack app (Express + Vite on http://localhost:3000)
npm run dev
```

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite development server on port `3000` |
| `npm run build` | Build frontend (`dist/`) and bundle backend (`server.js`) |
| `npm start` | Run the compiled production server (`node server.js`) |
| `npm run lint` | Run strict TypeScript type-checking (`tsc --noEmit`) |
| `npx tsx --test tests/*.test.ts` | Run unit tests for learning, reliability & TOTP 2FA |
| `npm run clean` | Remove build artifacts (`dist/`, `server.js`) |

---

## Project Structure

```text
├── docs/images/              # README showcase visuals
├── public/                   # PWA icons, manifest, MediaPipe assets & static files
├── server/
│   ├── learningEngine.ts     # HTML extractor, chunker, BM25 ranker & KnowledgeStore
│   ├── reliability.ts        # Cache, rate limiter, circuit breaker, queue, scrypt/RBAC
│   └── totp.ts               # RFC 6238 TOTP 2FA & recovery code utilities
├── server.ts                 # Express server, Gemini proxy, /api/learning/* & /api/ops/*
├── src/
│   ├── components/           # Sidebar, Layout, CommandPalette, HumanoidHologram (Three.js)
│   ├── pages/                # 17 modular application views (Learning, Production, Voice, etc.)
│   └── lib/                  # API client, Zustand store, analytics & helpers
├── tests/                    # node:test suites (learningEngine, reliability, totp)
├── .env.example              # Safe environment variable template (no real secrets)
├── .gitignore                # Excludes .env*, keys, runtime data/, backups & scratch files
└── LICENSE                   # MIT License
```

---

## License

Licensed under the [MIT License](./LICENSE) © 2026 Dhiyami.
