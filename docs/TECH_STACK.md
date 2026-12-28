# Dhiyami — Tech Stack & Architecture Documentation

This document details every framework, library, AI model, architectural pattern, and tooling choice used in **Dhiyami**, verified directly against `package.json`, `vite.config.ts`, `tsconfig.json`, `server.ts`, `server/`, `shared/`, and `src/`.

---

## 1. High-Level Architecture

Dhiyami is a **single-repo, full-stack TypeScript web application**:

```text
┌──────────────────────────────────────────────────────────────────────┐
│  Browser / Installable PWA  (React 19 + Vite 8 + Tailwind CSS v4)    │
│  • 17-section workspace UI     • MediaPipe Hand Gestures (client)    │
│  • Dhiyami Wake-Up overlay     • Three.js 3D Task Scanner (WebGL)    │
│  • Web Speech Wake Word        • Web Audio API Voice Orb analyser    │
│  • Workbox Service Worker (offline shell + NetworkFirst API cache)   │
└──────────────────────────┬───────────────────────────────────────────┘
                           │ REST JSON & SSE (/api/*)
                           ▼
┌──────────────────────────────────────────────────────────────────────┐
│  Node.js + Express 4 API Server  (server.ts, port 3000)              │
│  • zod input validation        • Vite dev middleware (in dev mode)   │
│  • @google/genai (v1beta)      • SSRF-guarded safeFetch              │
│  • Parallel Agent Runner       • Idle Self-Learning Scheduler        │
│  • Multilingual Voice Engine   • Hash-chained Audit Log              │
└───────┬──────────────────────────┬───────────────────────────────────┘
        │                          │
        ▼                          ▼
┌──────────────────────┐   ┌───────────────────────────────────────────┐
│ Atomic JSON Store    │   │ External AI / Voice APIs (server-side)    │
│ data/dhiyami-        │   │ • Gemini API (text, vision, TTS, STT)     │
│ store.json           │   │ • Optional ElevenLabs TTS / voice lookup  │
│ (.tmp -> rename,     │   │ • Optional Fish Audio / Hugging Face      │
│  .bak backup)        │   │   public voice metadata lookups           │
└──────────────────────┘   └───────────────────────────────────────────┘

Optional local companion:
┌──────────────────────────────────────────────────────────────────────┐
│  scripts/dhiyami_pc_bridge.py  (Python + Flask + PyAutoGUI)          │
│  • Loopback only (127.0.0.1) for Air Cursor OS mouse/keyboard input  │
└──────────────────────────────────────────────────────────────────────┘
```

### Runtime Execution Modes

- **Development (`npm run dev`)**: Runs `tsx server.ts`, which boots Express on port `3000` and mounts Vite dev middleware (`vite.middlewares`) directly — no separate frontend proxy process.
- **Production (`npm run build && npm start`)**: Compiles the SPA and Workbox PWA bundle into `dist/`, then runs `node --import tsx server.ts` serving both `/api/*` and static assets.
- **Isomorphic Shared Layer (`shared/`)**: Pure TypeScript domain logic, validators, types, language detection, wake-word parsing, and business math are imported by both the Express backend and the React frontend — and unit-tested directly with Node's native test runner (`node:test`).

---

## 2. AI Models & SDK (`@google/genai ^2.4.0`)

All Gemini calls run **exclusively server-side** using `process.env.GEMINI_API_KEY` via the modern Interactions API (`ai.interactions.create`).

| Model ID | Primary Usage | Where Used |
| --- | --- | --- |
| **`gemini-helium`** | Primary reasoning, streaming assistant chat, multi-agent orchestration, vision analysis, document digitization, playbook synthesis & self-learning | `server/gemini.ts`, `server.ts`, `server/agentRunner.ts`, `server/learningEngine.ts`, `server/playbookEngine.ts` |
| **`gemini-3.5-flash-lite`** | Fast lightweight structured tasks, audio acoustic profiling for voice cloning, and low-latency extraction | `server.ts`, `server/voiceEngine.ts` |
| **`gemini-3.8-flash-tts`** | High-fidelity expressive Voice Design TTS (used for the **Dhiyami** signature mature woman voice and custom/cloned voice profiles) | `server/voiceEngine.ts` |
| **`gemini-3.8-flash-lite-tts`** | Fast standard TTS for built-in fallback voices | `server/gemini.ts`, `server/voiceEngine.ts` |
| **`gemini-3.5-transcribe`** | Speech-to-text audio transcription (`/api/assistant/transcribe`) | `server/gemini.ts` |

### Optional Voice Integrations

