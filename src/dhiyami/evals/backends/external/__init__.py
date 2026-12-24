"""External-framework subprocess backends (Hermes Agent, OpenClaw)."""

from dhiyami.evals.backends.external.hermes_agent import HermesBackend
from dhiyami.evals.backends.external.openclaw import OpenClawBackend

__all__ = ["HermesBackend", "OpenClawBackend"]
