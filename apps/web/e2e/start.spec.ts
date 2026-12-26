import { expect, test } from '@playwright/test';

/** Démarrage en 2 minutes (lot 2) : trois écrans, coach, aperçu de l'index, puis niveau Guidé. */
test('démarrage guidé : profil, offre, pays, puis cibles et aperçu', async ({ page }) => {
  await page.goto('/start');
  await expect(page.getByRole('heading', { level: 1, name: 'Démarrer' })).toBeVisible();

  // Écran 1 : le profil (obligatoire).
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByText('Remplissez ce champ pour continuer.')).toBeVisible();
  await page.getByText('Je débute en prospection').click();
  await page.getByLabel('Votre métier en quelques mots').fill('Je crée des sites web');
  await page.getByRole('button', { name: 'Continuer' }).click();

  // Écran 2 : l'offre ; un site invalide est refusé.
  await expect(page.getByText('Que vendez-vous, et à qui ?')).toBeVisible();
  await page.getByLabel('Ce que vous vendez').fill('Sites vitrines et réservation en ligne');
  await page.getByLabel('À qui').fill('restaurants sans site web');
  await page.getByLabel('Votre site (facultatif)').fill('javascript:alert(1)');
  await expect(page.getByText(/Adresse invalide/)).toBeVisible();
  await page.getByLabel('Votre site (facultatif)').fill('');
  await page.getByRole('button', { name: 'Continuer' }).click();

  // Écran 3 : le pays.
  await expect(page.getByText('Où cherchez-vous ?')).toBeVisible();
  await page.getByRole('button', { name: 'Voir mes cibles' }).click();
  await expect(page.getByText('Remplissez ce champ pour continuer.')).toBeVisible();
  await page.getByText('Ajouter un pays').click();
  await page.getByPlaceholder('Chercher un pays').fill('Sénégal');
  await page
    .getByRole('option', { name: /Sénégal/ })
    .first()
    .click();
  await page.getByLabel('Ville (facultatif)').fill('Dakar');
  await page.getByRole('button', { name: 'Voir mes cibles' }).click();

  // Coach : soit trois cibles, soit l'état honnête « pas encore active » (jamais de faux résultats).
  await expect(
    page.getByRole('heading', { name: 'Trois cibles proposées par le coach' }),
  ).toBeVisible();
  const choose = page.getByRole('button', { name: 'Choisir cette cible' }).first();
  const notYet = page.getByText('Cette fonction n’est pas encore active sur votre espace').first();
  await expect(choose.or(notYet)).toBeVisible({ timeout: 30_000 });
  if (await choose.isVisible()) await choose.click();
  await expect(page.getByRole('heading', { name: 'Aperçu depuis l’index' })).toBeVisible({
    timeout: 30_000,
  });

  // « Lancer ma mission » crée une vraie mission (plafond, rythme quotidien) et ouvre sa page.
  await page.getByRole('button', { name: 'Lancer ma mission' }).click();
  await expect(page).toHaveURL(/\/missions\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await expect(page.getByText('Active', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/sur 200 crédits ce mois/)).toBeVisible();

  // Le profil « débutant » applique le niveau Guidé : l'accueil n'affiche que la file du jour.
  await page.goto('/home');
  await expect(page.getByRole('heading', { name: 'Aujourd’hui', level: 2 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guidé', pressed: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vue d’ensemble' })).toHaveCount(0);
});
