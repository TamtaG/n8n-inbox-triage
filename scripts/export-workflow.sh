#!/usr/bin/env bash
# Export the inbox-triage workflow from the running n8n container into
# workflows/inbox-triage.json, with credentials and personal IDs stripped.
# Usage: scripts/export-workflow.sh [workflow-name]
set -euo pipefail
dir="$(cd "$(dirname "$0")/.." && pwd)"
name="${1:-inbox-triage}"
cd "$dir"

id="$(docker compose exec -T n8n n8n list:workflow 2>/dev/null | awk -F'|' -v n="$name" '$2==n {print $1; exit}')"
[[ -n "$id" ]] || { echo "workflow '$name' not found in n8n" >&2; exit 1; }

tmp="$(mktemp)"; trap 'rm -f "$tmp"' EXIT
docker compose exec -T n8n sh -c "n8n export:workflow --id=$id --output=/tmp/wf.json >/dev/null 2>&1 && cat /tmp/wf.json && rm /tmp/wf.json" > "$tmp"

node scripts/sanitize-workflow.js "$tmp" > workflows/inbox-triage.json

# Safety net: fail if anything credential-shaped slipped through.
if grep -nE '"credentials"|sk-ant-|[0-9]{8,10}:[A-Za-z0-9_-]{30,}|"chatId": *"[0-9-]+"' workflows/inbox-triage.json; then
  echo "possible secret left in export; aborting" >&2
  rm workflows/inbox-triage.json
  exit 1
fi
echo "exported '$name' ($id) -> workflows/inbox-triage.json"
