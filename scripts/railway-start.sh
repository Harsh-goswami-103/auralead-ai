#!/usr/bin/env bash
set -eu
# Guest data is prepared exclusively by the separate demo service.
npm run db:deploy
node dist/worker.js &
worker=$!
# Record a read-only health snapshot after the worker has written its first heartbeat.
(sleep 12; npm run ops:check) &
node node_modules/next/dist/bin/next start &
web=$!
trap 'kill "$worker" "$web" 2>/dev/null || true' EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
wait -n "$worker" "$web"
exit 1
