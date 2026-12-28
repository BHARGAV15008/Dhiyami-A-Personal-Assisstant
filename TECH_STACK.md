# Dhiyami — Tech Stack

This document describes the technologies, runtime requirements, major modules, optional dependencies, and deployment tooling used in the Dhiyami repository.

For the high-level product overview, see [README.md](README.md). For the five-primitive architecture, see [docs/architecture/overview.md](docs/architecture/overview.md).

---

## 1. At a Glance

| Layer | Technology | Version / Source | Role |
|---|---|---|---|
| Python runtime | Python | `>=3.11,<3.14` (`pyproject.toml`) | Core package, CLI, API server, agents, tools, memory, evals |
| Python packaging | `hatchling`, `hatch-vcs`, `uv` | `pyproject.toml` | Distribution metadata, extras, lockfile workflows |
| CLI | Click | `click>=8` | `dhiyami` / `dhiyami-eval` commands |
| API server | FastAPI, Uvicorn, Pydantic | Optional `server` / `desktop` extras | OpenAI-compatible HTTP/SSE/WebSocket API |
| Native acceleration | Rust 1.89, PyO3, Maturin | `rust/rust-toolchain.toml` | 17-crate workspace and `dhiyami_rust` Python extension |
| Frontend | React 19, TypeScript, Vite 8 | `frontend/package.json` | Browser HUD, chat, ops dashboard, studio, gestures, auth |
| Desktop shell | Tauri 2 + Rust | `frontend/src-tauri/Cargo.toml` | Native desktop app, tray, shortcuts, updater, OS keyring, hardened CSP |
| Android mobile app | Tauri 2 Mobile + Kotlin + Gradle | `android/` | `com.dhiyami.phone` plugins (Brain, Command, Pilot, Voice, Update, Lessons), QR PC link, offline Gemma |
| Companion app | Next.js 16, React 19, TypeScript 5.7, Electron 45 | `Assistant/package.json` | AURA Assistant web/desktop companion |
| Localization | JSON language packs | `src/dhiyami/languages/` | Modular UI/assistant localization (`en.json`, `hi.json`) |
| Local operations backend | Python stdlib HTTP server + `prod_runtime` + `system_operator_helper` | `scripts/ops_dev_server.py`, `scripts/system_operator_helper.py` | Ops Center, OS Operator (`19` `SYSTEM_TOOLS`), streaming tool loop, Swarm, security studio, biometric/voice/gesture APIs, telemetry |
| Production runtime & cache | Redis 7 (+ in-memory LRU fallback), SQLite WAL pool, Brotli/Gzip, Argon2id/scrypt, TOTP 2FA | `src/dhiyami/server/prod_runtime.py` | Caching, pooling, RBAC/RLS, circuit breakers, queues, backups, P95 tracing |
| Swarm & specialized tools | 50 grouped agents (11 groups), 123 Cyber tools, 59 AI/ML tools | `multi_agent.py`, `cyber_arsenal_pack.py`, `aiml_arsenal_pack.py` | Parallel agent orchestration, real security/ML execution, grouped reports |
| Primary datastore | SQLite (WAL + connection pool + indexes), JSON/TOML configs | `prod_runtime.py`, `dhiyami_safety.py`, `rusqlite` | Local config, memory, traces, telemetry, audit, jobs, backups, RLS state |
| Testing | Vitest, Python `unittest`/`pytest`, TypeScript, shell checks | Repo scripts | Frontend (`56` test files), Assistant (`32` tests), Python (`730` test files) |
| Quality & security automation | Pre-commit (Ruff), SAST & secret scanners, dependency audit checks | `.pre-commit-config.yaml`, `frontend/scripts/check-audit.mjs`, `SECURITY.md` | Lint/format hooks, scanner/redaction coverage, advisory exception checks |
| Deployment & scaling | Docker, Compose HA (Nginx LB + Redis + 3 API replicas), Render, systemd, launchd, rollback | `deploy/`, `deploy/prod/`, `render.yaml` | Local, staging, horizontal scaling, CDN edge rules, health-gated rollbacks |

---

## 2. Repository Layout

