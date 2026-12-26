import type { NextRequest } from 'next/server';
import { handleMcpRequest } from '@scoutra/platform';
import { platformDeps } from '@/server/platform';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Serveur MCP (HTTP « Streamable »), authentifié par clé d'API Scoutra (Bearer). */
async function handle(req: NextRequest) {
  return handleMcpRequest(await platformDeps(), req);
}

export { handle as GET, handle as POST, handle as DELETE };