- **ElevenLabs** (`ELEVENLABS_API_KEY` optional): Direct voice lookup and low-latency TTS via `eleven_flash_v2_5` when configured; falls back to Gemini Voice Design for imported/public metadata profiles.
- **Fish Audio / Hugging Face / Audio URL**: Public voice metadata lookup (capped at `512 KB`) or SSRF-guarded audio sample download (capped at `4 MB`) mapped into reusable Gemini Voice Design profiles.

---

## 3. Voice & Multilingual Pipeline

| Stage | Technology / Module | Details |
| --- | --- | --- |
| **Wake-Word Listening** | Browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) in `src/hooks/useWakeWord.ts` | Opt-in (`localStorage: dhiyami_wake_word_enabled`, default `false`), continuous listening with 1800ms cooldown, auto-pauses when Wake overlay is open |
| **Wake-Word Matching** | Pure regex/token parser in `shared/wakeWord.ts` | Matches `"Dhiyami"`, `"Hey Dhiyami"`, common phonetic STT variants (`diyami`, `dhyami`, `dhiyame`, etc.), extracts trailing commands, and maps quick nav intents |
| **Language Detection** | `detectSpeechLanguage()` & `resolveSpeechLanguage()` in `shared/voices.ts` | Script-aware detection across **23 language options** (Devanagari/Hindi, Marathi, Bengali, Punjabi, Gujarati, Tamil, Telugu, Kannada, Malayalam, Urdu, Arabic, Japanese, Korean, Chinese, Cyrillic, Spanish, French, German, Portuguese, Italian, English) plus Romanized **Hinglish** vocabulary detection |
| **Script Boundary Safety** | `prepareTextForSpeech()` in `shared/rules.ts` | Strips Markdown/code blocks cleanly while preserving Unicode scripts and splitting long replies at `.`, `?`, `!`, Devanagari danda `।`, and CJK full stop `。` |
| **Default Persona** | `DHIYAMI_SIGNATURE_VOICE` (`dhiyami-signature`) | Uses base speaker **`Kore`** with `gemini-3.8-flash-tts` Voice Design and `DHIYAMI_MULTILINGUAL_FEMALE_DIRECTIVE` to maintain a warm, mature, poised velvet-alto woman's voice in every language |
| **Audio Visualization** | Web Audio API (`AnalyserNode`, `fftSize: 128`) + Canvas/SVG `VoiceOrb.tsx` | Live audio-reactive orb inside the Assistant Voice Mode HUD |
| **Fallback Persistence** | Browser `localStorage` | Stores `dhiyami_voice_id`, `dhiyami_voice_v2_set`, `dhiyami_speech_language` (default `'auto'`), and `dhiyami_wake_word_enabled` |

> **Design detail on script detection:** Shared Devanagari danda punctuation (`U+0964` / `U+0965`) is excluded from the Devanagari regex range, and Bengali/Punjabi/Gujarati/Dravidian scripts are checked first so Bengali or Punjabi text ending with `।` is never misclassified as Hindi.

---

## 4. Frontend Stack

- **Core Framework**: **React 19** (`react ^19.0.1`, `react-dom ^19.0.1`) with functional components and hooks
- **Language**: **TypeScript** (`typescript ^7.0.2`, `jsx: "react-jsx"`, `moduleResolution: "bundler"`)
- **Build Tool**: **Vite 8** (`vite ^8.3.0`, `@vitejs/plugin-react ^6.1.1`)
- **Styling**: **Tailwind CSS v4** (`tailwindcss ^4.3.3`, `@tailwindcss/vite ^4.3.3`) configured via `@import "tailwindcss";` and `@custom-variant dark (&:where(.dark, .dark *));` in `src/index.css`
- **Typography** (loaded via Google Fonts in `index.html`):
  - Display headings: **Plus Jakarta Sans** (`--font-display`)
  - Body / UI text: **DM Sans** (`--font-sans`)
  - Code / metrics / IDs: **JetBrains Mono** (`--font-mono`, `tabular-nums`)