```text
Dhiyami/
├── src/dhiyami/          Python application package & production runtime
├── frontend/             React/Vite PWA, Celestial Crest brand, Tauri desktop shell
├── android/              Android mobile project & Tailwind/WebView bridge
├── rust/                 Rust workspace and PyO3 extension
├── Assistant/            AURA Next.js + Electron companion app
├── scripts/              Quickstart, installer, ops server, helpers, integration tests
├── deploy/               Docker, prod Nginx LB + Redis HA, staging, systemd, launchd, Windows
├── configs/              Starter TOML presets
├── docs/                 MkDocs documentation source
├── examples/             Usage examples
├── tests/                Python test suite
├── assets/               Dhiyami logo/banner, screenshots (.png + .webp), narrated MP4s, GIF/WebP reels
├── pyproject.toml        Python package and extras
├── README.md             Project overview and quick start
└── TECH_STACK.md         This document
```

---

## 3. Python Core & CLI

### Runtime and packaging

- **Python:** 3.11 through 3.13. Python 3.14 is intentionally excluded until editable/native dependency wheels are supported.
- **Build backend:** `hatchling` with `hatch-vcs` for version derivation from Git tags; fallback version for non-Git builds.
- **Environment manager:** `uv`, with `uv.lock` checked in and `uv run` recommended for CLI commands.
- **Package name:** `dhiyami`.
- **Console entrypoints:**
  - `dhiyami = "dhiyami.cli:main"`
  - `dhiyami-eval = "dhiyami.evals.cli:main"`

### Core Python dependencies

`pyproject.toml` defines the base dependency set:

- `click` — CLI framework
- `httpx`, `aiohttp`, `requests` — HTTP clients
- `openai` — OpenAI-compatible client support
- `tomlkit` — TOML config parsing/writing
- `rich`, `pygments` — terminal output and syntax highlighting
- `croniter` — cron scheduling
- `filelock`, `psutil` — local process/lock management
- `python-telegram-bot`, `websockets` — messaging and realtime transport
- `datasets`, `fsspec`, `lxml`, `multidict`, `tzdata`, `urllib3` — data, parsing, and runtime utilities
- `posthog` — optional/controlled analytics client dependency

### CLI surface

Registered command groups include:

- `init`, `ask`, `chat`, `serve`, `gui`, `doctor`
- `model`, `memory`, `mine`, `pearl`
- `agent` / `agents`, `workflow`, `skills`, `scheduler`, `operators`
- `channel` / `channels`, `connect`, `digest`
- `telemetry`, `bench`, `eval`, `optimize`, `feedback`
- `vault`, `add`, `host`, `gateway`, `compose`, `tool`, `registry`, `config`
- `start`, `stop`, `restart`, `status`, `quickstart`, `self-update`

The `src/dhiyami/cli/` package contains the Click command implementations; the older documentation in [docs/user-guide/cli.md](docs/user-guide/cli.md) remains the command reference.

### API server

- **Framework:** FastAPI + Uvicorn, with Pydantic models.
- **Entrypoint:** `dhiyami serve` (`src/dhiyami/cli/serve.py`, `src/dhiyami/server/`).
- **Protocol:** OpenAI-compatible Chat Completions API at `/v1/chat/completions`, model listing at `/v1/models`, health at `/health`, plus Dhiyami-specific agent, memory, telemetry, workflow, trace, security, and ops routes.
- **Streaming:** SSE and WebSocket support.
- **Security controls:** loopback default bind, optional `DHIYAMI_API_KEY` Bearer/`X-API-Key` auth, Origin/Host/Content-Type guards, CORS allowlisting, SSRF protection, rate limiting helpers, secret redaction, and audit logging.
- **Generated UI:** production frontend assets are bundled under `src/dhiyami/server/static/`.

---

## 4. Rust Workspace & Native Extension

### Toolchain

- **Rust:** pinned to `1.89` in `rust/rust-toolchain.toml`.
- **Workspace resolver:** Cargo resolver 2.
- **Python bridge:** PyO3 + Maturin; Python import name is `dhiyami_rust`.
- **Build command:** `uv run maturin develop -m rust/crates/dhiyami-python/Cargo.toml` or `uv run maturin develop --manifest-path rust/crates/dhiyami-python/Cargo.toml`.

### Rust crates

The workspace contains 17 crates:

