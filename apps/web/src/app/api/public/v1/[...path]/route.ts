import type { NextRequest } from 'next/server';
import { handlePublicRequest } from '@scoutra/platform';
import { getEnv } from '@/server/env';
import { platformDeps } from '@/server/platform';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * API publique v1. Pas de cookie ni de contrôle d'origine : authentification par clé d'API
 * (`Authorization: Bearer`), contrôles et audit dans `handlePublicRequest`.
 */
async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  return handlePublicRequest(
    await platformDeps(),
    req,
    `/${path.join('/')}`,
    new URL(getEnv().BETTER_AUTH_URL).origin,
  );
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
