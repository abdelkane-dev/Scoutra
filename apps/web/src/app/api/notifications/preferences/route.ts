import { z } from 'zod';
import { getPreferences, setPreferences } from '@scoutra/crm';
import { withTenant } from '@scoutra/db';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

const emailAvailable = () => !!getEnv().RESEND_API_KEY || getEnv().NODE_ENV !== 'production';

/** Mes préférences d'emails dans l'organisation active (tout désactivé par défaut). */
export const GET = apiRoute({ action: 'org:read' }, async ({ ctx }) => {
  const db = await appDb();
  const prefs = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
    getPreferences(tx, ctx.user.id),
  );
  return json({
    email: prefs,
    emailAvailable: emailAvailable(),
    emailVerified: ctx.user.emailVerified,
  });
});

export const PUT = apiRoute(
  {
    action: 'org:read',
    body: z
      .object({ taskDue: z.boolean(), reply: z.boolean(), campaignDone: z.boolean() })
      .strict(),
    rateLimit: { max: 30, windowMs: 60_000 },
  },
  async ({ body, ctx }) => {
    const db = await appDb();
    const prefs = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      setPreferences(tx, ctx.orgId, ctx.user.id, body),
    );
    return json({
      email: prefs,
      emailAvailable: emailAvailable(),
      emailVerified: ctx.user.emailVerified,
    });
  },
);
