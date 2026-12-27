/** CRM : création ou mise à jour d'une fiche, lecture des contacts existants, note d'activité. */
import { z } from 'zod';
import { get, list, str } from '../http';
import type { Adapter, Ctx, PushItem, PushResult, RemoteContact } from '../types';

const bearer = (ctx: Ctx) => ({ authorization: `Bearer ${ctx.auth.accessToken}` });
const domainOf = (v?: string) =>
  v
    ?.replace(/^https?:\/\//, '')
    .split('/')[0]
    ?.toLowerCase() || undefined;
const email = (v: unknown) => str(v)?.toLowerCase();

/** Enregistrement distant déjà présent : mis à jour seulement si la connexion l'autorise. */
async function upsert(
  item: PushItem,
  o: {
    find: () => Promise<string | undefined>;
    create: () => Promise<string | undefined>;
    update: (id: string) => Promise<void>;
  },
): Promise<PushResult> {
  let id = item.externalId;
  if (!id) {
    id = await o.find();
    if (id && !item.overwrite) return { externalId: id, action: 'skipped' };
  } else if (!item.overwrite) return { externalId: id, action: 'skipped' };
  if (id) {
    await o.update(id);
    return { externalId: id, action: 'updated' };
  }
  const created = await o.create();
  if (!created) throw new Error('réponse sans identifiant');
  return { externalId: created, action: 'created' };
}

export const hubspot: Adapter = {
  async test(ctx) {
    await ctx.http('https://api.hubapi.com/crm/v3/objects/contacts?limit=1', {
      headers: bearer(ctx),
    });
  },
  push(ctx, item) {
    const base = 'https://api.hubapi.com/crm/v3/objects/contacts';
    const headers = bearer(ctx);
    return upsert(item, {
      find: async () => {
        if (!item.record.email) return undefined;
        const r = await ctx.http(`${base}/search`, {
          method: 'POST',
          headers,
          json: {
            filterGroups: [
              { filters: [{ propertyName: 'email', operator: 'EQ', value: item.record.email }] },
            ],
            limit: 1,
          },
        });
        return str(get(r.json, 'results', 0, 'id'));
      },
      create: async () => {
        const r = await ctx.http(base, {
          method: 'POST',
          headers,
          json: { properties: item.fields },
        });
        return str(get(r.json, 'id'));
      },
      update: async (id) => {
        await ctx.http(`${base}/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers,
          json: { properties: item.fields },
        });
      },
    });
  },
  async pull(ctx, cursor) {
    const after = str(cursor);
    const r = await ctx.http(
      `https://api.hubapi.com/crm/v3/objects/contacts?limit=100&properties=email,website${after ? `&after=${encodeURIComponent(after)}` : ''}`,
      { headers: bearer(ctx) },
    );
    return {
      items: list(get(r.json, 'results')).map((c) => ({
        externalId: str(get(c, 'id')) ?? '',
        email: email(get(c, 'properties', 'email')),
        domain: domainOf(str(get(c, 'properties', 'website'))),
      })),
      cursor: str(get(r.json, 'paging', 'next', 'after')) ?? null,
    };
  },
  async note(ctx, externalId, text) {
    await ctx.http('https://api.hubapi.com/crm/v3/objects/notes', {
      method: 'POST',
      headers: bearer(ctx),
      json: {
        properties: { hs_timestamp: new Date().toISOString(), hs_note_body: text },
        associations: [
          {
            to: { id: externalId },
            types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }],
          },
        ],
      },
    });
  },
  async suppress(ctx, q) {
    if (!q.externalId) return 'manual';
    await hubspot.note!(ctx, q.externalId, q.text);
    return 'manual';
  },
};

export const pipedrive: Adapter = {
  async test(ctx) {
    await ctx.http(`${ctx.auth.baseUrl}/api/v1/users/me`, { headers: bearer(ctx) });
  },
  push(ctx, item) {
    const base = `${ctx.auth.baseUrl}/api/v1/persons`;
    const headers = bearer(ctx);
    const body = () => ({
      ...item.fields,
      ...(item.fields.email ? { email: [item.fields.email] } : {}),
      ...(item.fields.phone ? { phone: [item.fields.phone] } : {}),
    });
    return upsert(item, {
      find: async () => {
        if (!item.record.email) return undefined;
        const r = await ctx.http(
          `${base}/search?fields=email&exact_match=true&term=${encodeURIComponent(item.record.email)}`,
          { headers },
        );
        return str(get(r.json, 'data', 'items', 0, 'item', 'id'));
      },
      create: async () => {
        const r = await ctx.http(base, { method: 'POST', headers, json: body() });
        return str(get(r.json, 'data', 'id'));
      },
      update: async (id) => {
        await ctx.http(`${base}/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers,
          json: body(),
        });
      },
    });
  },
  async pull(ctx, cursor) {
    const start = typeof cursor === 'number' ? cursor : 0;
    const r = await ctx.http(`${ctx.auth.baseUrl}/api/v1/persons?limit=100&start=${start}`, {
      headers: bearer(ctx),
    });
    const next = get(r.json, 'additional_data', 'pagination', 'next_start');
    return {
      items: list(get(r.json, 'data')).map((p) => ({
        externalId: str(get(p, 'id')) ?? '',
        email: email(get(p, 'email', 0, 'value')),
      })),
      cursor: typeof next === 'number' ? next : null,
    };
  },
  async note(ctx, externalId, text) {
    await ctx.http(`${ctx.auth.baseUrl}/api/v1/notes`, {
      method: 'POST',
      headers: bearer(ctx),
      json: { content: text, person_id: Number(externalId) },
    });
  },
  async suppress(ctx, q) {
    if (!q.externalId) return 'manual';
    await pipedrive.note!(ctx, q.externalId, q.text);
    return 'manual';
  },
};

const SF = '/services/data/v61.0';
/** Littéral SOQL : barre oblique inverse et apostrophe échappées. */
export const soqlString = (v: string) => `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export const salesforce: Adapter = {
  async test(ctx) {
    await ctx.http(`${ctx.auth.baseUrl}${SF}/sobjects/Lead`, { headers: bearer(ctx) });
  },
  push(ctx, item) {
    const base = `${ctx.auth.baseUrl}${SF}`;
    const headers = bearer(ctx);
    return upsert(item, {
      find: async () => {
        if (!item.record.email) return undefined;
        const q = `SELECT Id FROM Lead WHERE Email = ${soqlString(item.record.email)} LIMIT 1`;
        const r = await ctx.http(`${base}/query?q=${encodeURIComponent(q)}`, { headers });
        return str(get(r.json, 'records', 0, 'Id'));
      },
      create: async () => {
        const r = await ctx.http(`${base}/sobjects/Lead`, {
          method: 'POST',
          headers,
          json: item.fields,
        });
        return str(get(r.json, 'id'));
      },
      update: async (id) => {
        await ctx.http(`${base}/sobjects/Lead/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers,
          json: item.fields,
        });
      },
    });
  },
  async pull(ctx, cursor) {
    const next = str(cursor);
    const path = next?.startsWith(SF)
      ? next
      : `${SF}/query?q=${encodeURIComponent('SELECT Id, Email, Website FROM Lead ORDER BY Id')}`;
    const r = await ctx.http(`${ctx.auth.baseUrl}${path}`, { headers: bearer(ctx) });
    return {
      items: list(get(r.json, 'records')).map((c) => ({
        externalId: str(get(c, 'Id')) ?? '',
        email: email(get(c, 'Email')),
        domain: domainOf(str(get(c, 'Website'))),
      })),
      cursor: str(get(r.json, 'nextRecordsUrl')) ?? null,
    };
  },
  async note(ctx, externalId, text) {
    await ctx.http(`${ctx.auth.baseUrl}${SF}/sobjects/Task`, {
      method: 'POST',
      headers: bearer(ctx),
      json: { Subject: 'Scoutra', Description: text, Status: 'Completed', WhoId: externalId },
    });
  },
  async suppress(ctx, q) {
    if (!q.externalId) return 'manual';
    await ctx.http(`${ctx.auth.baseUrl}${SF}/sobjects/Lead/${encodeURIComponent(q.externalId)}`, {
      method: 'PATCH',
      headers: bearer(ctx),
      json: { HasOptedOutOfEmail: true },
    });
    await salesforce.note!(ctx, q.externalId, q.text);
    return q.erase ? 'manual' : 'removed';
  },
};

const zohoHeaders = (ctx: Ctx) => ({ authorization: `Zoho-oauthtoken ${ctx.auth.accessToken}` });

export const zoho: Adapter = {
  async test(ctx) {
    await ctx.http(`${ctx.auth.baseUrl}/crm/v6/Leads?fields=Email&per_page=1`, {
      headers: zohoHeaders(ctx),
      allow: [204],
    });
  },
  push(ctx, item) {
    const base = `${ctx.auth.baseUrl}/crm/v6/Leads`;
    const headers = zohoHeaders(ctx);
    return upsert(item, {
      find: async () => {
        if (!item.record.email) return undefined;
        const r = await ctx.http(`${base}/search?email=${encodeURIComponent(item.record.email)}`, {
          headers,
        });
        return str(get(r.json, 'data', 0, 'id'));
      },
      create: async () => {
        const r = await ctx.http(base, { method: 'POST', headers, json: { data: [item.fields] } });
        return str(get(r.json, 'data', 0, 'details', 'id'));
      },
      update: async (id) => {
        await ctx.http(`${base}/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers,
          json: { data: [item.fields] },
        });
      },
    });
  },
  async pull(ctx, cursor) {
    const page = typeof cursor === 'number' ? cursor : 1;
    const r = await ctx.http(
      `${ctx.auth.baseUrl}/crm/v6/Leads?fields=Email,Website&per_page=200&page=${page}`,
      { headers: zohoHeaders(ctx), allow: [204] },
    );
    return {
      items: list(get(r.json, 'data')).map((c) => ({
        externalId: str(get(c, 'id')) ?? '',
        email: email(get(c, 'Email')),
        domain: domainOf(str(get(c, 'Website'))),
      })),
      cursor: get(r.json, 'info', 'more_records') === true ? page + 1 : null,
    };
  },
  async note(ctx, externalId, text) {
    await ctx.http(`${ctx.auth.baseUrl}/crm/v6/Notes`, {
      method: 'POST',
      headers: zohoHeaders(ctx),
      json: {
        data: [
          { Note_Title: 'Scoutra', Note_Content: text, Parent_Id: externalId, se_module: 'Leads' },
        ],
      },
    });
  },
  async suppress(ctx, q) {
    if (!q.externalId) return 'manual';
    await ctx.http(`${ctx.auth.baseUrl}/crm/v6/Leads/${encodeURIComponent(q.externalId)}`, {
      method: 'PUT',
      headers: zohoHeaders(ctx),
      json: { data: [{ Email_Opt_Out: true }] },
    });
    await zoho.note!(ctx, q.externalId, q.text);
    return q.erase ? 'manual' : 'removed';
  },
};

export const apiKey = z.object({ apiKey: z.string().trim().min(8).max(512) }).strict();
const brevoHeaders = (ctx: Ctx) => ({ 'api-key': ctx.auth.apiKey ?? '' });
const BREVO = 'https://api.brevo.com/v3';

/** Brevo CRM : un contact par adresse email, sinon une entreprise. */
export const brevoCrm: Adapter = {
  credentials: apiKey,
  async test(ctx) {
    await ctx.http(`${BREVO}/account`, { headers: brevoHeaders(ctx) });
  },
  push(ctx, item) {
    const headers = brevoHeaders(ctx);
    const mail = item.record.email;
    // Sans adresse : fiche entreprise (préfixe `c:` dans l'identifiant externe).
    if (!mail)
      return upsert(item, {
        find: async () => undefined,
        create: async () => {
          const r = await ctx.http(`${BREVO}/companies`, {
            method: 'POST',
            headers,
            json: { name: item.record.name },
          });
          const id = str(get(r.json, 'id'));
          return id ? `c:${id}` : undefined;
        },
        update: async (id) => {
          await ctx.http(`${BREVO}/companies/${encodeURIComponent(id.slice(2))}`, {
            method: 'PATCH',
            headers,
            json: { name: item.record.name },
          });
        },
      });
    return upsert(item, {
      find: async () => {
        const r = await ctx.http(`${BREVO}/contacts/${encodeURIComponent(mail)}`, {
          headers,
          allow: [404],
        });
        return r.status === 404 ? undefined : str(get(r.json, 'id'));
      },
      create: async () => {
        const r = await ctx.http(`${BREVO}/contacts`, {
          method: 'POST',
          headers,
          json: { email: mail, attributes: item.fields },
        });
        return str(get(r.json, 'id'));
      },
      update: async (id) => {
        await ctx.http(`${BREVO}/contacts/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers,
          json: { attributes: item.fields },
        });
      },
    });
  },
  async pull(ctx, cursor) {
    const offset = typeof cursor === 'number' ? cursor : 0;
    const r = await ctx.http(`${BREVO}/contacts?limit=100&offset=${offset}`, {
      headers: brevoHeaders(ctx),
    });
    const items: RemoteContact[] = list(get(r.json, 'contacts')).map((c) => ({
      externalId: str(get(c, 'id')) ?? '',
      email: email(get(c, 'email')),
    }));
    return { items, cursor: items.length === 100 ? offset + 100 : null };
  },
  async note(ctx, externalId, text) {
    const company = externalId.startsWith('c:');
    await ctx.http(`${BREVO}/crm/notes`, {
      method: 'POST',
      headers: brevoHeaders(ctx),
      json: {
        text,
        ...(company ? { companyIds: [externalId.slice(2)] } : { contactIds: [Number(externalId)] }),
      },
    });
  },
  async suppress(ctx, q) {
    const id = q.email ?? q.externalId;
    if (!id || id.startsWith('c:')) return 'manual';
    await ctx.http(`${BREVO}/contacts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: brevoHeaders(ctx),
      json: { emailBlacklisted: true },
      allow: [404],
    });
    return q.erase ? 'manual' : 'removed';
  },
};
