import { z } from 'zod';
import { agentsEnvSchema } from './agents';
import { base64KeyWeakness, secretWeakness } from './secrets';

const secret = (minLength: number) =>
  z.string().superRefine((v, ctx) => {
    const w = secretWeakness(v, { minLength });
    if (w) ctx.addIssue({ code: 'custom', message: w });
  });

const base64Key = z.string().superRefine((v, ctx) => {
  const w = base64KeyWeakness(v);
  if (w) ctx.addIssue({ code: 'custom', message: w });
});

const postgresUrl = z
  .string()
  .url()
  .refine((u) => /^postgres(ql)?:\/\//.test(u), 'URL postgres:// attendue')
  .superRefine((u, ctx) => {
    let password = '';
    try {
      password = decodeURIComponent(new URL(u).password);
    } catch {
      /* déjà signalé par .url() */
    }
    const w = secretWeakness(password, { minLength: 24 });
    if (w) ctx.addIssue({ code: 'custom', message: `mot de passe ${w}` });
  });

const bool = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const dodoId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{4,100}$/)
  .optional();

const baseSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  SCOUTRA_MODE: z.enum(['saas', 'license']).default('saas'),
  /** Rôle scoutra_app (RLS appliquée). */
  DATABASE_URL: postgresUrl,
  SCOUTRA_MASTER_KEY: base64Key,
  SCOUTRA_MASTER_KEY_VERSION: z.coerce.number().int().min(1).max(32767).default(1),
  /** Ancienne clé maître pendant une rotation : « version:base64 ». */
  SCOUTRA_MASTER_KEY_PREVIOUS: z
    .string()
    .regex(/^\d+:[A-Za-z0-9+/=]+$/)
    .optional(),
  SCOUTRA_HASH_KEY: base64Key,
  /** Absent en mode licence : accès métier fermé, écran « licence requise » (docs/licence.md). */
  SCOUTRA_LICENSE_TOKEN: z.string().max(4096).optional(),
  SCOUTRA_LICENSE_PUBLIC_KEYS: z.string().optional(),
});

