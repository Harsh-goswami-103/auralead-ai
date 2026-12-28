import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { deliveryStatus, recordPromoReceipt, promoReceipt } from '@/server/services/demo/promo-receipt';

let directory: string;
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'promo-receipt-')); });
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });
it('uses only the matching provider message and channel, including repeated callbacks', async () => {
  await writeFile(join(directory, 'essence-test-email.json'), JSON.stringify({ accepted: true, id: 'email-1' }));
  await recordPromoReceipt(directory, 'email', 'other-email', 'delivered');
  expect(await promoReceipt(directory, 'email', 'email-1')).toBeNull();
  await recordPromoReceipt(directory, 'email', 'email-1', 'delivered');
  await recordPromoReceipt(directory, 'email', 'email-1', 'delivered');
  expect(await promoReceipt(directory, 'email', 'email-1')).toBe('delivered');
  expect(await deliveryStatus(directory, 'email')).toMatch(/Delivered/);
  expect(await deliveryStatus(directory, 'whatsapp')).toBe('No test sent');
  expect(await promoReceipt(directory, 'whatsapp', 'email-1')).toBeNull();
});
it('requests a callback retry if provider acceptance has not yet been recorded', async () => {
  await writeFile(join(directory, 'essence-test-whatsapp.json'), JSON.stringify({ reservedAt: new Date().toISOString() }));
  await expect(recordPromoReceipt(directory, 'whatsapp', 'wa-1', 'delivered')).rejects.toThrow('Send response pending');
});
