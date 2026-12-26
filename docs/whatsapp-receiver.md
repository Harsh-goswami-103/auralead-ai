# Standalone WhatsApp test receiver

Use this service for inbound testing on a dedicated, empty database. It runs the existing webhook route and background worker. It exposes only GET /api/health and GET and POST /api/webhooks/whatsapp. Do not share its data directory with another deployment. Outbound delivery must remain paused.

## Verify locally

With Node 22 and dependencies installed via `npm ci`, run `node --import tsx scripts/test-whatsapp-receiver.mjs` from the repository root. It generates throwaway secrets, migrates a temporary SQLite database, starts the service on loopback, and checks the challenge, signature, duplicate handling and message processing.

## Deploy

1. Run `node scripts/package-whatsapp.mjs`. Build the Docker image using the temporary directory printed on the last line as the build context. The bundle includes the worker, migrations and configuration code. Supply secrets through your deployment platform.
2. Mount a persistent directory and set `AURALEAD_DATA_DIR` to that directory. Use a single replica. Set `APP_MODE=live`, `NEXT_PUBLIC_APP_MODE=live`, `OUTBOUND_PAUSED=1` and `APP_ORIGIN` to the public HTTPS origin. Set the session, share, suppression and credentials keys described in `.env.example`. Preserve these keys across restarts.
3. Set `WA_TEST_ACCOUNT_ID` and `WA_TEST_PHONE_ID` to the test WABA and phone number IDs. These create a paused test workspace on first start. Changing the IDs on an existing workspace causes startup to fail.
4. Set a random `META_VERIFY_TOKEN` and the app's `META_APP_SECRET` privately. The secret is required for POST delivery. Without it the receiver returns 503 so events can be retried. The service listens on `PORT` (default 8080).
5. Register the HTTPS callback ending in `/api/webhooks/whatsapp` with the same verify token in Meta, subscribe to messages, and subscribe the test account to the app. Confirm a signed test event reaches the worker. The health endpoint checks database connectivity only.

The [1024 × 1024 app icon](meta-submission/auralead.png) is an export of the project icon. Meta app review and account subscriptions are separate from deploying this service.
