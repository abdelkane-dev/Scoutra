/** Agendas : déclencheurs entrants « rendez-vous pris ». */
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { get, str } from '../http';
import type { Adapter, Ctx } from '../types';

const CALENDLY = 'https://api.calendly.com';
const headers = (ctx: Ctx) => ({ authorization: `Bearer ${ctx.auth.apiKey}` });

export const calendly = {
  credentials: z.object({ apiKey: z.string().trim().min(20).max(1000) }).strict(),
  async test(ctx: Ctx) {
    await ctx.http(`${CALENDLY}/users/me`, { headers: headers(ctx) });
  },
} satisfies Adapter;

/** Abonne Calendly à notre adresse entrante ; la clé de signature est générée ici. */
export async function subscribeCalendly(
  ctx: Ctx,
  url: string,
): Promise<{ signingKey: string; subscription: string }> {
  const me = await ctx.http(`${CALENDLY}/users/me`, { headers: headers(ctx) });
  const signingKey = randomBytes(32).toString('hex');
  const r = await ctx.http(`${CALENDLY}/webhook_subscriptions`, {
    method: 'POST',
    headers: headers(ctx),
    json: {
      url,
      events: ['invitee.created'],
      organization: get(me.json, 'resource', 'current_organization'),
      user: get(me.json, 'resource', 'uri'),
      scope: 'user',
      signing_key: signingKey,
    },
  });
  return { signingKey, subscription: str(get(r.json, 'resource', 'uri')) ?? '' };
}

export async function unsubscribeCalendly(ctx: Ctx, subscription: string): Promise<void> {
  if (subscription.startsWith(`${CALENDLY}/webhook_subscriptions/`))
    await ctx.http(subscription, { method: 'DELETE', headers: headers(ctx), allow: [404] });
}

/** Cal.com : l'utilisateur colle l'adresse et le secret dans ses réglages. */
export const calcom: Adapter = {
  async test() {},
};
