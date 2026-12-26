import { expect, test } from '@playwright/test';

/** Coquille v2 : espaces, barre de commande, thème persistant, console opérateur fermée. */
test('coquille : espaces, palette, thème et console opérateur', async ({ page }) => {
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Bonjour');

  // Rail des espaces → panneau des pages de l'espace « Engager ».
  await page
    .getByRole('navigation', { name: 'Espaces' })
    .first()
    .getByRole('button', { name: 'Engager' })
    .click();
  await expect(page).toHaveURL(/\/pipeline/);
  await expect(page.getByRole('heading', { name: 'Pipeline', level: 1 })).toBeVisible();

  // Palette ⌘K.
  await page.keyboard.press('Control+k');
  await expect(page.getByPlaceholder('Rechercher ou aller à…')).toBeVisible();
  await page.keyboard.press('Escape');

  // Thème : la bascule pose data-theme et le cookie, conservés au rechargement.
  const before = await page.evaluate(() => document.documentElement.dataset.theme ?? 'system');
  await page
    .getByRole('button', { name: /Passer au thème/ })
    .first()
    .click();
  const after = await page.evaluate(() => document.documentElement.dataset.theme ?? 'system');
  expect(after).not.toBe(before);
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.dataset.theme ?? 'system')).toBe(after);

  // Console opérateur : introuvable pour un compte client.
  const res = await page.goto('/operator');
  expect(res?.status()).toBe(404);
});
