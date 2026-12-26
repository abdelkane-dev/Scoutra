import { expect, test as setup } from '@playwright/test';

/** Parcours 1 : inscription → création de l'organisation → profil → accueil. Session réutilisée ensuite. */
setup('inscription, organisation et profil', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'scoutra_locale', value: 'fr', url: baseURL! }]);
  const email = process.env.E2E_EMAIL ?? `e2e-${Date.now()}@scoutra.example`;
  const password = process.env.E2E_PASSWORD ?? 'E2e-password-2026!';

  if (process.env.E2E_EMAIL) {
    await page.goto('/login');
    await page.getByLabel('Adresse email').fill(email);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: 'Se connecter' }).click();
  } else {
    await page.goto('/signup');
    await page.getByLabel('Nom complet').fill('Test E2E');
    await page.getByLabel('Adresse email').fill(email);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: 'Créer le compte' }).click();
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

    await page.getByLabel('Nom de l’organisation').fill(`E2E ${Date.now()}`);
    await page.locator('select[name=country]').selectOption('FR');
    await page.getByRole('button', { name: 'Créer l’organisation' }).click();
    await expect(page.getByText('Qui êtes-vous ?')).toBeVisible({ timeout: 20_000 });

    await page.getByText('PME', { exact: true }).click();
    await page.getByText('Industrie manufacturière').click();
    await page.getByLabel('Site web de votre organisation').fill('https://www.exemple-e2e.fr');
    await page.getByRole('button', { name: 'Terminer' }).click();
  }
  // Après l'onboarding, le démarrage guidé (/start) ; la connexion simple mène à l'accueil.
  await expect(page).toHaveURL(/\/(home|start)/, { timeout: 30_000 });
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Bonjour');
  await context.storageState({ path: 'e2e/.auth/state.json' });
});
