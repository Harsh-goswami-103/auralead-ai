// Run with node --import tsx scripts/test-whatsapp-receiver.mjs from the repository root.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { parse } from 'dotenv';
import getPort from 'get-port';
import { runSetup } from './setup.ts';
import { baseEnv } from '../tests/e2e/support/start-app.ts';

const dir = mkdtempSync(join(tmpdir(), 'wa-check-'));
const build = mkdtempSync(join(process.cwd(), 'node_modules', 'wa-test-'));
const envPath = join(dir, '.env');
const port = await getPort();
const url = 'http://127.0.0.1:' + port;
runSetup({ examplePath: '.env.example', envPath });
const env = {
  ...baseEnv(), ...parse(readFileSync(envPath)), APP_MODE: 'live', NEXT_PUBLIC_APP_MODE: 'live',
  APP_ORIGIN: url, AURALEAD_DATA_DIR: dir, WA_BIND_ADDRESS: '127.0.0.1', PORT: String(port),
  WA_TEST_ACCOUNT_ID: '123456789', WA_TEST_PHONE_ID: '123456788',
  META_VERIFY_TOKEN: randomBytes(32).toString('hex'), META_APP_SECRET: randomBytes(16).toString('hex'),
  OUTBOUND_PAUSED: '1', LOG_LEVEL: 'warn',
};
let db;
let child;
try {
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env, stdio: 'inherit' });
  const stage = execFileSync(process.execPath, ['scripts/package-whatsapp.mjs'], { env: { ...env, TEMP: dir, TMP: dir, TMPDIR: dir }, encoding: 'utf8' }).trim().split(/\r?\n/).at(-1);
  const entry = join(build, 'whatsapp.mjs');
  copyFileSync(join(stage, 'dist', 'whatsapp.js'), entry);
  child = spawn(process.execPath, [entry], { env, stdio: 'inherit', windowsHide: true });
  for (let i = 0; i < 60; i++) {
    assert.equal(child.exitCode, null, 'Receiver exited before becoming healthy');
    if (await fetch(url + '/api/health').then(r => r.ok).catch(() => false)) break;
    await sleep(500);
  }
  assert.equal((await fetch(url + '/api/health')).status, 200);
  assert.equal((await fetch(url + '/')).status, 404);
  const endpoint = url + '/api/webhooks/whatsapp';
  const challenge = endpoint + '?hub.mode=subscribe&hub.challenge=ok&hub.verify_token=';
  assert.equal((await fetch(challenge + 'wrong')).status, 403);
  assert.equal(await (await fetch(challenge + env.META_VERIFY_TOKEN)).text(), 'ok');
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{
    id: env.WA_TEST_ACCOUNT_ID, changes: [{ field: 'messages', value: {
      metadata: { phone_number_id: env.WA_TEST_PHONE_ID },
      messages: [{ id: 'wamid.in', from: '14155550123', timestamp: String(Math.floor(Date.now() / 1000)),
        type: 'text', text: { body: 'test' } }],
    } }],
  }] });
  const signature = 'sha256=' + createHmac('sha256', env.META_APP_SECRET).update(body).digest('hex');
  const post = payload => fetch(endpoint, { method: 'POST', body: payload,
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature } });
  assert.equal((await post(body + ' ')).status, 401);
  for (const accepted of [1, 0]) {
    const response = await post(body);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).accepted, accepted);
  }
  db = new DatabaseSync(join(dir, 'live', 'app.db'), { readOnly: true });
  const count = db.prepare('SELECT COUNT(*) AS n FROM Message');
  for (let i = 0; i < 30 && !count.get().n; i++) await sleep(500);
  assert.equal(count.get().n, 1);
  console.log('WhatsApp receiver passed verification, signature, replay and worker checks.');
} finally {
  db?.close();
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const stopped = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await stopped;
  }
  rmSync(build, { recursive: true, force: true, maxRetries: 3 });
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
