#!/usr/bin/env bash
set -euo pipefail

# Health-checked deploy with automatic rollback if readiness check fails.
COMPOSE_FILE="${COMPOSE_FILE:-deploy/prod/docker-compose.prod.yml}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1/v1/health/ready}"
PREV_TAG_FILE="${PREV_TAG_FILE:-/tmp/dhiyami-last-good-commit}"

rollback_deploy() {
  echo "[rollback] Deployment failed readiness check; restoring previous good revision..."
  if [[ -f "$PREV_TAG_FILE" ]]; then
    PREV_SHA="$(cat "$PREV_TAG_FILE")"
    git checkout "$PREV_SHA" -- . || true
  fi
  docker compose -f "$COMPOSE_FILE" up -d --build || true
  exit 1
}

git rev-parse HEAD > "$PREV_TAG_FILE" 2>/dev/null || true
docker compose -f "$COMPOSE_FILE" up -d --build

for i in $(seq 1 15); do
  if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
    echo "[deploy] Readiness probe succeeded ($HEALTH_URL)."
    exit 0
  fi
  sleep 2
done

rollback_deploy
