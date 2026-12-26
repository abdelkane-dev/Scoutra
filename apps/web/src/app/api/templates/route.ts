import { templateViews } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const GET = apiRoute({ action: 'campaign:read' }, async ({ ctx }) =>
  json({ items: templateViews([ctx.org.countryCode]) }),
);
