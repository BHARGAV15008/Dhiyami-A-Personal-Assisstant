# Dhiyami on native Windows

Phase-1 of the native-Windows-support RFC (#298). Mirrors the Linux
(`deploy/systemd/`) and macOS (`deploy/launchd/`) deployments — but for
PowerShell, without WSL2 or Docker.

## Local install

In PowerShell from the Dhiyami root directory:

```powershell
.\deploy\windows\install.ps1
```

What it does:

1. Refuses non-Windows hosts and Windows < 10 1809.
2. Checks Python 3.11 – 3.13 (3.14 has no numpy wheels yet — see #432).
3. Checks `git` on PATH.
4. Installs `uv` (https://astral.sh/uv) if absent.
5. Sets up the Dhiyami repository at `%LOCALAPPDATA%\Dhiyami`
   (override with `$env:DHIYAMI_HOME`).
6. Runs `uv sync --extra desktop --group desktop-native` so the FastAPI server,
   speech backend, and native extension are importable.
7. Optionally prompts to register a scheduled task that auto-starts the
   server at logon.

Flags (when invoked directly rather than via `irm | iex`):

| Flag | Effect |
|------|--------|
| `-Service` | Register the scheduled task without prompting |
| `-SkipService` | Don't prompt; don't register |
| `-Force` | Re-run all steps even if already done |

`irm | iex` can't pass `param()` args into a piped script string, so
the same knobs are honored via env vars when the corresponding flag is
absent:

```powershell
$env:DHIYAMI_SKIP_SERVICE = '1'
.\deploy\windows\install.ps1
```

The available env vars: `DHIYAMI_SKIP_SERVICE`, `DHIYAMI_SERVICE`,
`DHIYAMI_FORCE`. Or pass flags directly (`.\install.ps1 -Force`).

## Manual scheduled-task setup

If you skipped the prompt during install, you can register / inspect /
remove the task with `dhiyami-service.ps1`:

```powershell
$srv = "$env:LOCALAPPDATA\dhiyami\src\deploy\windows\dhiyami-service.ps1"

# install (idempotent — replaces existing)
powershell -ExecutionPolicy Bypass -File $srv install

# status
powershell -ExecutionPolicy Bypass -File $srv status

# remove
powershell -ExecutionPolicy Bypass -File $srv uninstall
```

The task runs as the current user with `LogonType=Interactive` and
`RunLevel=Limited`. It restarts up to 3 times on failure (1-minute
gap), has no execution-time limit, and starts when available (catches
up if missed).

## Loopback vs LAN-exposed

By default the scheduled task binds `127.0.0.1` — reachable only from
this machine, no API key required. This matches launchd parity (see
`deploy/launchd/com.dhiyami.plist`).

To expose on your LAN:

```powershell
# 1. Generate an API key. The server REFUSES to bind 0.0.0.0 without one.
$env:DHIYAMI_API_KEY = (uv run dhiyami auth generate-key)

# 2. Re-register the task with -ListenHost 0.0.0.0.
powershell -ExecutionPolicy Bypass -File $srv install -ListenHost 0.0.0.0
```

`dhiyami-service.ps1 install` refuses `-ListenHost 0.0.0.0` if
`$env:DHIYAMI_API_KEY` is unset — same guard as the systemd unit's
`EnvironmentFile=/etc/dhiyami/env`.

## Parity table

| Concern | systemd | launchd | Windows |
|---------|---------|---------|---------|
| Service definition | `deploy/systemd/dhiyami.service` | `deploy/launchd/com.dhiyami.plist` | `deploy/windows/dhiyami-service.ps1` (cmdlet-driven) |
| Default bind | `0.0.0.0` (with API key) | `127.0.0.1` (no API key) | `127.0.0.1` (no API key) |
| Restart on failure | `Restart=on-failure RestartSec=5` | `KeepAlive=true` | `RestartCount=3 RestartInterval=PT1M` |
| Auto-start | `multi-user.target` | `RunAtLoad=true` | `AtLogOn` trigger |

## Updating

To pull the latest:

```powershell
cd "$env:LOCALAPPDATA\dhiyami\src"
git pull --ff-only
uv sync --extra desktop --group desktop-native
```

Or re-run the installer with `-Force`:

```powershell
.\deploy\windows\install.ps1 -Force
```

## Uninstall

```powershell
powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\dhiyami\src\deploy\windows\dhiyami-service.ps1" uninstall
Remove-Item -Recurse -Force "$env:LOCALAPPDATA\dhiyami"
```

Uninstalling does NOT remove `uv` (it's a separate tool — you may have
other Python projects using it).
