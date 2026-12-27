# Security Policy

## Scope & Defensive Design

**Dhiyami** is built with strict defensive security controls:

- **Server-Side Secret Isolation:** API keys (`GEMINI_API_KEY`, `ELEVENLABS_API_KEY`) are stored server-side (`data/dhiyami-secrets.json` with `0600` permissions, gitignored) or in `.env` (gitignored) and are never exposed to the browser bundle.
- **SSRF Protection:** All outbound fetches (`safeFetchExternalResource`, `website_security_audit`, `http` custom tools) validate DNS resolution and block private, loopback, link-local, and cloud metadata (`169.254.169.254`) IP ranges.
- **Authorized Defensive Security Tooling:** All built-in cybersecurity agents and tools perform passive, non-intrusive analysis, static code/header/policy auditing, and scan reporting—never offensive exploitation.
- **Local PC Bridge Safety:** `scripts/dhiyami_pc_bridge.py` binds strictly to `127.0.0.1:47821` and requires an `X-Dhiyami-Token` pairing header.
- **Human-in-the-Loop Approvals:** Sensitive actions and Pilot Mode steps involving posting, sending, deleting, or purchasing pause for explicit user confirmation.

## Reporting a Vulnerability

If you discover a security issue:

1. **Do not** open a public GitHub issue with sensitive details, exploit payloads, or real credentials.
2. Report privately to the repository maintainers with reproduction steps, affected files, and impact.
3. Rotate any exposed API keys immediately before committing or pushing code.
