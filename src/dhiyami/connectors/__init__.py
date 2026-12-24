"""Data source connectors for Deep Research."""

from dhiyami.connectors._stubs import (
    Attachment,
    BaseConnector,
    Document,
    SyncStatus,
)
from dhiyami.connectors.store import KnowledgeStore

__all__ = ["Attachment", "BaseConnector", "Document", "KnowledgeStore", "SyncStatus"]

# Auto-register built-in connectors
import dhiyami.connectors.obsidian  # noqa: F401

try:
    import dhiyami.connectors.gmail  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.gmail_imap  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.gdrive  # noqa: F401
except ImportError:
    pass  # httpx may not be installed

try:
    import dhiyami.connectors.notion  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.granola  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.gcontacts  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.imessage  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.apple_notes  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.apple_music  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.apple_contacts  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.apple_calendar  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.slack_connector  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.outlook  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.imap  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.gcalendar  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.dropbox  # noqa: F401
except ImportError:
    pass  # httpx may not be installed

try:
    import dhiyami.connectors.whatsapp  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.oura  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.apple_health  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.strava  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.spotify  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.google_tasks  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.weather  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.github_notifications  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.hackernews  # noqa: F401
except ImportError:
    pass

try:
    import dhiyami.connectors.news_rss  # noqa: F401
except ImportError:
    pass
