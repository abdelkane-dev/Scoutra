import { z } from 'zod';
import { AppError } from '@scoutra/core';
import { dsrProcessSchema, processRequest } from '@scoutra/crm';
import { withTenant } from '@scoutra/db';
import { cryptoKeys } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json, readBounded } from '@/server/http';

export const dynamic = 'force-dynamic';

/**
 * Traitement (admin, 2FA) : effacement en cascade (coordonnées ; prospect PERSONNE supprimé
 * entièrement), opposition, accès (inventaire sans valeurs) ; ajout à la liste d'opposition.
 * Corps facultatif `{ name?, url?, prospectId? }` pour identifier une personne sans coordonnée.
 */
export const POST = apiRoute(
  { action: 'compliance:manage', params: z.object({ id: z.uuid() }) },
  async ({ req, params, ctx }) => {
    const raw = await readBounded(req, 8_000);
    let extra = {};
    if (raw.trim()) {
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        throw new AppError('invalid_input', 'JSON invalide');
      }
      const parsed = dsrProcessSchema.safeParse(value);
      if (!parsed.success) throw new AppError('invalid_input', 'validation');
      extra = parsed.data;
    }
    const db = await appDb();
    const r = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      processRequest(
        tx,
        { orgId: ctx.orgId, userId: ctx.user.id, hashKey: cryptoKeys().hashKey },
        params.id,
        extra,
      ),
    );
    return json({ id: r.id, status: r.status, completedAt: r.completedAt, result: r.result });
  },
);
