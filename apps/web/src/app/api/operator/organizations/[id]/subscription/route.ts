import { z } from 'zod';
import { PLAN_CODES } from '@scoutra/billing';
import { applyOperatorPlan } from '@scoutra/queue';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

const common = {
  reason: z.string().trim().min(3).max(500),
  /** Clé d'idempotence fournie par l'interface : un double clic n'agit qu'une fois. */
  requestId: z.uuid(),
};
const months = z.int().min(1).max(12);
const reference = z.string().trim().min(3).max(200);

const body = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('assign'),
      plan: z.enum(PLAN_CODES),
      seats: z.int().min(1).max(500).optional(),
      startsAt: z.iso.datetime().optional(),
      months: months.optional(),
      reference: reference.optional(),
      ...common,
    })
    .strict(),
  z.object({ action: z.literal('renew'), months, reference, ...common }).strict(),
  z
    .object({ action: z.literal('cancel'), when: z.enum(['now', 'period_end']), ...common })
    .strict(),
]);

/** Formule attribuée à la main (virement, facture) : attribuer, renouveler, résilier. */
export const POST = apiRoute(
  {
    operator: true,
    params: z.object({ id: z.uuid() }),
    body,
    rateLimit: { max: 10, windowMs: 60_000 },
  },
  async ({ params, body, ctx }) => {
    const db = await appDb();
    const who = { operatorId: ctx.user.id, orgId: params.id };
    const out = await applyOperatorPlan(
      db,
      body.action === 'assign'
        ? { ...body, ...who, startsAt: body.startsAt ? new Date(body.startsAt) : undefined }
        : { ...body, ...who },
    );
    return json(out, { status: out.applied ? 201 : 200 });
  },
);