| Crate | Domain |
|---|---|
| `dhiyami-core` | Shared core types and runtime utilities |
| `dhiyami-engine` | Native engine abstractions |
| `dhiyami-agents` | Agent runtime primitives |
| `dhiyami-tools` | Tool infrastructure |
| `dhiyami-learning` | Learning and optimization primitives |
| `dhiyami-telemetry` | Telemetry primitives |
| `dhiyami-traces` | Trace primitives |
| `dhiyami-security` | Security scanners and policy primitives |
| `dhiyami-mcp` | MCP support |
| `dhiyami-python` | PyO3 Python binding crate (`dhiyami_rust`) |
| `dhiyami-sessions` | Session management primitives |
| `dhiyami-workflow` | Workflow execution primitives |
| `dhiyami-skills` | Skills primitives |
| `dhiyami-recipes` | Recipes primitives |
| `dhiyami-templates` | Templates primitives |
| `dhiyami-a2a` | Agent-to-Agent protocol primitives |
| `dhiyami-scheduler` | Scheduler primitives |

Key Rust dependencies include `serde`, `serde_json`, `toml`, `tokio`, `reqwest` with rustls, `rusqlite`, `sha2`, `uuid`, `parking_lot`, `pyo3`, `meval`, `rig-core`, `schemars`, `time`, and `ed25519-dalek`.

---

## 5. AI, LLM & Agent Runtime

### Inference engines

Engine implementations are registered through `EngineRegistry` in `src/dhiyami/engine/`.

| Engine | Integration |
|---|---|
| `ollama` | Native Ollama HTTP API |
| `vllm` | OpenAI-compatible server |
| `sglang` | OpenAI-compatible server |
| `llamacpp` / `llama.cpp` | OpenAI-compatible server |
| `mlx` | Local MLX server |
| `lmstudio` | OpenAI-compatible server |
| `litellm` | LiteLLM gateway |
| `openai` / `openai_compat` | OpenAI-compatible providers |
| `cloud` | OpenAI, Anthropic, Google SDKs |
| `nim` | NVIDIA NIM API |
| `omniroute` | OmniRoute local router |
| `afm` | Apple Foundation Models on Apple Silicon |
| `gemma_cpp` | Gemma C++/Python runtime |
| `multi` | Multi-engine/federated routing helper |

Optional extras select runtime dependencies, for example:

- `inference-vllm`, `inference-cloud`, `inference-google`, `inference-litellm`, `inference-gemma`, `inference-mlx`
- `afm` for Apple Foundation Models
- `gpu-metrics` / `energy-amd` / `energy-apple` / `energy-all` for hardware telemetry
- `mining-pearl-vllm`, `mining-pearl-cpu` for Pearl mining integrations

### Agents

Agent implementations live under `src/dhiyami/agents/` and register with `AgentRegistry`:

- `simple` — single-turn inference
- `orchestrator` — multi-turn tool-calling agent
- `native_react` — thought/action/observation loop
- `native_openhands` / `openhands` — OpenHands-style execution (optional `openhands` extra)
- `rlm` — recursive language model with persistent REPL
- `claude_code` — Claude Agent SDK subprocess runner
- `operative` and `monitor_operative` — persistent and long-horizon scheduled agents
- Research, deep research, morning digest, proactive, channel, and manager agents

Agent support includes tool discovery, tool-executor wrappers, loop guards, prompt loading, sandbox wrappers, and event/trace emission.

### Tools & MCP

Built-in tools registered via `ToolRegistry` include:

- Calculator, think/scratchpad, retrieval, LLM helper, file read/write, apply-patch, shell execution, Docker shell execution
- Browser automation (Playwright) and browser accessibility-tree tools
- Web search (Tavily, Serply, Firecrawl, You.com, DuckDuckGo)
- Code interpreter, REPL, knowledge search/SQL, memory index/search/store
- Git status/diff/log/commit, PDF extraction, image generation, weather, TTS, audio transcription
- Agent spawning/messaging/listing/killing, channel send/list/status, calendar, skills, user/memory profile tools, CUA/computer-use helpers

MCP support is implemented in `src/dhiyami/mcp/` and supports external MCP servers alongside built-in tools.

### Memory & retrieval

