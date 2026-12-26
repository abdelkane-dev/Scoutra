import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { eq, schema, withTenant } from '@scoutra/db';
import { purgeExpired, retentionDaysFor } from '../src';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const DAY = 86_400_000;

describe.skipIf(!info.available)('purge par durée de conservation', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'retention', 'FR');
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('supprime les livrés expirés et les écartés anciens, garde le reste, et journalise', async () => {
    const s = schema;
    const days = retentionDaysFor('FR', 'FR');
    const ago = (d: number) => new Date(Date.now() - d * DAY);
    const names = ['expire', 'recent', 'repondu', 'ecarte', 'actif'];
    await withTenant(h.app.db, O, async (tx) => {
      const [running] = await tx
        .insert(s.campaigns)
        .values({
          organizationId: O.orgId,
          createdBy: O.userId,
          name: 'C',
          promptText: 'PME à Lyon',
          prospectingModel: 'b2b',
          status: 'running',
        })
        .returning();
      for (const name of names) {
        const [p] = await tx
          .insert(s.prospects)
          .values({
            organizationId: O.orgId,
            campaignId: name === 'actif' ? running!.id : null,
            kind: 'company',
            prospectingModel: 'b2b',
            displayName: name,
            countryCode: 'FR',
            dedupeKey: `${name}-${O.orgId}`,
            createdAt: ago(days + 10),
            deliveredAt: name === 'ecarte' ? null : ago(name === 'recent' ? 10 : days + 5),
          })
          .returning();
        await tx.insert(s.contacts).values({
          organizationId: O.orgId,
          prospectId: p!.id,
          channel: 'email',
          valueEncrypted: {},
          valueHash: randomBytes(32).toString('hex'),
        });
        if (name === 'repondu')
          await tx.insert(s.messages).values({
            organizationId: O.orgId,
            prospectId: p!.id,
            channel: 'email',
            language: 'fr',
            body: 'Bonjour',
            generatedBy: 'template',
            complianceDecision: {},
            status: 'replied',
            repliedAt: ago(3),
          });
      }
    });

    const r = await purgeExpired(h.app.db);
    expect(r).toMatchObject({ delivered: 1, undelivered: 1, failed: 0 });
    const left = await withTenant(h.app.db, O, async (tx) => ({
      prospects: (await tx.select().from(s.prospects)).map((p) => p.displayName).sort(),
      contacts: (await tx.select().from(s.contacts)).length,
      audit: await tx
        .select()
        .from(s.auditLog)
        .where(eq(s.auditLog.action, 'compliance.retention_purged')),
    }));
    expect(left.prospects).toEqual(['actif', 'recent', 'repondu']);
    expect(left.contacts).toBe(3);
    expect(left.audit).toHaveLength(1);
    expect(await purgeExpired(h.app.db)).toMatchObject({ delivered: 0, undelivered: 0 });
  });
});
