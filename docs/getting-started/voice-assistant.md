---
title: PC Voice Assistant & Agent Setup
description: Official non-interactive setup path for the Dhiyami PC voice assistant and HUD
search:
  boost: 3
---

# PC Voice Assistant & Agent-Driven Setup

Setting up a phone instead? See the [Android setup guide](android.md).

This guide provides the official, self-contained setup path for running Dhiyami's PC voice assistant (desktop orb, wake word, speech-to-text, text-to-speech, and HUD). Every step uses non-interactive commands so both developers and automated setup agents can execute them directly from this repository without relying on third-party setup guides.

---

## Prerequisites

| Component | Requirement | Notes |
|---|---|---|
| OS | Windows 10/11 (full orb + PC tools), macOS, or Linux | Server, CLI, and browser HUD run on all three OSes |
| Python | 3.11 – 3.13 | Python 3.14 is unsupported (`requires-python = ">=3.11,<3.14"`) |
| `uv` | Latest | Python package and virtual-environment manager |
| Node.js | 22.22+ | Required for the HUD frontend (and optional OmniRoute) |
| Ollama | Latest (optional if using cloud) | Local fallback model and local screen-reading vision model |
| Rust toolchain | Stable (optional) | Required only when adding `--group desktop-native` |

---

## 1. Clone the repository

```bash
git clone https://github.com/BHARGAV15008/Dhiyami-A-Personal-Assisstant.git
cd Dhiyami
```

---

## 2. Install Python and frontend dependencies

Install the voice assistant, desktop server, and browser extras using the committed lockfile:

```bash
uv sync --locked --extra desktop --extra voice --extra dhiyami-desktop --extra browser
```

If Rust (and MSVC Build Tools on Windows) is installed and you want the native Rust extension (`dhiyami_rust`):

```bash
uv sync --locked --extra desktop --extra voice --extra dhiyami-desktop --extra browser --group desktop-native
```

Install the HUD frontend dependencies:

```bash
cd frontend
npx -y npm@11.19.0 ci
cd ..
```

---

## 3. Configure local inference (Ollama)

Start Ollama and pull the default local fallback model:

```bash
ollama pull qwen3.5:2b
```

Initialize Dhiyami configuration non-interactively (no prompts, no telemetry opt-in):

```bash
uv run dhiyami init --engine ollama --no-download --no-analytics --force
```

---

## 4. Optional: configure OmniRoute free cloud routing

On Windows, `Start Dhiyami.cmd --setup` can connect a free AI key for you: it asks which AI you want and checks the key. To do it by hand, with automatic local Ollama fallback:

1. Install OmniRoute and bind it to loopback only (`127.0.0.1:20128`):

   ```bash
   npm install -g omniroute
   OMNIROUTE_SERVER_HOST=127.0.0.1 omniroute --no-open
   ```

2. Open `http://127.0.0.1:20128`, add your NVIDIA (`nvapi-...`) and/or OpenRouter (`sk-or-...`) keys, and create a combo named `dhiyami-free`.
3. Create `~/.dhiyami/cloud-keys.env` (Windows: `%USERPROFILE%\.dhiyami\cloud-keys.env`) outside the repository:

   ```ini
   NVIDIA_API_KEY=nvapi-xxxxxxxx
   OPENROUTER_API_KEY=sk-or-xxxxxxxx
   OMNIROUTE_LOCAL_FALLBACK=qwen3.5:2b
   ```

4. Set `default_model = "dhiyami-free"` under `[intelligence]` in `~/.dhiyami/config.toml`.

---

## 5. Verify installation

Run the diagnostic check:

```bash
uv run dhiyami doctor
```

Start the API server on loopback and check its health endpoint:

```bash
uv run dhiyami serve --host 127.0.0.1 --port 8000
```

In another shell:

```bash
curl -fsS http://127.0.0.1:8000/health
```

---

## 6. Launch the voice assistant

- **Windows desktop orb + tray + HUD**:

  ```powershell
  .venv\Scripts\pythonw.exe -m dhiyami_desktop --open
  ```

  Or double-click `Start dhiyami.cmd` in the repository root.

- **Any OS (API server + browser HUD)**:

  ```bash
  uv run dhiyami gui
  ```

  Then open `http://localhost:5173/dhiyami`.

---

## Fix a problem

See [Troubleshooting](https://github.com/BHARGAV15008/Dhiyami-A-Personal-Assisstant#troubleshooting) in the README, or run `uv run dhiyami doctor`.

---

## Security defaults

- **Loopback-only binding**: Dhiyami binds `127.0.0.1` by default and refuses non-loopback binds without `DHIYAMI_API_KEY`.
- **Confirmation gates**: Destructive PC actions, outbound email sends, and risky browser clicks require explicit user confirmation before execution.
- **Secret redaction**: API keys, tokens, and credentials are redacted before tool output reaches a cloud model or action log.
- **Non-interactive Windows installer**: Automated environments on Windows can also invoke `deploy/windows/install.ps1 -SkipService` (or set `$env:DHIYAMI_SKIP_SERVICE = '1'`).
