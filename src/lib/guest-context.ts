import type { AsyncLocalStorage } from 'node:async_hooks';
import type { AppConfig } from './config';

// A custom DEMO server and Next's separately compiled route bundles share this key.
// Normal development, tests and the production service never install a guest scope.
export const GUEST_CONTEXT = Symbol.for('auralead.guest.context');
export function currentGuest<T extends { config: AppConfig }>(): T | undefined {
  const root = globalThis as { [GUEST_CONTEXT]?: AsyncLocalStorage<T> };
  return root[GUEST_CONTEXT]?.getStore();
}
