"""DhiyamiAgent — routes channel messages (Telegram) through the dhiyami brain.

The brain adds Gmail (read + approval-gated send) and live data tools on top
of the OmniRoute cloud combo; see ``dhiyami.server.dhiyami_brain``.
"""

from __future__ import annotations

from typing import Any, Optional

from dhiyami.agents._stubs import AgentContext, AgentResult, BaseAgent
from dhiyami.core.registry import AgentRegistry


@AgentRegistry.register("dhiyami")
class DhiyamiAgent(BaseAgent):
    agent_id = "dhiyami"

    def run(
        self, input: str, context: Optional[AgentContext] = None, **kwargs: Any
    ) -> AgentResult:
        from dhiyami.engine._openai_compat import messages_to_dicts
        from dhiyami.server.dhiyami_brain import reply

        self._emit_turn_start(input)
        messages = messages_to_dicts(self._build_messages(input, context))
        # ponytail: one draft slot for the channel; Telegram is locked to one chat.
        text, _ = reply("telegram", messages)
        from dhiyami.engine.openai_compat_engines import OmniRouteEngine

        text = OmniRouteEngine._persona(text)  # name swapped in by the channel
        self._emit_turn_end(content_length=len(text))
        return AgentResult(content=text, turns=1)


__all__ = ["DhiyamiAgent"]
