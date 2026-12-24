"""Skill source resolvers — Hermes, OpenClaw, generic GitHub."""

from dhiyami.skills.sources.base import ResolvedSkill, SourceResolver
from dhiyami.skills.sources.github import GitHubResolver
from dhiyami.skills.sources.hermes import HERMES_REPO_URL, HermesResolver
from dhiyami.skills.sources.openclaw import OPENCLAW_REPO_URL, OpenClawResolver

__all__ = [
    "GitHubResolver",
    "HERMES_REPO_URL",
    "HermesResolver",
    "OPENCLAW_REPO_URL",
    "OpenClawResolver",
    "ResolvedSkill",
    "SourceResolver",
]
