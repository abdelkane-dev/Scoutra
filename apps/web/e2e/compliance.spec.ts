import { expect, test } from '@playwright/test';

/** Parcours 3 : conformité, ajout d'une opposition et lecture des règles du pays. */
test('conformité : opposition et règles par pays', async ({ page }) => {
  await page.goto('/compliance');
  await expect(page.getByRole('heading', { name: 'Conformité', level: 1 })).toBeVisible();
  const email = `stop-${Date.now()}@exemple-e2e.fr`;
  await page.getByRole('button', { name: 'Ajouter une opposition' }).click();
  await page.getByLabel('Valeur').fill(email);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Opposition ajoutée')).toBeVisible();
  await expect(page.getByRole('cell', { name: /exemple-e2e\.fr/ }).first()).toBeVisible();

  await page.getByRole('tab', { name: 'Règles par pays' }).click();
  await expect(page.getByText('Professionnels')).toBeVisible();
  await expect(page.getByText('Particuliers').first()).toBeVisible();
});
