import { NextResponse } from 'next/server';
import { z } from 'zod';
import { finishConnect } from '@scoutra/platform';
import { getEnv } from '@/server/env';
import { apiRoute } from '@/server/http';
import { mailDeps } from '@/server/mail';

export const dynamic = 'force-dynamic';

const query = z.object({ code: z.string().min(1).max(4096), state: z.string().min(20).max(200) });

/**
 * Retour du fournisseur. Protégé par la session ET par l'état à usage unique lié à l'utilisateur
 * (anti-CSRF + PKCE). Redirige vers les intégrations, sans jamais refléter le contenu reçu.
 */
export const GET = apiRoute(
  { action: 'message:write', params: z.object({ provider: z.enum(['google', 'microsoft']) }) },
  async ({ req, params, ctx }) => {
    const back = (status: string) =>
      NextResponse.redirect(new URL(`/integrations?mailbox=${status}`, getEnv().BETTER_AUTH_URL));
    const input = query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!input.success) return back('refused');
    try {
      await finishConnect(
        await mailDeps(),
        { orgId: ctx.orgId, userId: ctx.user.id },
        params.provider,
        input.data,
      );
    } catch {
      return back('error');
    }
    return back('connected');
  },
);
