import { z } from 'zod';
import { AppError } from '@scoutra/core';
import { operatorOrganization, operatorRecord } from '@scoutra/db';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Détail d'une organisation (membres, crédits, grand livre, usage, journal). Journalisé. */
export const GET = apiRoute(
  { operator: true, params: z.object({ id: z.uuid() }) },
  async ({ params, ctx }) => {
    const db = await appDb();
    const org = await operatorOrganization(db, ctx.user.id, params.id);
    if (!org) throw new AppError('not_found');
    await operatorRecord(db, ctx.user.id, 'organization.viewed', params.id);
    return json(org);
  },
);
