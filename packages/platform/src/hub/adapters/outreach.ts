/**
 * Outils de campagne du client : un prospect validé à la main est ajouté à SA campagne. Aucun
 * envoi automatique (le garde-fou pays est appliqué avant, par le moteur).
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { get, str } from '../http';
import type { Adapter, Ctx, PushItem, PushResult } from '../types';
import { apiKey } from './crm';

const campaignId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,64}$/);
const campaign = z.object({ campaignId }).strict();

const need = (item: PushItem) => {
  if (!item.record.email) throw new Error('adresse email requise');
  return item.record.email;
};
const done = (email: string): PushResult => ({ externalId: email, action: 'created' });

export const lemlist: Adapter = {
  credentials: apiKey,
  config: campaign,
  async test(ctx) {
    await ctx.http('https://api.lemlist.com/api/team', { headers: basic(ctx) });
  },
  async push(ctx, item) {
    const email = need(item);
    await ctx.http(
      `https://api.lemlist.com/api/campaigns/${ctx.config.campaignId}/leads/${encodeURIComponent(email)}`,
      // 409 : déjà dans la campagne.
      { method: 'POST', headers: basic(ctx), json: item.fields, allow: [409] },
    );
    return done(email);
  },
};
const basic = (ctx: Ctx, user = '') => ({
  authorization: `Basic ${Buffer.from(`${user}:${ctx.auth.apiKey}`).toString('base64')}`,
});

export const instantly: Adapter = {
  credentials: apiKey,
  config: campaign,
  async test(ctx) {
    await ctx.http('https://api.instantly.ai/api/v2/campaigns?limit=1', {
      headers: { authorization: `Bearer ${ctx.auth.apiKey}` },
    });
  },
  async push(ctx, item) {
    const email = need(item);
    const r = await ctx.http('https://api.instantly.ai/api/v2/leads', {
      method: 'POST',
      headers: { authorization: `Bearer ${ctx.auth.apiKey}` },
      json: {
        ...item.fields,
        email,
        campaign: ctx.config.campaignId,
        skip_if_in_campaign: true,
      },
    });
    return { externalId: str(get(r.json, 'id')) ?? email, action: 'created' };
  },
};

const smartleadUrl = (ctx: Ctx, path: string) =>
  `https://server.smartlead.ai/api/v1${path}?api_key=${encodeURIComponent(ctx.auth.apiKey ?? '')}`;

export const smartlead: Adapter = {
  credentials: apiKey,
  config: campaign,
  async test(ctx) {
    await ctx.http(smartleadUrl(ctx, '/campaigns'));
  },
  async push(ctx, item) {
    const email = need(item);
    await ctx.http(smartleadUrl(ctx, `/campaigns/${ctx.config.campaignId}/leads`), {
      method: 'POST',
      json: {
        lead_list: [{ ...item.fields, email }],
        // La liste d'opposition du client chez Smartlead reste appliquée.
        settings: { ignore_global_block_list: false, ignore_unsubscribe_list: false },
      },
    });
    return done(email);
  },
};

export const brevo: Adapter = {
  credentials: apiKey,
  config: z.object({ listId: z.int().min(1) }).strict(),
  async test(ctx) {
    await ctx.http('https://api.brevo.com/v3/account', {
      headers: { 'api-key': ctx.auth.apiKey ?? '' },
    });
  },
  async push(ctx, item) {
    const email = need(item);
    await ctx.http('https://api.brevo.com/v3/contacts', {
      method: 'POST',
      headers: { 'api-key': ctx.auth.apiKey ?? '' },
      // `emailBlacklisted` jamais touché : une désinscription reste acquise.
      json: {
        email,
        attributes: item.fields,
        listIds: [ctx.config.listId],
        updateEnabled: true,
      },
    });
    return done(email);
  },
};

export const mailchimp: Adapter = {
  credentials: z
    .object({
      apiKey: z
        .string()
        .trim()
        .regex(/^[0-9a-f]{20,40}-[a-z]{2}\d{1,2}$/),
    })
    .strict(),
  config: z.object({ listId: campaignId }).strict(),
  async test(ctx) {
    await ctx.http(`${mailchimpBase(ctx)}/ping`, { headers: basic(ctx, 'scoutra') });
  },
  async push(ctx, item) {
    const email = need(item);
    // Identifiant imposé par l'API Mailchimp (MD5 de l'adresse), sans rôle de sécurité.
    const hash = createHash('md5').update(email.toLowerCase()).digest('hex');
    await ctx.http(`${mailchimpBase(ctx)}/lists/${ctx.config.listId}/members/${hash}`, {
      method: 'PUT',
      headers: basic(ctx, 'scoutra'),
      // `pending` : Mailchimp demande sa confirmation ; un désinscrit n'est jamais réabonné.
      json: { email_address: email, status_if_new: 'pending', merge_fields: item.fields },
    });
    return done(email);
  },
};
const mailchimpBase = (ctx: Ctx) =>
  `https://${ctx.auth.apiKey?.split('-')[1]}.api.mailchimp.com/3.0`;
