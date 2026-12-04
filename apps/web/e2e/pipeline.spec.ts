import { expect, test } from '@playwright/test';

/** Parcours 2 : le pipeline s'affiche avec ses étapes ; une carte se déplace au clavier. */
test('pipeline : étapes et déplacement au clavier', async ({ page }) => {
  await page.goto('/pipeline');
  await expect(page.getByRole('heading', { name: 'Pipeline', level: 1 })).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Nouveau' })
      .or(page.getByText('Le pipeline est vide'))
      .first(),
  ).toBeVisible({ timeout: 15_000 });
  const card = page.locator('[aria-label*="étape Nouveau"]').first();
  if (await card.count()) {
    await card.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText(/déplacé vers/).first()).toBeVisible();
  }
});
