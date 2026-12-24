"""Entrypoint for the ``dhiyami-sandbox`` container image.

``ContainerRunner`` writes a JSON request to the container's stdin and parses
sentinel-delimited JSON from stdout.  The sandbox image intentionally has no
network access and ships no inference engine inside the container, so this
entrypoint validates the request envelope and fails closed with a structured
error instead of crashing with ``ModuleNotFoundError`` or fabricating output.
"""

from __future__ import annotations

import json
import sys

from dhiyami.sandbox.protocol import OUTPUT_END, OUTPUT_START


def _write_response(payload: dict) -> None:
    sys.stdout.write(
        f"{OUTPUT_START}\n{json.dumps(payload)}\n{OUTPUT_END}\n"
    )
    sys.stdout.flush()


def main() -> int:
    raw = sys.stdin.read()
    try:
        request = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError as exc:
        _write_response(
            {
                "content": f"Invalid sandbox request JSON: {exc.msg}",
                "error": True,
            }
        )
        return 2

    if not isinstance(request, dict):
        _write_response(
            {
                "content": "Invalid sandbox request: expected a JSON object.",
                "error": True,
            }
        )
        return 2

    _write_response(
        {
            "content": (
                "No inference engine is available inside the dhiyami-sandbox "
                "container (network access is disabled). Configure the wrapped "
                "agent to run on the host or provide a container image with an "
                "approved local engine."
            ),
            "error": True,
        }
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
