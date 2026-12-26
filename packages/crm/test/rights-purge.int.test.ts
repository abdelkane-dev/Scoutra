import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { eq, rightsPurgeOrgs, schema, withTenant } from '@scoutra/db';
import { purgeForbiddenSourceData, runRightsPurge } from '../src';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');

describe.skipIf(!info.available)('purge des contenus de sources non stockables', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };
  const ids: Record<'only' | 'mixed', string> = { only: '', mixed: '' };

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'purge');
    await withTenant(h.app.db, O, async (tx) => {
      for (const key of ['only', 'mixed'] as const) {
        const [p] = await tx
          .insert(schema.prospects)
          .values({
            organizationId: O.orgId,
            kind: 'company',
            prospectingModel: 'b2b',
            displayName: `Nom Google ${key}`,
            countryCode: 'SN',
            websiteDomain: `${key}.example.sn`,
            dedupeKey: `purge-${key}-${O.orgId}`,
            sourceCodes:
              key === 'only' ? ['google_places'] : ['google_places', 'fr_recherche_entreprises'],
            attributes: {
              externalId: 'gplace:ChIJ_fictif_abcdef',
              address: '10 rue Google',
              rating: 4.2,
            },
          })
          .returning({ id: schema.prospects.id });
        ids[key] = p!.id;
        const [c] = await tx
          .insert(schema.contacts)
          .values({
            organizationId: O.orgId,
            prospectId: p!.id,
            channel: 'phone',
            valueEncrypted: { v: 1 },
            valueHash: randomBytes(32).toString('hex'),
          })
          .returning({ id: schema.contacts.id });
        const base = {
          organizationId: O.orgId,
          prospectId: p!.id,
          collectedAt: new Date(),
          legalBasis: 'legitimate_interest' as const,
          countryCode: 'SN',
        };
        await tx
          .insert(schema.evidence)
          .values([
            { ...base, fieldPath: 'display_name', sourceCode: 'google_places' },
            { ...base, fieldPath: 'website_domain', sourceCode: 'google_places' },
            { ...base, contactId: c!.id, fieldPath: 'contact.phone', sourceCode: 'google_places' },
            ...(key === 'mixed'
              ? [{ ...base, fieldPath: 'display_name', sourceCode: 'fr_recherche_entreprises' }]
              : []),
          ]);
        await tx.insert(schema.tasks).values({
          organizationId: O.orgId,
          prospectId: p!.id,
          title: `Appeler Nom Google ${key}`,
          kind: 'call',
        });
      }
    });
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('seul place_id reste ; une autre source garde ce qu’elle prouve ; idempotent', async () => {
    expect(await rightsPurgeOrgs(h.app.db, ['google_places'])).toContain(O.orgId);
    await runRightsPurge(h.app.db);
    const out = await withTenant(h.app.db, O, async (tx) => ({
      prospects: await tx.select().from(schema.prospects),
      contacts: await tx.select().from(schema.contacts),
      evidence: await tx.select().from(schema.evidence),
      tasks: await tx.select().from(schema.tasks),
      again: await purgeForbiddenSourceData(tx, O.orgId),
    }));
    const only = out.prospects.find((p) => p.id === ids.only)!;
    const mixed = out.prospects.find((p) => p.id === ids.mixed)!;
    expect(only.displayName).toBe('Lieu Google · abcdef');
    expect(only.websiteDomain).toBeNull();
    expect(only.attributes).toEqual({
      externalId: 'gplace:ChIJ_fictif_abcdef',
      placeRef: 'gplace:ChIJ_fictif_abcdef',
      rightsPurged: true,
    });
    expect(mixed.displayName).toBe('Nom Google mixed');
    expect(mixed.websiteDomain).toBeNull();
    expect(mixed.attributes).not.toHaveProperty('address');
    expect(out.contacts).toHaveLength(0);
    expect(out.evidence.filter((e) => e.sourceCode === 'google_places')).toHaveLength(0);
    expect(out.tasks.find((t) => t.prospectId === ids.only)!.title).not.toContain('Nom Google');
    expect(JSON.stringify(only)).not.toContain('Google only');
    expect(out.again).toBe(0);
    expect(await rightsPurgeOrgs(h.app.db, ['google_places'])).not.toContain(O.orgId);
    const audit = await withTenant(h.app.db, O, (tx) =>
      tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, 'compliance.source_rights_purged')),
    );
    expect(audit).toHaveLength(1);
  });
});
