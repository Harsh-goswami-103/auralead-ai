#!/usr/bin/env bash
set -eu
# Never migrate or seed an existing database, even if this runs in the wrong service.
test "${APP_MODE:-}" = demo && test "${NEXT_PUBLIC_APP_MODE:-}" = demo || exit 1
: "${AURALEAD_GUEST_HOME:?}" "${APP_ORIGIN:?}"
umask 077
export AURALEAD_DATA_DIR="$(mktemp -d)"
export DATABASE_URL="file:$AURALEAD_DATA_DIR/empty.db"
export STORAGE_DIR='' BACKUP_DIR='' AURALEAD_TEST_CONTROL=0 AURALEAD_GUEST_SERVER=1
random_key() { node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))"; }
export SESSION_SECRET="$(random_key)" SHARE_NONCE_KEY="$(random_key)" SUPPRESSION_PEPPER="$(random_key)"
export CREDENTIALS_ACTIVE_KID=demo CREDENTIALS_KEYRING="{\"demo\":\"$(random_key)\"}"
npm run db:deploy
# Precompile alongside the worker. A runtime TS loader also transforms Next's
# generated server chunks, which can exhaust the small service during boot.
export NODE_ENV=production
exec node --max-old-space-size=512 dist/guest-server.js
