"""Structural protocols for substituting fakes in place of DhiyamiSystem."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, List, Optional, Protocol

if TYPE_CHECKING:
    from dhiyami.core.config import DhiyamiConfig
    from dhiyami.core.events import EventBus
    from dhiyami.engine._stubs import InferenceEngine
    from dhiyami.security.capabilities import CapabilityPolicy
    from dhiyami.sessions.session import SessionStore
    from dhiyami.tools._stubs import BaseTool
    from dhiyami.tools.storage._stubs import MemoryBackend
    from dhiyami.traces.collector import TraceCollector
    from dhiyami.traces.store import TraceStore


class OrchestratorDeps(Protocol):
    """Minimum surface of DhiyamiSystem that QueryOrchestrator depends on.

    Tests can satisfy this with a lightweight class — no need to construct
    the full DhiyamiSystem dataclass or materialize every subsystem.
    """

    config: DhiyamiConfig
    bus: EventBus
    engine: InferenceEngine
    engine_key: str
    model: str
    agent_name: str
    tools: List[BaseTool]
    memory_backend: Optional[MemoryBackend]
    capability_policy: Optional[CapabilityPolicy]
    rate_limiter: Optional[Any]
    session_store: Optional[SessionStore]
    trace_store: Optional[TraceStore]
    trace_collector: Optional[TraceCollector]  # written by _run_agent

    # Optional attribute (getattr with default) — declared for type clarity.
    _skill_few_shot_examples: Any
