"""Container sandbox for isolated agent execution."""

from __future__ import annotations

from importlib import import_module
from typing import Any

_MOUNT_EXPORTS = {
    "AllowedRoot",
    "MountAllowlist",
    "validate_mount",
    "validate_mounts",
}
_RUNNER_EXPORTS = {"ContainerRunner", "SandboxedAgent"}

__all__ = [
    "AllowedRoot",
    "ContainerRunner",
    "MountAllowlist",
    "SandboxedAgent",
    "validate_mount",
    "validate_mounts",
]


def __getattr__(name: str) -> Any:
    """Load sandbox exports lazily so the container entrypoint stays light."""
    if name in _MOUNT_EXPORTS:
        module = import_module("dhiyami.sandbox.mount_security")
        return getattr(module, name)
    if name in _RUNNER_EXPORTS:
        module = import_module("dhiyami.sandbox.runner")
        return getattr(module, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