- **Default:** SQLite + FTS5, with local persistence and zero external services.
- **Optional backends:** FAISS dense vectors, ColBERTv2 late interaction, BM25, and Hybrid Reciprocal Rank Fusion.
- **Features:** document ingestion, chunking, embedding providers, retrieval context injection, source attribution, PDF ingestion, memory CLI, and Rust-backed memory indexing/search through `dhiyami_rust`.
- **Storage configuration:** `[tools.storage]` in `~/.dhiyami/config.toml` (with legacy `[memory]` compatibility).

### Learning, evaluation & telemetry

- **Traces:** SQLite trace store, collector, analyzer, and interaction step recording.
- **Routing:** heuristic and learned routing policies under `src/dhiyami/learning/routing/`.
- **Training/optimization:** SFT and GRPO trainers, LoRA helpers, DSPy/GEPA/ACE optimizer modules, prompt/config optimization, and LLM-guided spec search.
- **Evaluation:** benchmarks, dataset providers, scorers, comparison table generation, knowledge-base and use-case evals (`dhiyami-eval`).
- **Telemetry:** local SQLite telemetry store/aggregator, token and latency tracking, energy metrics via `pynvml`, `amdsmi`, and Apple Silicon IOReport libraries.
- **Research integrations:** optional WandB and Google Sheets eval tracking.

---

## 6. Memory, Data & Local State

| Data type | Technology | Location |
|---|---|---|
| Configuration | TOML via `tomlkit` | `~/.dhiyami/config.toml` |
| Provider keys | Local text env file | `~/.dhiyami/cloud-keys.env` |
| Memory / RAG index | SQLite/FTS5 or optional vector backends | Under `~/.dhiyami/` and configured storage paths |
| Traces & telemetry | SQLite | Under `~/.dhiyami/` |
| Audit logs | SQLite/hash-chained records | Under `~/.dhiyami/` |
| Ops state | JSON files | `~/.dhiyami/ops_state.json`, `ops_memory.json`, `ops_prefs.json`, `ops_reminders.json` |
| Pairing/phone | Local key/config files | `~/.dhiyami/phone.key`, `~/.dhiyami/dhiyami_history.jsonl` |
| Companion Assistant | SQLite (`Assistant/data/aura.db`) | `Assistant/data/` in source checkouts |
| Desktop cache/store | Rust `rusqlite` + Tauri files | Tauri application data directories |

`DHIYAMI_HOME` overrides the state root. `$XDG_DATA_HOME/dhiyami` is supported, falling back to `~/.dhiyami`.

---

## 7. Channels, Connectors & Scheduling

### Messaging channels

Channel implementations live in `src/dhiyami/channels/` and register through `ChannelRegistry`. Supported/available adapters include:

- Telegram, Discord, Slack, WhatsApp (Baileys bridge and other adapter), Gmail/email, SendBlue, Twilio SMS
- Signal, Matrix, Mattermost, Microsoft Teams, IRC, Feishu, Google Chat
- LINE, Viber, Facebook Messenger, Reddit, Mastodon, XMPP, Rocket.Chat, Zulip, Twitch, Nostr
- BlueBubbles/iMessage, generic webchat and webhook connectors

Channel dependencies are split into optional extras such as `channel-telegram`, `channel-discord`, `channel-slack`, `channel-line`, `channel-viber`, `channel-messenger`, `channel-reddit`, `channel-mastodon`, `channel-xmpp`, `channel-rocketchat`, `channel-zulip`, `channel-twitter`, `channel-twitch`, `channel-nostr`, `channel-twilio`, `channel-gmail`.

### Scheduling & workflows

- **Scheduler:** `croniter`-based task scheduler with SQLite persistence, pause/resume/cancel, background polling, and scheduler tools.
- **Workflows:** workflow definitions, execution, and template loading under `src/dhiyami/workflow/` and `templates/`.
- **Sessions:** session storage and identity handling under `src/dhiyami/sessions/`.
- **A2A:** Agent-to-Agent JSON-RPC server/client support under `src/dhiyami/a2a/`.

---

## 8. Voice, Speech & Vision

### Speech stack

