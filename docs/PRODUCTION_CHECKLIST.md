# Dhiyami Production Readiness Checklist

This document honestly separates **what is actively running right now inside this preview server** from **deployment-ready external infrastructure configs** (`docker-compose.production.yml` and `.env.example`).

## 1. Performance & Scale

| Capability | Status | Details |
| --- | --- | --- |
| **Brotli (+ Gzip) Compression** | **Live In-App** | Express negotiates `br` (quality 4) with `gzip` fallback and skips SSE streams. Controlled by the `brotli_compression` feature flag. |
| **Response Caching (Redis-ready)** | **Live In-App (RAM) / Blueprint (Redis)** | 4s LRU `TtlCache` with `X-Cache: HIT/MISS/BYPASS` and instant invalidation on mutations serves `/api/state` right now. `REDIS_URL` & `redis:7-alpine` are configured in `docker-compose.production.yml` for multi-node deployments. |
| **Debounced Search** | **Live In-App** | `useDebouncedValue` (180 ms) throttles live tool and agent filtering in `AssistantView`. |
| **Code Splitting** | **Live In-App** | All heavy workspace views load lazily via `React.lazy` + `Suspense`. |
| **Lazy Images & WebP Support** | **Live In-App** | `OptimizedImage` enforces `loading="lazy" decoding="async"` with `<picture>` WebP source negotiation. |
| **Pagination Helper** | **Live In-App** | `paginateArray` safely clamps page/pageSize and returns `hasNextPage` / `hasPrevPage`. |
| **Circuit Breaker** | **Live In-App** | `CircuitBreaker` (`closed` / `open` / `half_open`) wraps outbound passive website audits to fail fast when upstream hosts repeatedly fail. |
| **Idempotency Keys** | **Live In-App** | `POST /api/*` requests carrying `Idempotency-Key` are deduplicated with `X-Idempotency-Replayed: true`. |
| **Horizontal Scaling / Statelessness / Load Balancer / CDN / Background Queue** | **Deployment Blueprint** | Replicas (`replicas: 2`), `nginx` upstream proxy, and CDN headers are templated in `docker-compose.production.yml`. Single-container preview runs one stateless Node process with atomic JSON storage. |
| **Database Indexes / Connection Pooling / N+1 Prevention** | **Deployment Blueprint** | PostgreSQL 16 service is defined in `docker-compose.production.yml`. Add B-tree/GIN indexes, PgBouncer pooling, and batched `JOIN`/`IN` queries when migrating off `data/dhiyami-store.json`. |

## 2. UX & Polish

| Capability | Status | Details |
| --- | --- | --- |
| **Dark / Light / System Theme** | **Live In-App** | Persisted theme switcher across all views. |
| **Skeleton Loaders & Zero Layout Shift** | **Live In-App** | Dimension-locked `SkeletonLoader` powers lazy view `Suspense` fallbacks and the `Production & Flags` metrics panel. |
| **Optimistic UI & Toasts** | **Live In-App** | Feature flag switches update optimistically (rolling back on error) and surface status toasts across the workspace. |
| **Responsive Layout, Empty States & Undo** | **Live In-App** | Mobile bottom navigation bar, clear empty-search states, and toast feedback including undo trigger support. |

## 3. Security

| Capability | Status | Details |
| --- | --- | --- |
| **Server-Side API Keys** | **Live In-App** | `GEMINI_API_KEY` and `ELEVENLABS_API_KEY` stay strictly on the Express server; never exposed to the browser bundle. |
| **Rate Limiting & Security Headers** | **Live In-App** | Global (`240/min`), expensive AI (`30/min`), and website audit (`12/min`) rate limiters; `nosniff`, `SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, `x-powered-by` disabled. |
| **Password Hashing** | **Live In-App (`scrypt`) / Note (`Argon2id`)** | `hashPasswordScrypt` & `verifyPasswordScrypt` use Node's built-in memory-hard `crypto.scrypt` (`N=16384`, random salt, `timingSafeEqual`) without native addon risk. For Postgres auth deployments, swap to `argon2` (`argon2id`). |
| **RBAC Permission Matrix** | **Live In-App** | `hasRolePermission` defines `owner`, `admin`, `analyst`, and `viewer` capability checks in `shared/production.ts`. |
| **HMAC Webhook Verification** | **Live In-App** | `POST /api/security/verify-webhook` validates HMAC-SHA256 signatures with replay-window timestamp checks and constant-time equality. |
| **RFC 6238 TOTP 2FA Helper** | **Live In-App** | `computeTotpCode` & `verifyTotpCode` implement 6-digit TOTP with clock-skew window and timing-safe comparison. |
| **SSRF-Safe Input Validation** | **Live In-App** | Zod schemas validate payloads and `server/webAuditor.ts` blocks private/loopback/metadata IPs and non-HTTP schemes on every redirect hop. |
| **SQLi Defense / Row-Level Security / Secure Cookies** | **Ready for DB Migration** | Current preview uses an atomic JSON store (no SQL surface). When enabling PostgreSQL + session cookies, use parameterized queries (Drizzle/Prisma), enable `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`, and set `COOKIE_SECURE=true`, `HttpOnly`, `SameSite=Lax`. |

## 4. Reliability & Observability

| Capability | Status | Details |
| --- | --- | --- |
| **Liveness & Readiness Probes** | **Live In-App** | `GET /api/healthz` and `GET /api/readyz` (also wired to Docker Compose `healthcheck`). |
| **P50 / P95 / P99 Latency & Error Tracking** | **Live In-App** | `GET /api/metrics` and `GET /api/ops/errors`, viewable live inside **Backup & Health → Production & Flags**. |
| **W3C Trace Context & Structured JSON Logs** | **Live In-App** | Every `/api/*` request emits `X-Trace-Id`, `traceparent`, and structured JSON logs (toggleable via `structured_request_logs`). |
| **Feature Flags (1-Click Rollback)** | **Live In-App** | 6 runtime flags via `GET /api/feature-flags` and `PATCH /api/feature-flags/:key` with toggle switches in the UI. |
| **Atomic Writes & Auto Backup** | **Live In-App** | `data/dhiyami-store.json` uses atomic write-rename with a rotating backup copy and JSON export/restore. |
| **Unit & Integration Tests** | **Live In-App** | Run `npm test` (153 assertions covering rules, catalog, router, web posture auditor, and production core). |
| **Staging & Auto-Rollback** | **Deployment Blueprint** | `STAGING_MODE` env flag and Docker Compose `update_config.failure_action: rollback` are configured in `docker-compose.production.yml`. |
| **External OTel Collector** | **Deployment Blueprint** | `otel-collector` service configured on ports `4317`/`4318` via `OTEL_EXPORTER_OTLP_ENDPOINT`. |
