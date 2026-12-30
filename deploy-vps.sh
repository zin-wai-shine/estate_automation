#!/bin/bash
set -euo pipefail

VPS_HOST="${VPS_HOST:-root@191.215.60.189}"
VPS_DIR="${VPS_DIR:-/opt/Project_EA}"
PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"

WITH_DATA=false
SERVICES=()

for arg in "$@"; do
  if [ "$arg" = "--with-data" ]; then
    WITH_DATA=true
  else
    SERVICES+=("$arg")
  fi
done

echo "[deploy-vps] Syncing codebase to $VPS_HOST:$VPS_DIR ..."
EXCLUDES=(
  --exclude 'node_modules'
  --exclude '.git'
  --exclude '.env'
  --exclude 'backend/.env'
  --exclude 'BoltHaven.app'
  --exclude 'backend/api'
  --exclude 'backend/main'
  --exclude 'backend/estate*.db'
  --exclude 'backend/scripts/*.log'
  --exclude 'backend/tmp'
  --exclude 'backend/browser-profiles'
  --exclude 'backend/data/browser-profiles'
  --exclude 'backend/data/fb_synced_sessions.json'
  --exclude 'backend/data/browser_sync_config.json'
  --exclude 'backend/data/insite_*'
  --exclude 'backend/data/screenshots'
  --exclude 'backend/data/mobile_runs.json'
  --exclude 'backend/storage/uploads'
  --exclude 'backend/storage/generated'
  --exclude 'frontend/dist'
)

if [ "$WITH_DATA" = false ]; then
  EXCLUDES+=(
    --exclude 'backend/data/workflow_config.json'
    --exclude 'backend/data/prompt_templates.json'
    --exclude 'backend/data/crop_formats.json'
    --exclude 'backend/data/contracts_store.json'
    --exclude 'backend/data/bolthaven.db'
  )
fi

rsync -az \
  "${EXCLUDES[@]}" \
  "$PROJECT_DIR/" "$VPS_HOST:$VPS_DIR/"

if [ ${#SERVICES[@]} -eq 0 ]; then
  SERVICES=(api frontend public-web proxy)
fi

echo "[deploy-vps] Rebuilding and restarting on VPS: ${SERVICES[*]} ..."
ssh "$VPS_HOST" "cd $VPS_DIR && chmod +x proxy/entrypoint.vps.sh backend/entrypoint.browser.sh && docker compose -f docker-compose.vps.yml up -d --remove-orphans --build ${SERVICES[*]}"

echo "[deploy-vps] Checking live VPS health..."
sleep 2
curl -fsS --max-time 10 https://mobile.bolthavenproperty.com/health
echo ""
echo "[deploy-vps] Done!"
