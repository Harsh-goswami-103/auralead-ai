'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/** Keep private fields disabled until React can handle changes and intercept native submission. */
export function useFormReady() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