- **Icons**: **Lucide React** (`lucide-react ^0.546.0`) + **Simple Icons** (`simple-icons ^16.41.0`) for software/process icon badges
- **Markdown & Math Rendering**: **react-markdown** (`^10.1.0`) + **remark-gfm** (`^4.0.1`) + **remark-math** (`^6.0.0`) + **rehype-katex** (`^7.0.1`) + **katex** (`^0.19.4`) with `normalizeMarkdownMath` (`shared/mathFormat.ts`) and animated streaming output (`AnimatedMarkdown.tsx`)
- **Charts & Data Viz**: **Recharts** (`^3.11.3`) for execution volume and operational charts
- **3D & Spatial Ops**: **Three.js** (`three ^0.187.0`, `@types/three ^0.187.0`) powering `TaskScanner3D.tsx`
- **Computer Vision / Hand Tracking**: **MediaPipe Tasks Vision** (`@mediapipe/tasks-vision ^1.5.0`) powering real-time client-side webcam hand tracking, Air Cursor overlay, and customizable gesture mappings
- **Motion & Accessibility**: Compositor-only CSS `@keyframes` (`transform`, `opacity`) guarded with `@media (prefers-reduced-motion: no-preference)` for wake ripples, orbital arcs, aurora drift, and scan sweeps
- **Custom Brand Identity**: Bespoke inline SVG crest mark (`src/components/DhiyamiLogo.tsx`) using `useId()` for unique SVG gradient IDs across multiple instances, paired with matching `public/icon.svg`

---

## 5. Progressive Web App (PWA)

Configured via **`vite-plugin-pwa ^2.0.0`** in `vite.config.ts`:

- **Manifest**: Standalone display mode, `#0b0f14` obsidian theme & background color, `192×192`, `512×512`, and maskable `512×512` icons plus `apple-touch-icon.png` and `icon.svg`.
- **Service Worker (Workbox)**:
  - `registerType: 'autoUpdate'`
  - Precaches `js`, `css`, `html`, `svg`, `png`, `woff2` (up to `5 MB` per file)
  - Excludes `/api/` from navigation fallback
  - Uses `NetworkFirst` runtime caching (`dhiyami-api-cache`, 4s network timeout, 20 entries, 24h TTL) for `/api/state`, `/api/health`, `/api/voices`, and `/api/learning/auto/status`
- **Install UX**: Dedicated `usePWAInstall.ts` hook and `PWAInstallButton.tsx` component.

---

## 6. Backend, Persistence & Security

- **Server Framework**: **Express 4** (`express ^4.21.2`) running TypeScript directly via **`tsx`** (`^4.21.0`)
- **Environment Config**: **`dotenv ^17.2.3`** (reads `.env` on startup; template in `.env.example`)
- **Validation**: **`zod ^4.6.7`** schemas on API payloads with formatted error responses
- **Persistence**: Atomic JSON file store at **`data/dhiyami-store.json`**:
  - Writes serialize to `dhiyami-store.json.tmp` and atomically `fs.renameSync` over the target file
  - Maintains a `.bak` backup copy
  - Supports versioned full workspace export/import (`shared/backup.ts`)
  - Runs idempotent schema migrations on boot (e.g., seeding/updating `dhiyami-signature`, invoices, playbooks, and knowledge entries without wiping user data)
- **Audit Integrity**: `server/auditChain.ts` chains execution log entries cryptographically and verifies integrity via `POST /api/audit/verify`
- **SSRF & Fetch Safety**: `server/safeFetch.ts` and `validateSafeExternalUrl` guard remote ingestion and audio URL downloads with byte caps, timeouts, and redirect limits
- **Streaming**: Server-Sent Events (SSE) on `POST /api/assistant/stream` for real-time assistant token & tool trace streaming
- **Tiered Tool Safety**: Every tool carries a safety tier (`auto`, confirmation/approval-gated, blocked); sensitive invocations pause in the `Tasks & Approvals` queue before executing
- **Optional Local PC Bridge (`scripts/dhiyami_pc_bridge.py`)**: Python **Flask**, **flask-cors**, and **PyAutoGUI** bound strictly to `127.0.0.1` with `FAILSAFE = True`

- **Production Reliability & Observability (`shared/production.ts`)**: Brotli/Gzip compression, bounded TTL response caching (`X-Cache: HIT|MISS|BYPASS`), W3C `traceparent`/`X-Trace-Id` headers, structured JSON logs, `Idempotency-Key` guard, `CircuitBreaker`, P50/P95/P99 latency tracking, live feature flags, and `/api/healthz` + `/api/readyz` probes
- **Deep Research & Self-Learning (`shared/deepLearning.ts`, `server/learningEngine.ts`)**: Combines Google Search grounding, SSRF-safe `url_context` reading (up to 5 URLs), local book/PDF/document cross-checking, and optional notes from other AIs into structured Implementation Blueprints and Tool Playbooks

---

## 7. Testing & Developer Tooling

