#!/usr/bin/env bash
# dhiyami-wrapper.sh — symlinked to ~/.local/bin/dhiyami.
# Activates the managed venv and execs the real dhiyami CLI.

DHIYAMI_HOME="${DHIYAMI_HOME:-$HOME/.dhiyami}"
VENV="$DHIYAMI_HOME/.venv"

if [[ ! -d "$VENV" ]]; then
    echo "dhiyami: venv not found at $VENV" >&2
    echo "Run from your Dhiyami workspace: DHIYAMI_PORT=8100 python3 scripts/ops_dev_server.py" >&2
    exit 1
fi

exec "$VENV/bin/dhiyami" "$@"
