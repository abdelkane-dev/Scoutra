import { NextResponse } from 'next/server';
import { z } from 'zod';
import { finishConnectorOAuth } from '@scoutra/platform';
import { getEnv } from '@/server/env';
import { apiRoute } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

const query = z.object({ code: z.string().min(1).max(4096), state: z.string().min(20).max(200) });

/**
 * Retour OAuth des connecteurs (adresse fixe). Session ET état à usage unique lié à
 * l'utilisateur ; aucun contenu reçu n'est reflété dans la redirection.
 */
export const GET = apiRoute({ action: 'integration:manage' }, async ({ req, ctx }) => {
  const back = (status: string) =>
    NextResponse.redirect(new URL(`/integrations?connector=${status}`, getEnv().BETTER_AUTH_URL));
  const input = query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!input.success) return back('refused');
  try {
    await finishConnectorOAuth(await hubDeps(), tenantOf(ctx), input.data);
  } catch {
    return back('error');
  }
  return back('connected');
});
