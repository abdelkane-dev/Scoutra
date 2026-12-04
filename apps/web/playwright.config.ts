import { defineConfig } from '@playwright/test';

/**
 * Tests de bout en bout des parcours clés (locaux, hors CI pour l'instant).
 * Prérequis : web et worker démarrés (`pnpm dev:web`, `pnpm dev:worker`) avec un Postgres migré,
 * et l'inscription ouverte pour le compte de test (SCOUTRA_ALLOW_SIGNUP=true, ou base vide).
 * Lancement : `pnpm --filter @scoutra/web e2e` (E2E_BASE_URL, défaut http://localhost:3000).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    channel: process.env.E2E_CHANNEL ?? 'chrome',
    locale: 'fr-FR',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'parcours',
      testMatch: /.*\.spec\.ts/,
      dependencies: ['setup'],
      use: { storageState: 'e2e/.auth/state.json' },
    },
  ],
});
