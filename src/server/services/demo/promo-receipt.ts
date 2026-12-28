import { systemClock, type Clock } from '@/lib/clock';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Preserve the existing provider receipts and one-send limit across deployments.
export function promoRecord(directory: string, channel: 'email' | 'whatsapp') {
  return join(directory, 'essence-test-' + channel + '.json');
}

export async function deliveryStatus(directory: string, channel: 'email' | 'whatsapp') {
  try {
    const record = JSON.parse(await readFile(promoRecord(directory, channel), 'utf8'));
    if (record.accepted) {
      const receipt = await promoReceipt(directory, channel, record.id);
      if (receipt === 'delivered') return 'Delivered · confirmed by provider';
      if (receipt === 'failed') return 'Delivery failed · reported by provider';
      return 'Accepted by provider · receipt unconfirmed';
    }
    return record.status === 'failed' ? 'Send failed' : 'Attempt recorded · receipt unconfirmed';
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'No test sent' : 'Status unavailable';
  }
}

export async function recordPromoReceipt(directory: string, channel: 'email' | 'whatsapp', id: string, state: 'delivered' | 'failed', clock: Clock = systemClock) {
  const base = join(directory, 'essence-test-' + channel);
  let record;
  try { record = JSON.parse(await readFile(base + '.json', 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
  // Ask the provider to retry an early callback after the send response has been persisted.
  if (record.reservedAt && clock.now().getTime() - Date.parse(record.reservedAt) < 60_000) throw new Error('Send response pending');
  if (record.accepted && record.id === id) await writeFile(base + '.' + state, id, { mode: 0o600 });
}

export async function promoReceipt(directory: string, channel: string, id: string) {
  for (const state of ['delivered', 'failed']) {
    try { if (await readFile(join(directory, 'essence-test-' + channel + '.' + state), 'utf8') === id) return state; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  return null;
}
