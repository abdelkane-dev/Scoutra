/** Enrichissement avec la clé du client. Seules les coordonnées génériques sont retenues. */
import { isRoleEmail } from '@scoutra/agents';
import { get, list, str } from '../http';
import type { Adapter, Ctx, Enrichment } from '../types';
import { apiKey } from './crm';

const email = (v: unknown) => str(v)?.trim().toLowerCase();

export const hunter: Adapter = {
  credentials: apiKey,
  async test(ctx) {
    await ctx.http('https://api.hunter.io/v2/account', { headers: hunterHeaders(ctx) });
  },
  async enrich(ctx, q) {
    const r = await ctx.http(
      `https://api.hunter.io/v2/domain-search?type=generic&limit=5&domain=${encodeURIComponent(q.domain)}`,
      { headers: hunterHeaders(ctx) },
    );
    const contacts: Enrichment['contacts'] = list(get(r.json, 'data', 'emails'))
      .filter((e) => get(e, 'type') === 'generic')
      .flatMap((e) => {
        const value = email(get(e, 'value'));
        return value ? [{ channel: 'email' as const, value }] : [];
      });
    return { contacts, attributes: {} };
  },
};
const hunterHeaders = (ctx: Ctx) => ({ 'x-api-key': ctx.auth.apiKey ?? '' });

export const apollo: Adapter = {
  credentials: apiKey,
  async test(ctx) {
    await ctx.http('https://api.apollo.io/api/v1/auth/health', { headers: apolloHeaders(ctx) });
  },
  async enrich(ctx, q) {
    // Données d'entreprise seulement : aucune recherche de personnes.
    const r = await ctx.http(
      `https://api.apollo.io/api/v1/organizations/enrich?domain=${encodeURIComponent(q.domain)}`,
      { headers: apolloHeaders(ctx) },
    );
    const org = get(r.json, 'organization');
    const phone = str(get(org, 'phone'));
    const attributes: Record<string, string | number> = {};
    const industry = str(get(org, 'industry'));
    if (industry) attributes.industry = industry.slice(0, 100);
    const staff = get(org, 'estimated_num_employees');
    if (typeof staff === 'number') attributes.employees = staff;
    return { contacts: phone ? [{ channel: 'phone', value: phone }] : [], attributes };
  },
};
const apolloHeaders = (ctx: Ctx) => ({ 'x-api-key': ctx.auth.apiKey ?? '' });

export const dropcontact: Adapter = {
  credentials: apiKey,
  async test(ctx) {
    // Requête vide : vérifie la clé sans consommer de crédit.
    await ctx.http('https://api.dropcontact.com/v1/enrich/all', {
      method: 'POST',
      headers: dropHeaders(ctx),
      json: { data: [{}] },
      allow: [400],
    });
  },
  async enrich(ctx, q) {
    const post = await ctx.http('https://api.dropcontact.com/v1/enrich/all', {
      method: 'POST',
      headers: dropHeaders(ctx),
      json: { data: [{ website: q.domain, company: q.name }] },
    });
    const id = str(get(post.json, 'request_id'));
    if (!id) return { contacts: [], attributes: {} };
    for (let i = 0; i < 5; i++) {
      const r = await ctx.http(
        `https://api.dropcontact.com/v1/enrich/all/${encodeURIComponent(id)}`,
        { headers: dropHeaders(ctx) },
      );
      if (get(r.json, 'success') === true)
        return {
          contacts: list(get(r.json, 'data', 0, 'email')).flatMap((e) => {
            const value = email(get(e, 'email'));
            return value && isRoleEmail(value) ? [{ channel: 'email' as const, value }] : [];
          }),
          attributes: {},
        };
      await new Promise((res) => setTimeout(res, Number(ctx.config.pollMs ?? 3000)));
    }
    return { contacts: [], attributes: {} };
  },
};
const dropHeaders = (ctx: Ctx) => ({ 'x-access-token': ctx.auth.apiKey ?? '' });
