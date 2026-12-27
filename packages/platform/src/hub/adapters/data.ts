/** Tableurs et bases : Google Sheets, Airtable, Notion. */
import { z } from 'zod';
import { get, list, str } from '../http';
import type { Adapter, Ctx } from '../types';
import { apiKey } from './crm';

const bearer = (ctx: Ctx) => ({ authorization: `Bearer ${ctx.auth.accessToken}` });
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

const column = (n: number): string =>
  (n > 26 ? column(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));

export const googleSheets: Adapter = {
  config: z
    .object({
      /** Créée par Scoutra au premier envoi (portée drive.file). */
      spreadsheetId: z
        .string()
        .regex(/^[A-Za-z0-9_-]{10,100}$/)
        .optional(),
    })
    .strict(),
  async test(ctx) {
    const id = str(ctx.config.spreadsheetId);
    if (id) await ctx.http(`${SHEETS}/${id}?fields=spreadsheetId`, { headers: bearer(ctx) });
  },
  async push(ctx, item) {
    const headers = bearer(ctx);
    let id = str(ctx.config.spreadsheetId);
    if (!id) {
      const r = await ctx.http(SHEETS, {
        method: 'POST',
        headers,
        json: { properties: { title: 'Scoutra — prospects' } },
      });
      id = str(get(r.json, 'spreadsheetId'));
      if (!id) throw new Error('feuille non créée');
      // Conservé par le moteur après l'exécution.
      ctx.config.spreadsheetId = id;
      await ctx.http(`${SHEETS}/${id}/values/A1:append?valueInputOption=RAW`, {
        method: 'POST',
        headers,
        json: { values: [['Scoutra ID', ...Object.keys(item.fields)]] },
      });
    }
    // Ligne retrouvée par l'identifiant Scoutra (colonne A), jamais par sa position : la
    // feuille peut avoir été triée ou des lignes supprimées.
    const rowOf = async () => {
      const r = await ctx.http(`${SHEETS}/${id}/values/A:A`, { headers });
      const i = list(get(r.json, 'values')).findIndex((v) => get(v, 0) === item.record.prospectId);
      return i < 0 ? undefined : i + 1;
    };
    const row = item.externalId ? await rowOf() : undefined;
    if (row && !item.overwrite) return { externalId: item.record.prospectId, action: 'skipped' };
    // RAW : une valeur commençant par « = » reste du texte (pas d'injection de formule).
    const values = [[item.record.prospectId, ...Object.values(item.fields)]];
    if (row) {
      const range = `A${row}:${column(values[0]!.length)}${row}`;
      await ctx.http(`${SHEETS}/${id}/values/${range}?valueInputOption=RAW`, {
        method: 'PUT',
        headers,
        json: { values },
      });
      return { externalId: item.record.prospectId, action: 'updated' };
    }
    await ctx.http(`${SHEETS}/${id}/values/A1:append?valueInputOption=RAW`, {
      method: 'POST',
      headers,
      json: { values },
    });
    return { externalId: item.record.prospectId, action: 'created' };
  },
  async suppress(ctx, q) {
    const id = str(ctx.config.spreadsheetId);
    if (!id || !q.prospectId) return 'manual';
    const headers = bearer(ctx);
    const r = await ctx.http(`${SHEETS}/${id}/values/A:A`, { headers });
    const i = list(get(r.json, 'values')).findIndex((v) => get(v, 0) === q.prospectId);
    if (i >= 0)
      await ctx.http(`${SHEETS}/${id}/values/A${i + 1}:Z${i + 1}:clear`, {
        method: 'POST',
        headers,
        json: {},
      });
    return 'removed';
  },
};

const airtableUrl = (ctx: Ctx) =>
  `https://api.airtable.com/v0/${encodeURIComponent(String(ctx.config.baseId))}/${encodeURIComponent(String(ctx.config.table))}`;

