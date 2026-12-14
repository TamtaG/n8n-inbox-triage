#!/usr/bin/env bash
# Send a test message to the inbox-triage webhook.
# Usage: scripts/send.sh <urgent|normal|spam> [test|prod]
#   test (default): /webhook-test/... — needs "Listen for test event" clicked in the editor
#   prod:           /webhook/...      — needs the workflow to be active/published
set -euo pipefail

kind="${1:?usage: scripts/send.sh <urgent|normal|spam> [test|prod]}"
mode="${2:-test}"
base="${N8N_URL:-http://localhost:5678}"
dir="$(cd "$(dirname "$0")/.." && pwd)"
payload="$dir/test/payloads/$kind.json"

[[ -f "$payload" ]] || { echo "no payload: $payload" >&2; exit 1; }
case "$mode" in
  test) path="webhook-test" ;;
  prod) path="webhook" ;;
  *) echo "mode must be test or prod" >&2; exit 1 ;;
esac

curl -sS -X POST "$base/$path/inbox-triage" \
  -H "Content-Type: application/json" \
  --data @"$payload" \
  -w "\nHTTP %{http_code}\n"
