import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database, Transaction } from './client';

const tenantCtxSchema = z.object({
  orgId: z.uuid(),
  userId: z.uuid().optional(),
});

export interface TenantContext {
  orgId: string;
  userId?: string;
}

/**
 * SEUL point d'entrée pour lire/écrire des données métier.
 * Ouvre une transaction et fixe `app.org_id` avec `set_config(..., true)` (équivalent de
 * SET LOCAL, paramétré) : la valeur disparaît à la fin de la transaction, donc rien ne fuit
 * vers la requête suivante qui réutilise la connexion du pool. La RLS Postgres filtre
 * ensuite chaque ligne sur cette organisation.
 */
export async function withTenant<T>(
  db: Database,
  ctx: TenantContext,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const { orgId, userId } = tenantCtxSchema.parse(ctx);
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(
        sql`select set_config('app.org_id', ${orgId}, true), set_config('app.user_id', ${userId ?? ''}, true)`,
      );
      return fn(tx);
    });
  } catch (err) {
    throw scrubQueryError(err);
  }
}

/**
 * Une erreur de requête recopie ses paramètres (noms, textes) dans son message, donc dans les
 * journaux et la sortie des tâches, hors de portée d'un effacement : ils sont retirés.
 */
export function scrubQueryError(err: unknown): unknown {
  const e = err as { params?: unknown; message: string; stack?: string; cause?: object };
  if (!(err instanceof Error) || e.params === undefined) return err;
  const message = 'Failed query (paramètres masqués)';
  e.stack = e.stack?.replace(e.message, message);
  e.message = message;
  e.params = [];
  // Le détail Postgres cite la valeur en conflit.
  if (e.cause) Object.assign(e.cause, { detail: undefined, where: undefined });
  return err;
}
