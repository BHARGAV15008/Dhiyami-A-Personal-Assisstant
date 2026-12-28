<div align="center">

<img src="assets/dhiyami-logo.png" alt="Dhiyami logo" width="120" />

# Dhiyami

### Personal AI, On Personal Devices

**A local-first personal AI platform: multi-engine inference, tool-using agents, persistent memory, voice HUD, desktop automation, and a built-in security & operations studio.**

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![Python](https://img.shields.io/badge/python-3.11--3.13-blue.svg)](pyproject.toml)
[![Node](https://img.shields.io/badge/node-%3E%3D22.22-green.svg)](frontend/package.json)
[![Rust](https://img.shields.io/badge/rust-1.89-orange.svg)](rust/rust-toolchain.toml)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB.svg)](frontend/src-tauri/Cargo.toml)
[![Local-first](https://img.shields.io/badge/default%20bind-127.0.0.1-success.svg)](#security--privacy)

<img src="assets/dhiyami-banner.png" alt="Dhiyami banner" width="100%" />

**[Quick Start](#quick-start)** · **[Features](#features)** · **[Architecture](#architecture)** · **[Tech Stack](TECH_STACK.md)** · **[Documentation](#documentation)**

</div>

---

## Table of Contents

- [What is Dhiyami?](#what-is-dhiyami)
- [See It in Action](#see-it-in-action)
- [Core Primitives](#core-primitives)
- [Features](#features)
- [Architecture](#architecture)
- [Tech Stack at a Glance](#tech-stack-at-a-glance)
- [Quick Start](#quick-start)
- [Configuration & Local State](#configuration--local-state)
- [Security & Privacy](#security--privacy)
- [Project Layout](#project-layout)
- [Verification & Testing](#verification--testing)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License & Attribution](#license--attribution)

---

## What is Dhiyami?

**Dhiyami** is a local-first personal AI framework and desktop platform. It brings together a modular Python agent runtime, native Rust acceleration, an OpenAI-compatible API server, a React/Tauri voice HUD, a local operations & security studio, and an optional Next.js/Electron companion assistant (`Assistant/`).

It runs on your hardware by default. Cloud providers, connectors, analytics, and remote deployment are **opt-in** and configured explicitly.

| Component | What it gives you |
|---|---|
| **Python runtime** | Agents, tools, memory/RAG, learning, evaluation, channels, CLI and SDK |
| **Inference layer** | One interface across local engines (Ollama, vLLM, SGLang, llama.cpp, MLX, …) and cloud APIs |
| **Web + Desktop HUD** | Chat, voices, 3D/WebGL neural orb, vision mode, gestures, biometric gate |
| **Operations Studio** | Automation, approvals, vault, reminders, security workbench, pentest & bug-bounty tools |
| **AURA Assistant** | Optional companion app for chat, agents, knowledge, memory and security workflows |
| **Rust workspace** | 17 crates + PyO3 extension (`dhiyami_rust`) for native memory, workflow, security, scheduling and telemetry |

---

## See It in Action

<div align="center">

<img src="assets/dhiyami_demo_reel.webp" alt="Dhiyami Platform Walkthrough Reel" width="100%" />

**[Watch Narrated Commands, Voice & Live Tasks Demo (MP4 w/ Audio)](assets/videos/dhiyami-voice-commands-demo.mp4)** · **[Watch Full Platform Tour (MP4 w/ Audio)](assets/videos/dhiyami-platform-tour.mp4)** · **[Watch Voice HUD & Cloning Demo (MP4 w/ Audio)](assets/videos/dhiyami-hud-voice-tour.mp4)**

</div>

### Live Interface & Feature Walkthroughs

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/dhiyami-demo.gif" alt="Dhiyami Voice HUD & Voice Cloning Demo" width="100%" />
      <br />
      <b>Voice HUD &amp; Voice Studio</b> — WebGL2 neural orb, HD Lady/Girl/Man voices, Internet Voice IDs &amp; Voice Demo Cloning (<a href="assets/videos/dhiyami-hud-voice-tour.mp4">MP4</a>)
    </td>
    <td width="50%" align="center">
      <img src="assets/pilot-demo.gif" alt="Dhiyami Pilot Demo" width="100%" />
      <br />
      <b>Desktop Pilot</b> — natural-language control of apps, windows, browser tabs and OS workflows
    </td>
  </tr>
</table>

### Latest Screenshots

<table>
  <tr>
    <td width="33%" align="center">
      <img src="assets/screenshots/dhiyami-hud.webp" alt="Dhiyami Voice HUD" width="100%" />
      <br /><b>Voice HUD</b> — Dark neural orb, system telemetry &amp; hands-free control
    </td>
    <td width="33%" align="center">
      <img src="assets/screenshots/voice-studio-internet.webp" alt="Voice Studio Internet Voice IDs" width="100%" />
      <br /><b>Internet Voice IDs</b> — Edge Multilingual HD, ElevenLabs, Cartesia &amp; OpenAI
    </td>
    <td width="33%" align="center">
      <img src="assets/screenshots/voice-studio-clone.webp" alt="Voice Demo Cloning Studio" width="100%" />
      <br /><b>Voice Cloning</b> — Record mic demo or upload audio to copy/clone voice
    </td>
  </tr>
  <tr>
    <td width="33%" align="center">
      <img src="assets/screenshots/ops-swarm-report.webp" alt="Grouped Multi-Agent Execution Report" width="100%" />
      <br /><b>Grouped Execution Report</b> — Hierarchical Cyber &amp; AI/ML domain report &amp; MD export
    </td>
    <td width="33%" align="center">
      <img src="assets/screenshots/ops-swarm-agents.webp" alt="50-Agent Cyber & AI/ML Swarm" width="100%" />
      <br /><b>50-Agent Swarm</b> — 30 Cyber &amp; Hacking + 17 AI/ML + 3 Core Agents (11 Groups)
    </td>
    <td width="33%" align="center">
      <img src="assets/screenshots/ops-center.webp" alt="Operations Command Center & 3D System Graph" width="100%" />
      <br /><b>Operations Center</b> — 188+ Tools, Multi-Provider Brain &amp; 3D System Universe
    </td>
  </tr>
  <tr>
    <td width="33%" align="center">
      <img src="assets/screenshots/unified-studio.webp" alt="Unified Startup & Security Studio" width="100%" />
      <br /><b>Unified Studio</b> — Startup AI/ML Arena, Pentest, Bug Bounty &amp; Audit Chain
    </td>
    <td width="33%" align="center">
      <img src="assets/screenshots/chat-studio-dark.webp" alt="Chat Studio Dark Mode" width="100%" />
      <br /><b>Chat Studio (Dark Mode)</b> — Token telemetry &amp; one-click Hands-Free launcher
    </td>
    <td width="33%" align="center">
      <img src="assets/screenshots/gestures-studio.webp" alt="Hand Gesture Studio" width="100%" />
      <br /><b>Hand Gesture Studio</b> — 36 single/two-hand MediaPipe OS &amp; Air Mouse actions
    </td>
  </tr>
  <tr>
    <td width="33%" align="center">
      <img src="assets/screenshots/biometric-auth.webp" alt="Biometric Voice & Face Auth Gate" width="100%" />
      <br /><b>Biometric Auth Gate</b> — 478-pt 3D Face Mesh &amp; 34-D Voiceprint verification
    </td>
    <td width="33%" align="center"></td>
    <td width="33%" align="center"></td>
  </tr>
</table>

### Multiple Looks, One Brain

Pick a HUD style that fits your setup — from the classic filament web and WebGL2 neural orb to **Sentinel Mode** (full-screen crimson 3D particle humanoid with ridged mountains, branching amber lightning rivers, and a standalone animated Canvas 2D hologram fallback when WebGL or CDN modules are unavailable). Switch any time from **Settings → Core**.

<div align="center">

<img src="assets/dhiyami-looks.png" alt="Dhiyami HUD looks and themes" width="100%" />

</div>

### Android Companion & Mobile Pilot

Run Dhiyami on Android — standalone with free cloud keys or offline Gemma, or paired with your PC over QR code / Tailscale. Includes orb & humanoid looks, camera vision mode, routines, Teach-a-Task, and Accessibility Pilot. See the **[Android Setup Guide](docs/getting-started/android.md)**.

<table>
  <tr>
    <td width="55%" align="center">
      <img src="assets/android-screens.webp" alt="Dhiyami Android app screens: humanoid, camera vision, neural orb, AI keys, and PC pairing" width="100%" />
      <br />
      <b>Android HUD &amp; Setup</b> — Humanoid, camera vision, neural orb, AI keys &amp; PC QR pairing
    </td>
    <td width="45%" align="center">
      <img src="assets/android-pilot.webp" alt="Dhiyami Android Pilot automating phone apps" width="100%" />
      <br />
      <b>Android Pilot</b> — Hands-free app navigation, routines &amp; Teach-a-Task automation
    </td>
  </tr>
</table>

---

## Core Primitives

Dhiyami is built around **five composable primitives** — each can be swapped independently:

| Primitive | Responsibility |
|---|---|
| **Intelligence** | Model catalog, hardware-aware model selection, routing defaults |
| **Engine** | Uniform inference runtime across local and cloud backends |
| **Agents** | Pluggable single-turn, tool-using, ReAct, research and operative agents |
| **Tools & Memory** | Local tools, MCP connectors, persistent retrieval and indexed knowledge |
| **Learning** | Traces, telemetry, evaluation, optimization and feedback-driven routing |

Read the full model in [docs/architecture/overview.md](docs/architecture/overview.md).

---

## Features

### Local AI Runtime
- **Multi-engine inference:** Ollama, vLLM, SGLang, llama.cpp, MLX, LM Studio, LiteLLM, OpenAI-compatible servers, cloud providers, NVIDIA NIM, OmniRoute, Apple Foundation Models (`afm`) and Gemma CPP.
- **Agent system:** `simple`, `orchestrator`, `native_react`, `rlm`, `openhands`, `claude_code`, `operative`, `monitor_operative`, research, digest and channel agents.
- **Tools & MCP:** Calculator, file I/O, shell execution, browser automation, web search, code interpreter, memory, PDF, Git, voice/TTS, channel messaging, agent spawning, scheduled tasks and external MCP servers.
- **Memory & RAG:** SQLite/FTS5 default with optional FAISS, ColBERTv2, BM25 and Hybrid RRF backends; local indexing, search, chunking and context injection.
- **OpenAI-compatible API:** `dhiyami serve` exposes chat completions, models, health, streaming, memory, agent, telemetry and workflow endpoints.
- **Python SDK:** High-level `dhiyami` class with `ask()`, `ask_full()`, memory handles, agents and lifecycle management.
- **Rust workspace:** 17 crates with a PyO3/maturin extension (`dhiyami_rust`) for native memory, workflow, security, scheduling and telemetry primitives.

### Voice HUD, Desktop & Mobile Automation
- **Dhiyami Voice HUD & Hands-Free Control:** Wake word, `/dhiyami?handsfree=1` auto-mic launch, token-streamed LLM replies, ADHD/Focus concise toggle, **Vision mode** (webcam frame Q&A), WebGL2 **neural orb**, and **automatic any-language behavior adaptation** (seamlessly adopts requested roles in English, Hindi, Hinglish, Marathi, Gujarati, Spanish, etc.).
- **Natural Human Neural Voices & Voice Cloning:** Parallel 3-worker warm IPv4 neural TTS pool with **Lady**, **Girl**, and **Man** voices (`AvaMultilingualNeural`, `EmmaMultilingualNeural`, `NeerjaExpressiveNeural`, `AndrewMultilingualNeural`, Hindi `Swara`/`Madhur`), live **Internet Voice ID** browser/activator (Edge, ElevenLabs, Cartesia, OpenAI TTS HD), and **Voice Demo Copying / Cloning** from mic recordings or uploaded audio files (`F0`/timbre acoustic twin or cloud clone).
- **Female Companion Personas & Hands-Free Mode Switching:** Built-in **Best Friend**, **Girlfriend**, and **Romantic Partner** modes with warm female voices (**Aria** default, **Maya** for Best Friend, plus **Kavya**, **Ana**, and **Dhiyami** profiles). Switch by voice or UI ("switch to girlfriend mode", "be my best friend", "speak like an Indian lady") without losing a custom/cloned voice, and override the startup default with `DHIYAMI_DEFAULT_VOICE_PROFILE`.
- **Cross-Platform Support (Desktop + Mobile):** Tauri 2 desktop app with tray, global shortcuts & OS bridges (`frontend/src-tauri/`), plus Android mobile build scaffolding (`android/`) with Tailscale PC-sync & standalone cloud/Gemma fallback.
- **Dark Mode & Responsive Studio:** Default high-contrast Dark Mode theme (`light`/`dark`/`system` toggle), lazy-loaded routes (`React.lazy`), and response caching.
- **Hand gesture control:** 36 MediaPipe single-hand & both-hand gestures (pinch zoom targeting inner canvases, fist grab-and-drop, Air Mouse cursor, tab/window/workspace cycling).
- **Biometric gate:** Optional local 34-D voiceprint and 478-point 3D face authorization policy — **off by default**.

### Security, AI/ML Swarm & Operations Studio
- **50-Agent Grouped Swarm Orchestrator (`multi_agent.py` + `security_aiml_catalog.py`) with 188+ Real Tools:**
  - **30 Authorized Cybersecurity & Ethical Hacking Agents (6 Groups) + 123+ Real Cyber Tools (`cyber_arsenal_pack.py` + `cyber_defense_tools.py`):** Recon & Attack Surface, Web/API/Mobile AppSec, Cloud/K8s/Network Hardening, Code/Secrets/Supply Chain, Crypto/Tokens/CVE/Triage, and SOC/DFIR/AI Red-Team/Compliance.
  - **17 AI / ML Research & Engineering Agents (4 Groups) + 59+ Real AI/ML Tools (`aiml_arsenal_pack.py` + `specialist_tools.py`):** Architecture & Multimodal, Fine-Tuning/Alignment/Code LLMs, RAG/Datasets/Knowledge Graphs, and Inference/MLOps/Eval/Safety.
  - **Grouped Launch & Consolidated Markdown/JSON Reports:** Run entire specialist groups concurrently (`POST /v1/ops/agents/group-run`) and export hierarchical Domain → Subgroup → Agent evidence reports (`GET /v1/ops/agents/report/{mission_id}`).
  - **10 One-Click Parallel Swarm Missions** with domain & group filtering, team packs, and live tool testing in `/ops`.
- **Ops & orchestration server** (`scripts/ops_dev_server.py` + `scripts/system_operator_helper.py`): local operations dashboard, custom tools, vault, automations, reminders, channels, and env-driven multi-provider failover across **Groq, NVIDIA NIM, EkoAham, Ollama Cloud, Gemini, OpenAI, OpenRouter, and Anthropic**.
- **Full OS Operator & Autonomous Tool-Calling Loop (`system_operator_helper.py`, 19 `SYSTEM_TOOLS`):** Chat (`/v1/chat/completions`) and Voice HUD (`/v1/dhiyami/reply/stream`) execute real system tasks directly on your machine—open-port & connection scans (`ss -tulnp`, `net_monitor`, `nmap`), network/Wi-Fi diagnostics, CPU/RAM/disk/battery/thermals telemetry, process & `systemd` service control, terminal command execution (`run_shell`) with catastrophic blocklist & confirmation gates, file search/read/write/manage, GUI app/window/input/clipboard/notification control, cyber audits, and swarm dispatch—with live host-OS context injection and HUD tool progress events (`GET /v1/ops/system-tools`, `POST /v1/ops/system-tools/run`).
- **Production Reliability, Caching & Scale (`prod_runtime.py` + `deploy/prod/`):**
  - **Performance:** Optional Redis 7 cache (`REDIS_URL`) with LRU+TTL fallback, `250ms` search debouncing, 25-row API/UI pagination, SQLite WAL connection pool + composite indexes (eliminating N+1 queries), Brotli (`br`) & Gzip response compression, `ETag`/`304` CDN caching headers, Vite code splitting, WebP screenshots (`27K–96K`), and skeleton loaders / optimistic Undo toasts.
  - **Security & Auth:** Argon2id/scrypt password hashing, RBAC (`admin`/`operator`/`analyst`/`viewer`), Row-Level Security (`rls_items` tenant scoping), sliding-window rate limiting (`429`), `HttpOnly; Secure; SameSite=Strict` cookies, RFC 6238 TOTP two-factor auth, and HMAC-SHA256 webhook verification.
  - **Resilience & Observability:** Per-provider Circuit Breakers, `Idempotency-Key` deduplication, persistent Background Job Queue, SHA-256 verified `.db.gz` backups, W3C `traceparent` tracing, live **P50/P95/P99 latency** & error tracking, `/v1/health/live` & `/v1/health/ready`, 1-click Feature Flags, Nginx least-conn load balancing (`3` stateless API replicas), staging env separation, and automated rollback ([rollback.sh](deploy/prod/rollback.sh)).
- **Startup Lab & Pentest Workbench:** PII/secret redaction gateway, multi-model evaluation arena, ROE scope guard, passive recon, optional `nmap`, CVSS 3.1 reporting, security book KB ingestion, OWASP/LLM red-team suites and hash-chained audit logs.
- **Data protection controls:** SSRF checks, secret scanning, content redaction, subprocess sandboxing, SQLite audit trails and fail-closed container/WASM sandbox modules.
- **Audio & speech services:** Faster-Whisper, Groq Whisper-v3-Turbo, OpenAI Whisper, Deepgram, warm IPv4 Edge-TTS, ElevenLabs, Cartesia, OpenAI TTS, Kokoro, eSpeak-NG and browser speech APIs.
- **Channels & connectors:** Telegram, Discord, Slack, WhatsApp, Gmail/email, Signal, Matrix, Mattermost, Teams, IRC, LINE, Viber, Messenger, Reddit, Mastodon, XMPP, Rocket.Chat, Zulip, Twitch, Nostr, Twilio/SMS, SendBlue and webhook connectors.

### AURA Assistant (`Assistant/`)

<table>
  <tr>
    <td width="88" valign="top">
      <img src="assets/dhiyami-slack-icon.png" alt="Dhiyami integrations icon" width="72" />
    </td>
    <td valign="top">
      Optional companion app built with <b>Next.js 16 App Router + React 19 + Electron 45</b>. Includes chat, agents/tasks, knowledge, memory, security workbench, voice, digitalisation, visualisation, settings, and local auth API routes. Ships with Vitest tests, TypeScript typechecking and Electron Forge packaging (ZIP for macOS, Squirrel for Windows, DEB for Linux).
    </td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart TB
    subgraph Clients[Clients & Interfaces]
        UI[Web / Tauri Voice HUD]
        CLI[CLI & Python SDK]
        Studio[Ops & Security Studio]
        AURA[AURA Assistant]
    end

    subgraph Core[Dhiyami Core]
        API[FastAPI / OpenAI-compatible API]
        Agents[Agents + Tool Loop]
        Tools[Tools + MCP + Channels]
        Intel[Intelligence + Learning]
        Memory[Memory + RAG]
        Security[Security + Audit]
    end

    subgraph Runtime[Inference & Native Layer]
        Engines[Local & Cloud Engines]
        Rust[Rust / PyO3: dhiyami_rust]
    end

    UI --> API
    CLI --> API
    Studio --> API
    AURA --> API
    API --> Agents
    Agents --> Tools
    Agents --> Memory
    Agents --> Engines
    Intel --> Agents
    Security --> Agents
    Memory --> Rust
    Tools --> Rust
```

- The **Python package** lives in `src/dhiyami/`.
- The **TypeScript frontend** lives in `frontend/`; production builds are emitted to `src/dhiyami/server/static/`.
- The **Rust workspace** lives in `rust/crates/` with 17 crates.
- The **standalone local operations backend** lives in `scripts/ops_dev_server.py` and reuses server helpers and modules from `src/dhiyami/`.
- The **companion assistant** lives in `Assistant/`.

For the detailed architectural model, see [docs/architecture/overview.md](docs/architecture/overview.md). For component-level technologies, see [TECH_STACK.md](TECH_STACK.md).

---

## Tech Stack at a Glance

| Layer | Primary Technologies |
|---|---|
| **Python core & CLI** | Python 3.11–3.13, Click, tomlkit, httpx, aiohttp, requests, Rich |
| **API server** | FastAPI, Uvicorn, Pydantic, SSE/WebSocket streaming |
| **Native extension** | Rust 1.89, 17 workspace crates, PyO3, Maturin |
| **Frontend** | React 19, TypeScript, Vite 8, React Router, Tailwind CSS 4, Zustand, Base UI, Recharts, MediaPipe |
| **Desktop shell** | Tauri 2, Rust, Tauri plugins, OS keyring |
| **Voice & vision** | Faster-Whisper, OpenAI Whisper, Deepgram, edge-tts, Kokoro, eSpeak-NG, Web Speech, MediaPipe |
| **Memory & retrieval** | SQLite/FTS5, FAISS, ColBERTv2, BM25, Hybrid RRF, Rust memory primitives |
| **Learning & telemetry** | Trace store, telemetry aggregator, heuristic/learned routing, SFT/GRPO, DSPy, GEPA, ACE |
| **Assistant app** | Next.js 16, React 19, TypeScript 5.7, Tailwind CSS 4, Electron 45, Electron Forge, OpenTelemetry, Sentry |
| **Ops & Production SRE** | `prod_runtime.py`, Redis 7 (+ LRU fallback), SQLite WAL pool, Brotli/Gzip, Argon2id/scrypt, TOTP 2FA, RBAC/RLS, Circuit Breakers, W3C `traceparent`, P95 telemetry |
| **Swarm & Tools** | 50 grouped agents (11 groups), 19 live OS Operator `SYSTEM_TOOLS` (`system_operator_helper.py` + streaming tool loop), 123+ Cybersecurity tools (`cyber_arsenal_pack.py`), 59+ AI/ML tools (`aiml_arsenal_pack.py`), grouped Markdown/JSON reports |
| **Deployment** | Docker, HA Compose (`deploy/prod/` Nginx LB + Redis + 3 replicas + rollback), Render, systemd, launchd, Windows scripts |
| **Testing** | Vitest, Python `unittest`/`pytest`, compileall, TypeScript, shell syntax checks |

Full layer-by-layer details, versions, optional dependencies and deployment notes: **[TECH_STACK.md](TECH_STACK.md)**.

---

## Quick Start

### Requirements

- **Python:** 3.11–3.13 (`requires-python = ">=3.11,<3.14"`)
- **Node.js:** 22.22+ and npm 11.19+
- **Rust:** 1.89 when building the native extension or desktop app
- **Optional local backend:** [Ollama](https://ollama.com), vLLM, llama.cpp, or another supported engine
- **OS:** Linux, macOS, or Windows; native installer scripts target WSL2 on Windows

### Option 1 — One-command browser app

```bash
git clone https://github.com/BHARGAV15008/Dhiyami-A-Personal-Assisstant.git
cd Dhiyami
./scripts/quickstart.sh
```

The script checks Python/Node/Rust prerequisites, prepares dependencies, installs/pulls a starter Ollama model when available, starts the backend and frontend, and opens `http://localhost:5173`.

### Option 2 — Manual source setup

```bash
git clone https://github.com/BHARGAV15008/Dhiyami-A-Personal-Assisstant.git
cd Dhiyami

# Python dependencies
uv sync --extra desktop

# Build the native Rust extension once
uv run maturin develop -m rust/crates/dhiyami-python/Cargo.toml

# Frontend dependencies
cd frontend && npm install && cd ..

# Initialize local config from detected hardware
uv run dhiyami init --engine ollama --no-download --force

# Start the API server (terminal 1)
uv run dhiyami serve --port 8000

# Start the frontend dev server (terminal 2)
cd frontend && npm run dev
```

Open:

| Page | URL |
|---|---|
| **Chat** | `http://localhost:5173/` |
| **Voice HUD** | `http://localhost:5173/dhiyami` |
| **Operations Center** | `http://localhost:5173/ops` |
| **Unified Studio** | `http://localhost:5173/unified` |
| **Gestures** | `http://localhost:5173/gestures` |
| **Biometric Auth** | `http://localhost:5173/auth` |
| **Agents** | `http://localhost:5173/agents` |
| **Settings** | `http://localhost:5173/settings` |

### Option 3 — Desktop app from source

```bash
cd Dhiyami/frontend
npm install
npm run tauri build
```

Release installers and bundles are published through GitHub Releases. macOS packaging for the companion Assistant is ZIP-only via `@electron-forge/maker-zip`; the Tauri desktop app uses its own native bundle targets.

### CLI examples

```bash
uv run dhiyami ask "Explain quicksort in two sentences."
uv run dhiyami ask --agent orchestrator --tools calculator "What is 137 * 42?"
uv run dhiyami memory index ./docs/
uv run dhiyami memory search "configuration options"
uv run dhiyami serve --host 127.0.0.1 --port 8000
uv run dhiyami doctor
```

### Python SDK example

```python
from dhiyami import dhiyami

with dhiyami() as assistant:
    print(assistant.ask("What is the capital of France?"))

result = assistant.ask_full(
    "Calculate 15% of 340",
    agent="orchestrator",
    tools=["calculator"],
)
print(result["content"])
```

### OpenAI-compatible API

```bash
uv run dhiyami serve --host 127.0.0.1 --port 8000
curl -fsS http://127.0.0.1:8000/health
```

Point any OpenAI-compatible client at `http://127.0.0.1:8000/v1`.

---

## Configuration & Local State

Dhiyami stores runtime state under a single root, `~/.dhiyami/` by default:

| Path | Purpose |
|---|---|
| `~/.dhiyami/config.toml` | Engine, model, agent, memory, learning, channel and security configuration |
| `~/.dhiyami/cloud-keys.env` | Optional provider API keys; keep permissions at `0600` and never commit |
| `~/.dhiyami/ops_state.json`, `ops_memory.json`, `ops_prefs.json`, `ops_reminders.json` | Ops studio state |
| `~/.dhiyami/phone.key`, `dhiyami_history.jsonl` | Phone pairing key and shared chat history |
| SQLite stores under `~/.dhiyami/` | Traces, telemetry, memory, audit logs, sessions |
| `Assistant/data/aura.db` | Companion Assistant local SQLite database |

Common environment overrides:

| Variable | Purpose |
|---|---|
| `DHIYAMI_HOME` | Relocate the full Dhiyami state root |
| `DHIYAMI_API_KEY` | Require Bearer/`X-API-Key` auth for `/v1/*` and `/api/*` |
| `DHIYAMI_HOST` / `DHIYAMI_PORT` | Ops server bind host/port |
| `DHIYAMI_MODEL` | Override default model |
| `DHIYAMI_VITE_PROXY_TARGET` | Frontend dev proxy target (default `http://127.0.0.1:8000`) |
| `DHIYAMI_NO_UPDATE_CHECK` | Disable CLI update check |
| `DHIYAMI_CONFIG_DIR` / `DHIYAMI_KEYS_PATH` | Relocate state dir and secret env file (`cloud-keys.env`, `0600`) |
| `DHIYAMI_PROVIDER_ORDER` | Custom failover priority (e.g. `groq,nvidia,ekoaham,ollama`) |
| `EKOAHAM_BASE_URL` / `EKOAHAM_API_KEY` | Custom OpenAI-compatible EkoAham endpoint & models |
| `OLLAMA_BASE_URL` / `OLLAMA_API_KEY` | Ollama Cloud (`https://ollama.com/v1`) or local Ollama models |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `NVIDIA_API_KEY` | Optional cloud inference credentials (see `.env.example`) |
| `ELEVENLABS_API_KEY`, `CARTESIA_API_KEY`, `EDGE_TTS_PYTHON` | Optional Internet Voice ID & Cloud Voice Cloning settings |

See [docs/getting-started/configuration.md](docs/getting-started/configuration.md) for the full reference.

---

## Security & Privacy

- **Loopback by default:** Servers bind `127.0.0.1` unless explicitly configured otherwise; non-loopback binds require an API key.
- **Request guards:** State-changing endpoints enforce Host/Origin/Content-Type checks and CORS allowlists.
- **Phone & device linking:** Off-PC requests are refused unless they present the local pairing key — including requests relayed by `tailscale serve`.
- **Secret protection:** PII/secret redaction before cloud calls, encrypted vault support, local credential files excluded by `.gitignore`.
- **SSRF & subprocess safety:** Dedicated SSRF validation, list-argument subprocess execution and sandbox helpers.
- **Audit trail:** Local SQLite audit logs and hash-chained security events for privileged operations.
- **Opt-in biometrics:** Voice/face gating is available but defaults to `authMode = "off"` until explicitly enabled.
- **Opt-in cloud and analytics:** Analytics is disabled/opt-in; cloud providers and connectors require explicit configuration.

Read [SECURITY.md](SECURITY.md) for responsible disclosure and [SECURITY-ASSESSMENT.md](SECURITY-ASSESSMENT.md) for the current assessment, residual risks and key-rotation checklist.

> **Never commit** provider keys, `cloud-keys.env`, `.env.local`, local `.claude` settings or biometric profiles. Rotate any credential that has ever been stored in repository-adjacent local files.

---

## Project Layout

```text
Dhiyami/
├── src/dhiyami/          Python package: core, engines, agents, tools, memory, learning, security, channels, CLI, server
├── frontend/             React + TypeScript + Vite UI, Tauri Rust desktop shell, PWA assets
├── rust/                 17-crate Rust workspace, PyO3 extension, memory/Rust primitives
├── Assistant/            Next.js + Electron AURA companion app and its API routes
├── scripts/              Quickstart, installer, ops server, helper scripts, tests
├── deploy/               Dockerfiles, Compose stacks, prod Nginx LB + Redis HA, staging, rollback, systemd, launchd, Windows
├── configs/              Starter TOML configuration presets
├── docs/                 MkDocs documentation source
├── examples/             Example configs and usage snippets
├── tests/                Python unit, integration, security, sandbox, CLI and eval tests
├── assets/               README banners, logos, screenshots, videos and demo media
├── pyproject.toml        Python package metadata, extras, CLI entrypoints
├── TECH_STACK.md         Detailed technology and dependency reference
├── CHANGELOG.md          Version history and notable changes
├── SECURITY-ASSESSMENT.md
├── render.yaml           Render Blueprint for the API server
├── NOTICE                Upstream attribution
└── LICENSE               Apache License 2.0
```

---

## Verification & Testing

Fast checks that work without optional cloud/live dependencies:

```bash
# Python syntax + targeted tests
python3 -m compileall -q src tests scripts examples
python3 -m unittest tests.test_jarvis_ops
python3 -W default scripts/test_dhiyami_backend.py -v   # 20 integration tests (OS operator, 161 tools, 50 agents, prod SRE suite)

# Typecheck + Frontend Vitest + Production build (56 test files)
cd frontend
npx tsc --noEmit
npm test -- --run
npm run build

# Assistant tests + typecheck + production build (10 files / 32 tests)
cd ../Assistant
npm test
npx tsc --noEmit
npm run build
```

Full development checks (needs `uv`, Rust and dev dependencies):

```bash
make setup
make test
make lint
```

The full Python suite contains 730 test files and includes optional live/cloud/GPU-marked tests. See [docs/development/contributing.md](docs/development/contributing.md) for contributor setup and marker conventions.

---

## Documentation

| Guide | Link |
|---|---|
| Documentation home | [docs/index.md](docs/index.md) |
| Installation | [docs/getting-started/installation.md](docs/getting-started/installation.md) |
| Quick start | [docs/getting-started/quickstart.md](docs/getting-started/quickstart.md) |
| Configuration | [docs/getting-started/configuration.md](docs/getting-started/configuration.md) |
| PC Voice Assistant & HUD setup | [docs/getting-started/voice-assistant.md](docs/getting-started/voice-assistant.md) |
| Android setup guide | [docs/getting-started/android.md](docs/getting-started/android.md) |
| Troubleshooting | [docs/user-guide/troubleshooting.md](docs/user-guide/troubleshooting.md) |
| Security policy | [SECURITY.md](SECURITY.md) |
| Architecture overview | [docs/architecture/overview.md](docs/architecture/overview.md) |
| CLI reference | [docs/user-guide/cli.md](docs/user-guide/cli.md) |
| Python SDK | [docs/user-guide/python-sdk.md](docs/user-guide/python-sdk.md) |
| Agents & tools | [docs/user-guide/agents.md](docs/user-guide/agents.md) · [docs/user-guide/tools.md](docs/user-guide/tools.md) |
| Channels & connectors | [docs/user-guide/channels-and-connectors.md](docs/user-guide/channels-and-connectors.md) |
| Security | [docs/user-guide/security.md](docs/user-guide/security.md) |
| Deployment | [docs/deployment/docker.md](docs/deployment/docker.md) · [docs/deployment/api-server.md](docs/deployment/api-server.md) · [docs/deployment/render.md](docs/deployment/render.md) |
| Downloads | [docs/downloads.md](docs/downloads.md) |
| Development | [docs/development/contributing.md](docs/development/contributing.md) |
| Detailed tech stack | [TECH_STACK.md](TECH_STACK.md) |
| Companion Assistant docs | [Assistant/ARCHITECTURE.md](Assistant/ARCHITECTURE.md) · [Assistant/TECH_STACK.md](Assistant/TECH_STACK.md) |

---

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before opening a pull request.

- Keep changes local-first and loopback-safe by default.
- Add tests for new engines, tools, channels, API routes and security controls.
- Do not commit secrets, local databases, personal paths or generated build output.
- Preserve attribution in `NOTICE` and `LICENSE` for upstream and third-party assets.

---

## License & Attribution

Dhiyami is licensed under the **[Apache License 2.0](LICENSE)**.

Dhiyami is a derivative work; required upstream attribution and third-party notices are preserved in **[NOTICE](NOTICE)** and **[LICENSE](LICENSE)**. Dhiyami is an independent project and is not affiliated with or endorsed by its upstream authors or Stanford University.

Dhiyami is inspired by the **Intelligence Per Watt** research initiative at [Hazy Research](https://hazyresearch.stanford.edu/) and the [Scaling Intelligence Lab](https://scalingintelligence.stanford.edu/) at Stanford SAIL.

---

<div align="center">

**Built for local-first personal AI.**

[Documentation](docs/index.md) · [Tech Stack](TECH_STACK.md) · [Security](SECURITY-ASSESSMENT.md) · [Changelog](CHANGELOG.md)

</div>