- **Speech-to-text:** Faster-Whisper, OpenAI Whisper, Deepgram (`speech`, `speech-deepgram`, `desktop` extras).
- **Text-to-speech:** edge-tts, Kokoro, eSpeak-NG, browser Web Speech API, local voice profiles (Dhiyami and Urvashi profiles are intentionally preserved).
- **Audio I/O:** `sounddevice`, `soundfile`, `av`, `onnxruntime`; Web Audio/Microphone APIs in the browser.
- **Wake word:** openWakeWord and fuzzy speech-recognition matching for Dhiyami wake-word variants.
- **Voice operations:** local voiceprint enrollment/verification, challenge-response flow, biometric policy enforcement, and optional voice cloning integrations documented in the Assistant docs.

### Vision & desktop interaction

- **MediaPipe Tasks Vision:** face landmarker and gesture recognizer in the frontend (`@mediapipe/tasks-vision`, model assets under `frontend/public/mediapipe/`).
- **Hand gestures:** wayland/Sway gesture helper (`scripts/hand_gesture_helper.py`) with configurable OS actions.
- **Screen/desktop:** screenshot, OCR/digitalisation, window/process/app management, browser tools, and optional Windows UI Automation.
- **3D HUD & Sentinel Mode:** custom WebGL2 neural orb (automatically disposed when switching to humanoid mode to avoid WebGL context loss) and **Sentinel Mode** (`frontend/public/sentinel/index.html`) — Three.js 0.170.0 (`EffectComposer`, `UnrealBloomPass`, ~90k particles, Lee Perry-Smith featureless scan) with a standalone animated Canvas 2D hologram fallback (ridged mountains, branching amber lightning rivers, particle bust, gold neural plexus, dust), immediate module-error fallback triggers, and per-path `SENTINEL_CSP` / `X-Frame-Options: SAMEORIGIN` middleware (`src/dhiyami/server/middleware.py`).

---

## 9. Frontend & Tauri Desktop

### Frontend (`frontend/`)

- **Framework:** React 19 + TypeScript + Vite 8.
- **Routing:** React Router 8.
- **Styling/UI:** Tailwind CSS 4, Base UI, `class-variance-authority`, `clsx`, `tailwind-merge`, Lucide icons, Sonner notifications, `SkeletonCard`/`EmptyStateCard`, optimistic UI + Undo actions, inline accessible form errors, and zero-CLS sizing.
- **Performance & search:** `React.lazy` code-split routes, `rolldownOptions` chunk groups (`react`, `markdown`, `charts`, `router`), `useDebouncedValue` search debouncing, 25-row catalog pagination, `loading="lazy"` media, and WebP screenshot assets (`assets/screenshots/*.webp`).
- **State/data:** Zustand, custom hooks/services, and typed `ProdTelemetry` / feature-flag / backup controls (`opsApi.ts`).
- **Visualisation:** Recharts, custom WebGL/canvas HUD, 3D system/scanner views.
- **Content rendering:** `react-markdown`, `remark-gfm`, `remark-math`, `rehype-highlight`, `rehype-katex`, KaTeX.
- **Animation:** `motion`.
- **PWA:** `vite-plugin-pwa` with generated service worker and manifest.
- **Fonts/assets:** Geist variable font, MediaPipe models under `public/mediapipe/`.
- **Analytics client:** `posthog-js` dependency with local guard/configuration controls.
- **Tests:** Vitest 5 (56 test files in the current tree).
- **Build output:** `npm run build` emits code-split assets (route-lazy `App` + `DhiyamiPage`, `7.38 kB` entry chunk) to `../src/dhiyami/server/static/` for the FastAPI server with zero Vite/Rollup warnings.

### Tauri desktop (`frontend/src-tauri/`)

- **Shell:** Tauri 2 with Rust backend (`dhiyami-desktop` crate).
- **Plugins:** autostart, dialog, global shortcut, notification, process, shell, single-instance, updater.
- **Rust dependencies:** `tokio`, `reqwest`, `serde`, `serde_json`, `toml_edit`, and platform-specific `keyring` backends (macOS/Windows/Linux Secret Service).
- **Packaging:** `npm run tauri build`; deep-link scheme is `dhiyami`.
- **OS integration:** tray icon, autostart, global shortcuts, updater, native notifications, window management.
- **Security policy & CSP:** `frontend/src-tauri/tauri.conf.json` allows `https://cdn.jsdelivr.net` in `script-src` and `'self'` in `frame-src` solely for the sandboxed same-origin Sentinel iframe.

### Frontend routes

