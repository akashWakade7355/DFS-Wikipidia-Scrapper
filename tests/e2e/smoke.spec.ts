import { expect, test } from '@playwright/test';

test('serves the WikiPath frontend shell', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle('WikiPath');
  await expect(
    page.getByRole('heading', { name: 'Find a path through Wikipedia' }),
  ).toBeVisible();
});