export const webEnvSchema = baseSchema
  .extend(agentsEnvSchema.shape)
  .extend({
    /** Rôle scoutra_auth (Better Auth, tables d'identité uniquement). */
    DATABASE_AUTH_URL: postgresUrl,
    BETTER_AUTH_SECRET: secret(32),
    BETTER_AUTH_URL: z.string().url(),
    /** Origines supplémentaires autorisées (séparées par des virgules). */
    SCOUTRA_TRUSTED_ORIGINS: z.string().optional(),
    /** Inscription publique ; sinon seul le premier compte (installation) ou une invitation. */
    SCOUTRA_ALLOW_SIGNUP: bool,
    SCOUTRA_REQUIRE_EMAIL_VERIFICATION: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    /** Refus des mots de passe compromis via HIBP (k-anonymat) ; `false` : liste locale seule. */
    SCOUTRA_PWNED_PASSWORDS_CHECK: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    /** 2FA exigée pour les actions sensibles des owners/admins (désactivable en recette uniquement). */
    SCOUTRA_ENFORCE_ADMIN_2FA: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    /** En-tête portant l'IP client, posé par VOTRE reverse proxy (qui doit écraser la valeur client). */
    SCOUTRA_CLIENT_IP_HEADER: z
      .string()
      .regex(/^[a-z0-9-]{2,40}$/)
      .default('x-forwarded-for'),
    /** Proxys de confiance (IP ou CIDR, séparés par des virgules) qui ajoutent cet en-tête. */
    SCOUTRA_TRUSTED_PROXIES: z
      .string()
      .optional()
      .transform((v) =>
        v
          ? v
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean)
          : [],
      )
      .refine(
        (list) => list.every((x) => /^[0-9a-fA-F:.]+(\/\d{1,3})?$/.test(x)),
        'IP ou CIDR attendus',
      ),
    GOOGLE_CLIENT_ID: z.string().min(10).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(10).optional(),
    /** Connexion des boîtes d'envoi (Gmail, Outlook) : applications OAuth distinctes du login. */
    GOOGLE_OAUTH_CLIENT_ID: z.string().min(10).optional(),
    GOOGLE_OAUTH_CLIENT_SECRET: z.string().min(10).optional(),
    MICROSOFT_OAUTH_CLIENT_ID: z.string().min(10).optional(),
    MICROSOFT_OAUTH_CLIENT_SECRET: z.string().min(10).optional(),
    /** Applications OAuth des connecteurs (docs/integrations/connecteurs.md). */
    HUBSPOT_CLIENT_ID: z.string().min(5).optional(),
    HUBSPOT_CLIENT_SECRET: z.string().min(10).optional(),
    PIPEDRIVE_CLIENT_ID: z.string().min(5).optional(),
    PIPEDRIVE_CLIENT_SECRET: z.string().min(10).optional(),
    SALESFORCE_CLIENT_ID: z.string().min(10).optional(),
    SALESFORCE_CLIENT_SECRET: z.string().min(10).optional(),
    ZOHO_CLIENT_ID: z.string().min(10).optional(),
    ZOHO_CLIENT_SECRET: z.string().min(10).optional(),
    MICROSOFT_OAUTH_TENANT: z
      .string()
      .regex(/^[A-Za-z0-9.-]{1,64}$/)
      .optional(),
    /**
     * Dodo Payments (merchant of record). Désactivé tant que la clé d'API ET le secret de
     * webhook sont absents ; mode test par défaut (docs/DEPLOIEMENT.md).
     */
    DODO_PAYMENTS_API_KEY: z.string().min(16).max(500).optional(),
    DODO_PAYMENTS_WEBHOOK_KEY: z
      .string()
      .regex(/^(whsec_)?[A-Za-z0-9+/]{24,}={0,2}$/)
      .optional(),
    DODO_ENVIRONMENT: z.enum(['test', 'live']).default('test'),
    DODO_PRODUCT_RESEARCH: dodoId,
    DODO_PRODUCT_PIPELINE: dodoId,
    DODO_PRODUCT_API_SCALE: dodoId,
    DODO_PRODUCT_API_VOLUME: dodoId,
    DODO_PRODUCT_PACK_500: dodoId,
    DODO_PRODUCT_PACK_2500: dodoId,
    DODO_PRODUCT_PACK_10000: dodoId,
    DODO_ADDON_SEAT_PIPELINE: dodoId,
    DODO_ADDON_SEAT_API_SCALE: dodoId,
    DODO_ADDON_SEAT_API_VOLUME: dodoId,
    /** Envoi d'emails (Resend). Obligatoire en production pour vérifier les adresses. */
    RESEND_API_KEY: z.string().min(10).optional(),
    SCOUTRA_EMAIL_FROM: z.string().min(3).max(320).optional(),
  })
  .superRefine((env, ctx) => {
    if (!!env.RESEND_API_KEY !== !!env.SCOUTRA_EMAIL_FROM) {
      ctx.addIssue({
        code: 'custom',
        path: ['SCOUTRA_EMAIL_FROM'],
        message: 'RESEND_API_KEY et SCOUTRA_EMAIL_FROM vont ensemble',
      });
    }
    if (!!env.DODO_PAYMENTS_API_KEY !== !!env.DODO_PAYMENTS_WEBHOOK_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['DODO_PAYMENTS_WEBHOOK_KEY'],
        message: 'DODO_PAYMENTS_API_KEY et DODO_PAYMENTS_WEBHOOK_KEY vont ensemble',
      });
    }
    if (!!env.GOOGLE_CLIENT_ID !== !!env.GOOGLE_CLIENT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_CLIENT_SECRET'],
        message: 'GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET vont ensemble',
      });
    }
    if (env.NODE_ENV === 'production' && !env.BETTER_AUTH_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_URL'],
        message: 'HTTPS obligatoire en production',
      });
    }
    // Inscription publique : l'adresse doit être vérifiée.
    if (
      env.NODE_ENV === 'production' &&
      env.SCOUTRA_ALLOW_SIGNUP &&
      !env.SCOUTRA_REQUIRE_EMAIL_VERIFICATION
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['SCOUTRA_REQUIRE_EMAIL_VERIFICATION'],
        message: 'obligatoire avec l’inscription publique',
      });
    }
    // Audit B5 : la 2FA des actions sensibles ne se désactive jamais en production.
    if (env.NODE_ENV === 'production' && !env.SCOUTRA_ENFORCE_ADMIN_2FA) {
      ctx.addIssue({
        code: 'custom',
        path: ['SCOUTRA_ENFORCE_ADMIN_2FA'],
        message: 'false interdit en production (recette uniquement)',
      });
    }
  });

export const workerEnvSchema = baseSchema.extend(agentsEnvSchema.shape).extend({
  /** Emails de notification : URL publique (liens) et transport (mêmes valeurs que le web). */
  BETTER_AUTH_URL: z.string().url().optional(),
  RESEND_API_KEY: z.string().min(10).optional(),
  SCOUTRA_EMAIL_FROM: z.string().min(3).max(320).optional(),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1024).max(65535).default(8081),
});

export const migrateEnvSchema = z.object({
  /** Rôle propriétaire : uniquement pour les migrations. */
  DATABASE_MIGRATOR_URL: postgresUrl,
});

export type WebEnv = z.infer<typeof webEnvSchema>;
export type WorkerEnv = z.infer<typeof workerEnvSchema>;
export type MigrateEnv = z.infer<typeof migrateEnvSchema>;

export class EnvError extends Error {
  constructor(issues: string[]) {
    super(
      `Configuration invalide, démarrage refusé :\n${issues.map((i) => `  - ${i}`).join('\n')}\nVoir .env.example et scripts/init-secrets.sh.`,
    );
    this.name = 'EnvError';
  }
}

/** Valide l'environnement. Les messages citent les NOMS de variables, jamais leurs valeurs. */
export function loadEnv<S extends z.ZodType>(
  schema: S,
  source: Record<string, string | undefined> = process.env,
): z.infer<S> {
  // Les chaînes vides valent « absente ».
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, v]) => v !== undefined && v !== ''),
  );
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map((i) => `${i.path.join('.') || '(racine)'} : ${i.message}`),
    );
  }
  return result.data;
}