`/` Chat, `/dashboard`, `/ops`, `/unified`, `/gestures`, `/auth`, `/settings`, `/get-started`, `/data-sources`, `/agents`, `/logs`, `/dhiyami` Voice HUD, and `/hand-bg`.

---

## 10. Ops, Security & Automation Layer

### Local ops server, OS Operator & production runtime (`scripts/ops_dev_server.py`, `scripts/system_operator_helper.py`, `src/dhiyami/server/prod_runtime.py`)

- **Role:** Local Operations Center API, full OS Operator (`19` `SYSTEM_TOOLS` exposed to chat `/v1/chat/completions` & voice `/v1/dhiyami/reply/stream` via multi-turn OpenAI-compatible `_stream_or_tool_loop`, plus `/v1/ops/system-tools`), 50-agent grouped swarm (`multi_agent.py` + `security_aiml_catalog.py`), 123+ Cybersecurity & 59+ AI/ML specialized tools (`cyber_arsenal_pack.py`, `aiml_arsenal_pack.py`, `cyber_defense_tools.py`, `specialist_tools.py`), grouped Markdown/JSON report generator, voice/biometric endpoints, and 36-gesture OS controls.
- **OS Operator & Safety Gates:** Live host-OS context injection (`get_host_environment_summary`), local port & socket scanning (`ss -tulnp`, `net_monitor`, `nmap`), network/Wi-Fi, CPU/RAM/disk/battery/thermals, `systemd` services, process signals, controlled shell execution (`run_shell`) with catastrophic blocklist + yes/cancel confirmation holds, file ops, Wayland/Sway app/window/input/clipboard/notification control, cyber audits, and zero-leak SQLite (`SQLitePool.close_all()`, explicit `con.close()`) & `HTTPError.close()` resource cleanup.
- **Caching & performance:** Optional Redis (`REDIS_URL`) with thread-safe in-memory LRU+TTL cache, bounded SQLite LIFO connection pool (`WAL`, `busy_timeout=5000`, indexed tables, anti-N+1 batch queries), `br`/`gzip` HTTP compression + `Vary: Accept-Encoding`, `ETag` (`304 Not Modified`), and paginated `/v1/ops/tools` + `/v1/ops/vault`.
- **Security hardening:** Argon2id/scrypt password hashing (`hash_password`), RBAC (`admin`/`operator`/`analyst`/`viewer`), Row-Level Security (`rls_items` isolated by `owner_id`), sliding-window `RateLimiter` (`429`), `HttpOnly; Secure; SameSite=Strict` cookies, RFC 6238 TOTP 2FA (`/v1/auth/2fa/*`), HMAC-SHA256 webhook verification (`/v1/webhooks/verify-signature`), loopback default, Origin/Host/Content-Type guards, and 16 MiB request cap.
- **Scale & observability:** Per-provider `CircuitBreakerRegistry`, `Idempotency-Key` deduplication (`X-Idempotent-Replay`), SQLite-backed `BackgroundJobQueue` (`/v1/ops/jobs`), automated SHA-256 verified `.db.gz` backups (`/v1/ops/backups/create`), W3C `traceparent` distributed tracing, rolling **P50/P95/P99 latency**, structured JSON logs, error tracker, `/v1/health/live` & `/v1/health/ready`, and runtime feature flags (`/v1/ops/feature-flags`).

### Security stack (`src/dhiyami/security/`)

- Secret and PII scanners/redactors
- Guardrails wrapper for inference engines
- SSRF IP/host validation
- Subprocess sandbox helpers (`subprocess_sandbox.py`)
- Data-boundary audit and capability policy
- Injection scanner, taint tracking, credential stripping, severity policy, file policy, rate limiter, runtime guards
- Signed audit logging and Merkle/hash-chain security records
- Sandbox implementations: Docker/Podman container runner with mount allowlist, fail-closed JSON-stdio container entrypoint, and optional Wasmtime runner

### Security workbench features