- **Unit Test Runner**: Node.js built-in **`node:test`** + **`node:assert/strict`**, executed directly on TypeScript via `tsx --test shared/*.test.ts server/*.test.ts` (**161 tests** passing across 28 test files in `shared/` and `server/`)
- **Type Checking**: `tsc --noEmit` (`npm run lint`) with `skipLibCheck`, `isolatedModules`, and `allowImportingTsExtensions`
- **Bundling & Transpilation**: `vite build` (`esbuild ^0.25.0` under the hood) with custom `copy-unbundled-src-assets` plugin to preserve `src/assets` paths in production builds
- **CSS Post-Processing**: `@tailwindcss/vite` + `autoprefixer ^10.4.21`

---

## 8. Complete Dependency Inventory (`package.json`)

### Runtime Dependencies

| Package | Version | Role |
| --- | --- | --- |
| `@google/genai` | `^2.4.0` | Gemini Interactions API SDK (chat, vision, TTS, STT) |
| `@mediapipe/tasks-vision` | `^1.5.0` | Client-side real-time webcam hand-landmark tracking |
| `@tailwindcss/vite` | `^4.3.3` | Tailwind CSS v4 Vite integration |
| `@types/three` | `^0.187.0` | TypeScript types for Three.js |
| `@vitejs/plugin-react` | `^6.1.1` | React JSX transform & Vite integration |
| `dotenv` | `^17.2.3` | Loads `.env` environment variables on server start |
| `express` | `^4.21.2` | HTTP server, REST API routes & SSE streaming |
| `katex` | `^0.19.4` | Fast math typesetting engine & CSS |
| `lucide-react` | `^0.546.0` | Crisp consistent icon library across UI |
| `react` | `^19.0.1` | UI component library |
| `react-dom` | `^19.0.1` | DOM renderer for React 19 |
| `react-markdown` | `^10.1.0` | Safe Markdown rendering for assistant & doc outputs |
| `recharts` | `^3.11.3` | Responsive SVG charts (Overview execution volume) |
| `rehype-katex` | `^7.0.1` | Rehype plugin rendering LaTeX nodes via KaTeX |
| `remark-gfm` | `^4.0.1` | GitHub-Flavored Markdown tables, task lists & strikethrough |
| `remark-math` | `^6.0.0` | Parses `$...$` / `$$...$$` math blocks in Markdown |
| `simple-icons` | `^16.41.0` | Brand/software SVG icons for process & app mapping |
| `three` | `^0.187.0` | WebGL 3D scene rendering (`TaskScanner3D`) |
| `vite` | `^8.3.0` | Frontend dev middleware & production bundler |
| `zod` | `^4.6.7` | Runtime schema validation on Express routes |

### Dev Dependencies

| Package | Version | Role |
| --- | --- | --- |
| `@types/express` | `^4.17.21` | TypeScript definitions for Express |
| `@types/node` | `^22.14.0` | TypeScript definitions for Node.js |
| `@types/react` | `^19.3.0` | TypeScript definitions for React |
| `@types/react-dom` | `^19.3.0` | TypeScript definitions for React DOM |
| `autoprefixer` | `^10.4.21` | CSS vendor prefixing |
| `esbuild` | `^0.25.0` | Fast JS/TS bundler & minifier |
| `tailwindcss` | `^4.3.3` | Utility-first CSS framework (v4) |
| `tsx` | `^4.21.0` | Direct TypeScript execution for server & tests |
| `typescript` | `^7.0.2` | Static type checker (`tsc --noEmit`) |
| `vite-plugin-pwa` | `^2.0.0` | Web App Manifest & Workbox service worker generator |

### Optional Python Companion (`scripts/dhiyami_pc_bridge.py`)

| Package | Role |
| --- | --- |
| `flask` | Loopback-only (`127.0.0.1`) HTTP control bridge |
| `flask-cors` | Controlled CORS for local browser Air Cursor requests |
| `pyautogui` | OS mouse/keyboard automation with `FAILSAFE = True` |

---

## 9. Scaling & Architectural Notes

- **Persistence**: The atomic JSON store (`data/dhiyami-store.json`) keeps zero-dependency single-node deployment fast and simple. For multi-user or multi-instance horizontal scaling, swap `server/store.ts` behind a relational database (e.g., PostgreSQL) or document database (e.g., Firestore) with authentication and per-tenant RBAC.
- **Voice Wake Word**: Browser `SpeechRecognition` runs entirely via browser support (best on Chromium browsers). For always-on cross-browser or native desktop wake word, pair with a local WebAssembly/native wake-word engine.
- **TypeScript & Node Versions**: `package.json` uses `"type": "module"` and `tsx` so `shared/` modules execute identically in Vite, Express, and `node:test`.
