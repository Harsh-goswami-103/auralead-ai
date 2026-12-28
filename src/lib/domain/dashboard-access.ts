import type { GlobalRole } from './enums';

export const PANEL_KEYS = ['admin', 'user', 'employee'] as const;
export type PanelKey = (typeof PANEL_KEYS)[number];

export const PANELS = {
  admin: { label: 'Super Admin', dashboard: 'Platform Admin Dashboard' },
  user: { label: 'Business Owner / Client', dashboard: 'Client Dashboard' },
  employee: { label: 'Employee / Operator', dashboard: 'Operator Dashboard' },
} as const satisfies Record<PanelKey, { label: string; dashboard: string }>;

/** Only use the account role loaded by the server to choose a dashboard. */
export const PANEL_FOR_ROLE = {
  SUPER_ADMIN: 'admin',
  USER: 'user',
  EMPLOYEE: 'employee',
} as const satisfies Record<GlobalRole, PanelKey>;