- **Authorized pentest/bug bounty:** ROE scope guard, passive recon, optional `nmap`, CVSS 3.1 report generation, OWASP WSTG/Cheat Sheet/API/LLM/container/Kubernetes guide ingestion, LLM red-team probes, secret/CVE scanning.
- **External optional tools:** `nmap`, `openssl`, `dig`, `whois`, `pdftotext`, `espeak-ng`, Ollama, Docker/Podman, browser automation binaries.
- **Biometrics:** voiceprint and face landmark verification helpers; auth mode defaults to `off` until configured.
- **Gesture control:** 36-gesture catalog, mediapipe tracking, Wayland/Sway integration, cursor loupe, and configurable actions.
- **PC automation:** `pc_manager_helper.py`, `pc_control`, `desktop_control`, `browser_control`, and approval-gated OS commands.

---

## 11. Companion Assistant (`Assistant/`)

`Assistant/` is a separate Next.js + Electron app bundled in this repository. It shares the repo but has its own `package.json`, `TECH_STACK.md`, architecture docs, tests, and build pipeline.

### Implemented application stack

- **Web framework:** Next.js 16 App Router, React 19, TypeScript 5.7.
- **Styling:** Tailwind CSS 4, PostCSS, Lucide icons.
- **Desktop shell:** Electron 45, Electron Forge 8, Vite plugin, Squirrel (Windows), ZIP (macOS), DEB (Linux).
- **Observability:** OpenTelemetry SDK/exporters and Sentry Next.js/Electron.
- **Voice/media:** `onnxruntime-node`, `microphone-stream`, `node-record-lpcm16`.
- **State/UI:** React Markdown, Remark GFM, custom views for chat, dashboard, agents/tasks, knowledge, memory, security, voice, digitalisation, visualisation, settings, and tools.
- **Testing:** Vitest 5 (10 test files, 32 tests in the current tree), TypeScript `tsc --noEmit`, Next production build.
- **Local data:** SQLite database at `Assistant/data/aura.db`.

### Documented production blueprint

The Assistant documentation (`Assistant/ARCHITECTURE.md`, `Assistant/TECH_STACK.md`) describes a target production architecture that is broader than the local prototype included in this tree:

- PostgreSQL 16 + pgvector, Redis 7 Streams, S3-compatible object storage
- Kubernetes/Compose deployment, OpenTelemetry/Grafana/Sentry
- Cloud LLM routing (GLM-4.6 family) plus local Ollama fallback (`Dhiyami-V2` security brain reference in docs)
- Home Assistant/MQTT, Android mobile shell, and multi-region deployment notes

Treat those items as the documented product blueprint unless the corresponding adapter or deployment manifests are present in the working tree.

---

## 12. Deployment & Packaging

### Containers & production horizontal scaling

- `deploy/docker/Dockerfile` — CPU API/server image
- `deploy/docker/Dockerfile.gpu` — NVIDIA CUDA image
- `deploy/docker/Dockerfile.gpu.rocm` — AMD ROCm image
- `deploy/docker/Dockerfile.sandbox` — network-disabled sandbox image; `ENTRYPOINT` runs `python -m dhiyami.sandbox.entrypoint`
- `deploy/docker/docker-compose.yml`, `docker-compose.gpu.nvidia.yml`, `docker-compose.gpu.rocm.yml`
- `deploy/prod/docker-compose.prod.yml` — horizontal scaling (`3` stateless `dhiyami-api` replicas + `redis:7.4-alpine` + `nginx:1.27-alpine` load balancer + health checks)
- `deploy/prod/nginx-lb.conf` — `least_conn` upstream load balancer, Gzip/Brotli edge compression, immutable CDN cache headers (`/assets/`), rate-limit zone, and WebSocket proxy
- `deploy/prod/staging.env.example` & `deploy/prod/rollback.sh` — staging environment separation and `/v1/health/ready`-verified automatic rollback script

### Platform deployment

- **Render Blueprint:** `render.yaml` deploys the FastAPI Docker image with explicit port, `DHIYAMI_API_KEY` generation, cloud engine selection, and `DHIYAMI_HOME`.
- **systemd:** `deploy/systemd/dhiyami.service`
- **macOS launchd:** `deploy/launchd/com.dhiyami.plist`
- **Windows:** `deploy/windows/install.ps1`, `deploy/windows/dhiyami-service.ps1`, `deploy/windows/README.md`
- **Linux/macOS quickstart:** `scripts/quickstart.sh`, `scripts/install/install.sh`, `scripts/install/*`
- **Windows launcher:** `Start Dhiyami.cmd`

---

