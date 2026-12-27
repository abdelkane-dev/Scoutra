/** Toute colonne texte ou JSON d'une table d'organisation est classée : libre (purgée) ou non. */
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { TENANT_TABLES, sql } from '@scoutra/db';
import { FREE_TEXT, NOT_FREE_TEXT } from '../src';
import { handles } from '../../db/test/helpers';

const info = inject('db');

describe.skipIf(!info.available)('classement des colonnes de texte libre', () => {
  let h: ReturnType<typeof handles>;
  beforeAll(() => {
    h = handles(info);
  });
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('aucune colonne texte ou JSON oubliée, et privilège de masquage accordé', async () => {
    const { rows } = await h.migrator.db.execute<{ t: string; c: string; upd: boolean }>(
      sql`select table_name as t, column_name as c,
            has_column_privilege('scoutra_app', table_name::text, column_name::text, 'UPDATE') as upd
          from information_schema.columns
          where table_schema = 'public' and data_type in ('text', 'character varying', 'jsonb')`,
    );
    const snake = (k: string) => k.replace(/[A-Z]/g, (x) => `_${x.toLowerCase()}`);
    const free = new Set(FREE_TEXT.flatMap((e) => e.keys.map((k) => `${e.name}.${snake(k)}`)));
    const other = new Set(
      Object.entries(NOT_FREE_TEXT).flatMap(([t, cs]) => cs.map((c) => `${t}.${c}`)),
    );
    const tenant = rows.filter((r) => (TENANT_TABLES as readonly string[]).includes(r.t));
    const missing = tenant.map((r) => `${r.t}.${r.c}`).filter((k) => !free.has(k) && !other.has(k));
    expect(missing).toEqual([]);
    const readOnly = tenant.filter((r) => free.has(`${r.t}.${r.c}`) && !r.upd);
    expect(readOnly).toEqual([]);
  });
});
