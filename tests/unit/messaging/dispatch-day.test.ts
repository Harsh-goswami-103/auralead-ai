import { expect, it } from 'vitest';
import { startOfLocalDay, nextLocalDay } from '@/server/services/messaging/eligibility';

it.each([
  ['Asia/Kolkata', '2026-12-12T18:30:00Z', '2026-12-12T18:30:00Z', '2026-12-13T18:30:00Z'],
  ['America/New_York', '2026-03-08T19:00:00Z', '2026-03-08T05:00:00Z', '2026-03-09T04:00:00Z'],
  ['America/New_York', '2026-11-01T19:00:00Z', '2026-11-01T04:00:00Z', '2026-11-02T05:00:00Z'],
])('reserves against the local day in %s at %s', (zone, time, start, end) => {
  expect(startOfLocalDay(new Date(time), zone)).toEqual(new Date(start));
  expect(nextLocalDay(new Date(time), zone)).toEqual(new Date(end));
});
