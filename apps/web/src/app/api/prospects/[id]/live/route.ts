import { z } from 'zod';
import { dataScope } from '@scoutra/auth';
import { PLATFORM_KEYS } from '@scoutra/config';
import {
  ConnectorError,
  createHttpClient,
  fetchPlaceDetails,
  googlePlacesConnector,
} from '@scoutra/connectors';
import { AppError } from '@scoutra/core';
import { decryptSecret } from '@scoutra/crypto';
import { and, eq, isNull, recordUsage, schema, withTenant } from '@scoutra/db';
import { cryptoKeys, scopeOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/**
 * Fiche Google Places relue EN DIRECT pour un prospect qui a un `place_id` : la politique Places
 * interdit de conserver le contenu, rien n'est donc enregistré (seul le coût est journalisé).
 */
export const GET = apiRoute(
  {
    action: 'prospect:read',
    params: z.object({ id: z.uuid() }),
    rateLimit: { max: 30, windowMs: 60_000 },
  },
  async ({ params, ctx }) => {
    const owner = scopeOf(ctx, dataScope(ctx.role));
    const db = await appDb();
    const env = getEnv();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    const found = await withTenant(db, t, async (tx) => {
      const p = schema.prospects;
      const [pr] = await tx
        .select({ attributes: p.attributes })
        .from(p)
        .where(owner ? and(eq(p.id, params.id), eq(p.ownerUserId, owner)) : eq(p.id, params.id));
      const [own] = await tx
        .select()
        .from(schema.apiCredentials)
        .where(
          and(
            eq(schema.apiCredentials.provider, 'google_places'),
            isNull(schema.apiCredentials.revokedAt),
          ),
        )
        .limit(1);
      return { pr, own };
    });
    const attrs = (found.pr?.attributes ?? {}) as { placeRef?: unknown; externalId?: unknown };
    const ref = [attrs.placeRef, attrs.externalId].find(
      (v): v is string => typeof v === 'string' && v.startsWith('gplace:'),
    );
    if (!ref) throw new AppError('not_found');
    let key: string | undefined = env[PLATFORM_KEYS.google_places!] as string | undefined;
    if (found.own)
      key = decryptSecret(
        {
          v: 1,
          keyVersion: found.own.keyVersion,
          wrappedDek: found.own.wrappedDek,
          ciphertext: found.own.ciphertext,
        },
        { orgId: ctx.orgId, purpose: 'api_credential:google_places' },
        cryptoKeys().keyring,
      );
    if (!key) throw new AppError('not_found');
    try {
      const place = await fetchPlaceDetails(ref.slice('gplace:'.length), {
        http: createHttpClient({}),
        key: () => key,
        config: {},
        now: () => new Date(),
      });
      await withTenant(db, t, (tx) =>
        recordUsage(tx, {
          orgId: ctx.orgId,
          kind: 'connector',
          provider: 'google_places',
          source: 'google_places:live',
          units: 1,
          costMicroUsd: googlePlacesConnector.manifest.costMicroUsdPerRequest,
        }),
      );
      return json({
        provider: 'google_places',
        attribution: 'Google Maps',
        stored: false,
        place,
      });
    } catch (err) {
      if (err instanceof ConnectorError) throw new AppError('not_found', err.code);
      throw err;
    }
  },
);
