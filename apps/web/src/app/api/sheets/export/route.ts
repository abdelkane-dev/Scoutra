import { z } from 'zod';
import { exportToSheet } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { apiRoute, json } from '@/server/http';
import { mailDeps } from '@/server/mail';

export const dynamic = 'force-dynamic';

/** Export vers une nouvelle feuille Google (mêmes droits et journal que l'export de fichier). */
export const POST = apiRoute(
  {
    action: 'prospect:export',
    body: z
      .object({
        mailboxId: z.uuid(),
        name: z.string().trim().min(1).max(100),
        campaignId: z.uuid().optional(),
      })
      .strict(),
    rateLimit: { max: 5, windowMs: 60_000 },
  },
  async ({ body, ctx }) => json(await exportToSheet(await mailDeps(), actorOf(ctx), body)),
);
