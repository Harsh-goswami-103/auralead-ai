import { expect, test } from '@playwright/test';
import { resetAll, signIn } from '../support/panel-actions';

test('the owner sets and clears daily caps without enabling automatic sending', async ({ page, request }) => {
  await resetAll(request);
  try {
    await signIn(page, 'Workspace owner');
    await page.goto('/dashboard/user/inbox');
    const limits = page.locator('details').filter({ hasText: 'Daily sending limits' });
    const toggle = page.getByRole('switch', { name: /Automatic sending/ });
    const before = await toggle.getAttribute('aria-checked');
    for (const [whatsapp, email] of [['25', '0'], ['', '']] as const) {
      if (!(await limits.locator('form').isVisible())) await limits.locator('summary').click();
      await limits.getByLabel('WhatsApp').fill(whatsapp);
      await limits.getByLabel('Email').fill(email);
      await limits.getByRole('button', { name: 'Save limits' }).click();
      await expect(page.getByText('Daily limits saved.')).toBeVisible();
      await page.reload();
      await limits.locator('summary').click();
      await expect(limits.getByLabel('WhatsApp')).toHaveValue(whatsapp);
      await expect(limits.getByLabel('Email')).toHaveValue(email);
      await expect(toggle).toHaveAttribute('aria-checked', before!);
    }
  } finally {
    await resetAll(request);
  }
});
