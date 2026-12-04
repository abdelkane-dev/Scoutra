import { expect, test } from '@playwright/test';

/** Parcours 1 (suite) : une recherche réelle crée une campagne suivie en direct. */
test('lancer une recherche en langage naturel', async ({ page }) => {
  await page.goto('/search');
  await page
    .getByLabel('Décrivez qui vous cherchez')
    .fill('Restaurants indépendants à Lyon sans site web, ouverts depuis moins de deux ans');
  await page
    .getByRole('button', { name: /Lancer la recherche/ })
    .first()
    .click();
  // La campagne réelle apparaît : interprétation en cours, fiche cible à confirmer ou recherche lancée.
  await expect(page.getByText(/Données réelles/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Restaurants indépendants à Lyon/).last()).toBeVisible();
});