export const airtable: Adapter = {
  credentials: apiKey,
  config: z
    .object({
      baseId: z.string().regex(/^app[A-Za-z0-9]{14}$/),
      table: z.string().trim().min(1).max(100),
    })
    .strict(),
  async test(ctx) {
    await ctx.http(`${airtableUrl(ctx)}?maxRecords=1`, {
      headers: { authorization: `Bearer ${ctx.auth.apiKey}` },
    });
  },
  async push(ctx, item) {
    if (item.externalId && !item.overwrite)
      return { externalId: item.externalId, action: 'skipped' };
    const headers = { authorization: `Bearer ${ctx.auth.apiKey}` };
    const record = { fields: item.fields, ...(item.externalId ? { id: item.externalId } : {}) };
    const r = await ctx.http(airtableUrl(ctx), {
      method: item.externalId ? 'PATCH' : 'POST',
      headers,
      json: { records: [record], typecast: true },
    });
    const id = str(get(r.json, 'records', 0, 'id'));
    if (!id) throw new Error('réponse sans identifiant');
    return { externalId: id, action: item.externalId ? 'updated' : 'created' };
  },
  async suppress(ctx, q) {
    if (!q.externalId) return 'manual';
    await ctx.http(`${airtableUrl(ctx)}/${encodeURIComponent(q.externalId)}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${ctx.auth.apiKey}` },
      allow: [404],
    });
    return 'removed';
  },
};

const NOTION = 'https://api.notion.com/v1';
const notionHeaders = (ctx: Ctx) => ({
  authorization: `Bearer ${ctx.auth.apiKey}`,
  'notion-version': '2022-06-28',
});

/** Valeur au format de la colonne Notion ; type non géré : colonne ignorée. */
export function notionValue(type: string, v: string | number): unknown {
  const text = [{ text: { content: String(v).slice(0, 2000) } }];
  if (type === 'title') return { title: text };
  if (type === 'rich_text') return { rich_text: text };
  if (type === 'email') return { email: String(v) };
  if (type === 'phone_number') return { phone_number: String(v) };
  if (type === 'url') return { url: String(v) };
  if (type === 'number') return { number: Number(v) };
  if (type === 'select') return { select: { name: String(v).replace(/,/g, ' ').slice(0, 100) } };
  return undefined;
}

export const notion: Adapter = {
  credentials: apiKey,
  config: z.object({ databaseId: z.string().regex(/^[0-9a-fA-F-]{32,36}$/) }).strict(),
  async test(ctx) {
    await ctx.http(`${NOTION}/databases/${ctx.config.databaseId}`, { headers: notionHeaders(ctx) });
  },
  async push(ctx, item) {
    if (item.externalId && !item.overwrite)
      return { externalId: item.externalId, action: 'skipped' };
    const headers = notionHeaders(ctx);
    const db = await ctx.http(`${NOTION}/databases/${ctx.config.databaseId}`, { headers });
    const columns = (get(db.json, 'properties') ?? {}) as Record<string, { type?: string }>;
    const properties: Record<string, unknown> = {};
    for (const [name, v] of Object.entries(item.fields)) {
      // La colonne titre reçoit le champ « Name », quel que soit son intitulé.
      const target = Object.hasOwn(columns, name)
        ? name
        : name === 'Name'
          ? Object.keys(columns).find((k) => columns[k]?.type === 'title')
          : undefined;
      const value = target ? notionValue(columns[target]?.type ?? '', v) : undefined;
      if (target && value !== undefined) properties[target] = value;
    }
    if (!list(Object.keys(properties)).length) throw new Error('aucune colonne correspondante');
    const r = item.externalId
      ? await ctx.http(`${NOTION}/pages/${encodeURIComponent(item.externalId)}`, {
          method: 'PATCH',
          headers,
          json: { properties },
        })
      : await ctx.http(`${NOTION}/pages`, {
          method: 'POST',
          headers,
          json: { parent: { database_id: ctx.config.databaseId }, properties },
        });
    const id = str(get(r.json, 'id'));
    if (!id) throw new Error('réponse sans identifiant');
    return { externalId: id, action: item.externalId ? 'updated' : 'created' };
  },
  async suppress(ctx, q) {
    if (!q.externalId) return 'manual';
    await ctx.http(`${NOTION}/pages/${encodeURIComponent(q.externalId)}`, {
      method: 'PATCH',
      headers: notionHeaders(ctx),
      json: { archived: true },
      allow: [404],
    });
    return 'removed';
  },
};