## 13. Testing, Linting & Quality

| Area | Tooling | Example |
|---|---|---|
| Python syntax | `compileall` | `python3 -m compileall -q src tests scripts examples` |
| Python tests | `unittest` / `pytest` / `pytest-asyncio` / `respx` | `python3 -W default scripts/test_dhiyami_backend.py -v` (`20` integration tests), `python3 -m unittest tests.test_jarvis_ops`, `make test` |
| Python lint/format | Ruff | `uv run ruff check src/ tests/`, `uv run ruff format --check src/ tests/` |
| Frontend build | TypeScript + Vite | `cd frontend && npm run build` |
| Frontend tests | Vitest | `cd frontend && npm test -- --run` |
| Assistant tests | Vitest | `cd Assistant && npm test` |
| Assistant types | TypeScript | `cd Assistant && npx tsc --noEmit` |
| Assistant build | Next.js | `cd Assistant && npm run build` |
| Shell scripts | `bash -n` | syntax check all `.sh` files |
| Rust | Cargo / rustfmt / clippy | `cargo test --manifest-path rust/Cargo.toml` when Rust toolchain is installed |

The Python test tree contains **730 test files** and uses pytest markers for optional hardware, network, live-inference, cloud, Docker, and model-hub lanes. Optional/live tests are intentionally not part of the default fast path.

### Prerequisites for full checks

- `uv` with Python 3.11–3.13
- Rust 1.89 + Cargo
- Node.js 22.22+ and npm 11.19+
- Docker/Podman only for container/sandbox tests
- GPU/Apple Silicon and model downloads only for hardware/live tests

---

## 14. External Services & Optional Providers

Dhiyami works locally with Ollama or another local engine. Optional external integrations include:

- **Cloud inference:** OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, NVIDIA NIM, LiteLLM-compatible gateways
- **Search:** Tavily, Serply, Firecrawl, You.com, DuckDuckGo fallback
- **Messaging/email:** Telegram Bot API, Discord, Slack, Gmail/OAuth, Twilio, SendBlue, and other channel providers
- **Observability/eval:** PostHog (controlled), Sentry/OpenTelemetry in Assistant, WandB, Google Sheets
- **Desktop/mobile:** Tauri updater/plugin endpoints, feed URLs, voice API providers, optional Ollama/OmniRoute services

API keys and OAuth tokens must be supplied locally through environment variables or `~/.dhiyami/cloud-keys.env`; they should never be committed to the repository.

---

## 15. Hardware & Platform Notes

- **Minimum:** modern CPU, 8 GB RAM recommended for basic local inference; storage depends on model sizes and document corpora.
- **GPU acceleration:** NVIDIA CUDA (vLLM/llama.cpp), AMD ROCm, Apple Silicon MLX.
- **Apple Silicon:** MLX and Apple Foundation Models (`afm`) require macOS 26+ with Apple Intelligence; AFM SDK requires Xcode.
- **Windows:** native installer scripts expect WSL2 for the bash-based installer; some desktop/UI automation extras are Windows-specific.
- **Linux desktop:** Wayland/Sway gesture integration requires compatible display/session tooling.
- **macOS packaging:** Assistant's Electron Forge config intentionally ships macOS as ZIP only; the Tauri desktop app uses native bundle targets.

---

## 16. Related Documentation

- [README.md](README.md) — overview, quick start, verification
- [docs/architecture/overview.md](docs/architecture/overview.md) — five primitives and source layout
- [docs/getting-started/installation.md](docs/getting-started/installation.md) — installation paths
- [docs/getting-started/configuration.md](docs/getting-started/configuration.md) — configuration reference
- [docs/getting-started/voice-assistant.md](docs/getting-started/voice-assistant.md) — voice/HUD setup
- [docs/deployment/docker.md](docs/deployment/docker.md) — container deployment
- [docs/getting-started/quickstart.md](docs/getting-started/quickstart.md) — CLI/SDK workflows
- [Assistant/ARCHITECTURE.md](Assistant/ARCHITECTURE.md) — AURA architecture
- [Assistant/TECH_STACK.md](Assistant/TECH_STACK.md) — AURA companion tech stack
- [SECURITY-ASSESSMENT.md](SECURITY-ASSESSMENT.md) — security posture and residual risks
