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

**[Quick Start](#quick-start)** · **[Features](#features)** · **[Architecture](#architecture)** · **[Tech Stack](TECH_STACK.md)** · **[Documentation](#documentation)** · **[Support](#support-dhiyami)**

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
- [Support Dhiyami](#support-dhiyami)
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

<img src="assets/dhiyami_demo_reel.webp" alt="Dhiyami demo reel" width="100%" />

</div>

### Voice HUD & Pilot Demos

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/dhiyami-demo.gif" alt="Dhiyami voice HUD demo" width="100%" />
      <br />
      <b>Voice HUD</b> — wake word, streaming voice and the reactive neural orb
    </td>
    <td width="50%" align="center">
      <img src="assets/pilot-demo.gif" alt="Dhiyami pilot demo" width="100%" />
      <br />
      <b>Pilot</b> — natural-language control of apps, windows and workflows
    </td>
  </tr>
</table>

### Multiple Looks, One Brain

Pick a HUD style that fits your setup — from the classic filament web to the Live2D-style orb and custom themes. Switch any time from **Settings → Core**.

<div align="center">

<img src="assets/dhiyami-looks.png" alt="Dhiyami HUD looks and themes" width="100%" />

</div>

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

### Voice HUD, Desktop & OS Automation
- **Dhiyami Voice HUD:** Wake word, streaming voice interaction, voice profiles, **Vision mode** (webcam frame Q&A with MediaPipe tracking), a live WebGL2 **neural orb** that reacts to thought, speech, tool calls and errors, plus **shared phone ↔ PC chat history**.
- **Tauri 2 desktop app:** Tray integration, global shortcuts, autostart, updater, notifications and native OS bridges.
- **PC control & automation:** App launching, window/process management, screenshots, OCR/digitalisation, clipboard/workflow helpers and natural-language OS commands.
- **Hand gesture control:** MediaPipe hand tracking with Wayland/Sway gesture actions, Air Mouse and configurable gesture-to-OS mappings.
- **Biometric gate:** Optional local 34-D voiceprint and 40-D face authorization policy — **off by default**.

### Security, Research & Operations Studio
- **Ops & orchestration server** (`scripts/ops_dev_server.py`): local operations dashboard, multi-agent swarm, custom tools, vault, automations, reminders, channels and approvals.
- **Startup Lab:** PII/secret redaction gateway, multi-model evaluation arena, token/cost telemetry and budget guards.
- **Authorized pentest & bug-bounty workbench:** ROE scope guard, passive recon, optional `nmap`, CVSS 3.1 reporting, OWASP/LLM red-team suites and hash-chained audit logs.
- **Data protection controls:** SSRF checks, secret scanning, content redaction, subprocess sandboxing, SQLite audit trails and fail-closed container/WASM sandbox modules.
- **Audio & speech services:** Faster-Whisper, OpenAI Whisper, Deepgram, edge-tts, Kokoro, eSpeak-NG and browser speech APIs.
- **Channels & connectors:** Telegram, Discord, Slack, WhatsApp, Gmail/email, Signal, Matrix, Mattermost, Teams, IRC, LINE, Viber, Messenger, Reddit, Mastodon, XMPP, Rocket.Chat, Zulip, Twitch, Nostr, Twilio/SMS, SendBlue and webhook connectors.

### AURA Assistant (`Assistant/`)

<table>
  <tr>
    <td width="88" valign="top">
      <img src="assets/dhiyami-slack-icon.png" alt="Dhiyami integrations icon" width="72" />
    </td>
    <td valign="top">
      Optional companion app built with <b>Next.js 16 App Router + React 19 + Electron 45</b>. Includes chat, agents/tasks, knowledge, memory, security workbench, voice, digitalisation, visualisation, settings, and billing/auth API routes. Ships with Vitest tests, TypeScript typechecking and Electron Forge packaging (ZIP for macOS, Squirrel for Windows, DEB for Linux).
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
| **Deployment** | Docker, Docker Compose, Render, systemd, launchd, Windows service scripts |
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
git clone https://github.com/dhiyami/Dhiyami.git
cd Dhiyami
./scripts/quickstart.sh
```

The script checks Python/Node/Rust prerequisites, prepares dependencies, installs/pulls a starter Ollama model when available, starts the backend and frontend, and opens `http://localhost:5173`.

### Option 2 — Manual source setup

```bash
git clone https://github.com/dhiyami/Dhiyami.git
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
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `NVIDIA_API_KEY` | Optional cloud inference credentials |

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

Read [SECURITY-ASSESSMENT.md](SECURITY-ASSESSMENT.md) for the current assessment, residual risks and key-rotation checklist.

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
├── deploy/               Dockerfiles, Compose stacks, systemd, launchd, Windows service scripts
├── configs/              Starter TOML configuration presets
├── docs/                 MkDocs documentation source
├── examples/             Example configs and usage snippets
├── tests/                Python unit, integration, security, sandbox, CLI and eval tests
├── assets/               README banners, logos, demo media and donation QR codes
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
python3 scripts/test_dhiyami_backend.py

# Frontend build + Vitest (35 files / 168 tests)
cd frontend
npm run build
npm test -- --run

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

The full Python suite contains 693 test files and includes optional live/cloud/GPU-marked tests. See [docs/development/contributing.md](docs/development/contributing.md) for contributor setup and marker conventions.

---

## Documentation

| Guide | Link |
|---|---|
| Documentation home | [docs/index.md](docs/index.md) |
| Installation | [docs/getting-started/installation.md](docs/getting-started/installation.md) |
| Quick start | [docs/getting-started/quickstart.md](docs/getting-started/quickstart.md) |
| Configuration | [docs/getting-started/configuration.md](docs/getting-started/configuration.md) |
| PC Voice Assistant & HUD setup | [docs/getting-started/voice-assistant.md](docs/getting-started/voice-assistant.md) |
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

## Support Dhiyami

Dhiyami is an independent, open-source project. If it is useful to you and you would like to support development, you can donate via UPI or USDT (ERC-20).

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/donate-upi.png" alt="Donate via UPI" width="220" />
      <br />
      <b>UPI</b>
    </td>
    <td width="50%" align="center">
      <img src="assets/donate-usdt-erc20.png" alt="Donate via USDT ERC-20" width="220" />
      <br />
      <b>USDT (ERC-20)</b>
    </td>
  </tr>
</table>

Thanks for helping keep Dhiyami local-first and independent.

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
