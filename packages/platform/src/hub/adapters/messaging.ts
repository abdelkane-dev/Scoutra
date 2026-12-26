/** Messageries d'équipe (avis sans donnée personnelle) et WhatsApp Business Cloud API. */
import { z } from 'zod';
import { get, list, str } from '../http';
import type { Adapter, Ctx } from '../types';

const webhookUrl = (re: RegExp) =>
  z.object({ url: z.string().trim().max(1000).regex(re, 'URL du webhook attendue') }).strict();

const chat = (credentials: NonNullable<Adapter['credentials']>, body: (t: string) => unknown) => {
  const send = async (ctx: Ctx, text: string) => {
    await ctx.http(ctx.auth.url ?? '', { method: 'POST', json: body(text) });
  };
  return {
    credentials,
    // Le seul essai possible d'un webhook entrant est un message.
    test: (ctx: Ctx) => send(ctx, 'Scoutra : connexion vérifiée.'),
    notify: send,
  } satisfies Adapter;
};

export const slack = chat(
  webhookUrl(/^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+$/),
  (text) => ({ text }),
);
export const discord = chat(
  webhookUrl(/^https:\/\/discord\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/),
  (content) => ({ content, allowed_mentions: { parse: [] } }),
);
export const teams = chat(webhookUrl(/^https:\/\/\S+$/), (text) => ({
  type: 'message',
  attachments: [
    {
      contentType: 'application/vnd.microsoft.card.adaptive',
      content: {
        type: 'AdaptiveCard',
        version: '1.4',
        body: [{ type: 'TextBlock', text, wrap: true }],
      },
    },
  ],
}));

const GRAPH = 'https://graph.facebook.com/v21.0';
const metaId = z.string().regex(/^\d{5,25}$/);
const waHeaders = (ctx: Ctx) => ({ authorization: `Bearer ${ctx.auth.apiKey}` });

export interface Template {
  name: string;
  language: string;
}

export const whatsapp = {
  credentials: z
    .object({
      apiKey: z.string().trim().min(20).max(1000),
      appSecret: z.string().trim().min(16).max(200),
      verifyToken: z.string().trim().min(8).max(100),
    })
    .strict(),
  config: z
    .object({
      phoneNumberId: metaId,
      wabaId: metaId,
      dailyLimit: z.int().min(1).max(1000).default(30),
    })
    .strict(),
  async test(ctx: Ctx) {
    await approvedTemplates(ctx);
  },
} satisfies Adapter;

/** Seuls les modèles approuvés par Meta peuvent ouvrir une conversation. */
export async function approvedTemplates(ctx: Ctx): Promise<Template[]> {
  const r = await ctx.http(
    `${GRAPH}/${ctx.config.wabaId}/message_templates?fields=name,status,language&limit=100`,
    { headers: waHeaders(ctx) },
  );
  return list(get(r.json, 'data'))
    .filter((t) => get(t, 'status') === 'APPROVED')
    .map((t) => ({ name: str(get(t, 'name')) ?? '', language: str(get(t, 'language')) ?? '' }));
}

export async function sendTemplate(
  ctx: Ctx,
  o: { to: string; template: Template; parameters: string[] },
): Promise<string | undefined> {
  const r = await ctx.http(`${GRAPH}/${ctx.config.phoneNumberId}/messages`, {
    method: 'POST',
    headers: waHeaders(ctx),
    json: {
      messaging_product: 'whatsapp',
      to: o.to.replace(/\D/g, ''),
      type: 'template',
      template: {
        name: o.template.name,
        language: { code: o.template.language },
        ...(o.parameters.length
          ? {
              components: [
                { type: 'body', parameters: o.parameters.map((text) => ({ type: 'text', text })) },
              ],
            }
          : {}),
      },
    },
  });
  return str(get(r.json, 'messages', 0, 'id'));
}
