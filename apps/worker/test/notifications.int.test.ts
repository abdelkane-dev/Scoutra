import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { buildEmail, type EmailMessage } from '@scoutra/auth/email';
import { readUnsubscribeToken, setPreferences, unsubscribeToken } from '@scoutra/crm';
import { eq, schema, withTenant } from '@scoutra/db';
import { sendNotificationDigests } from '../src/notifications';
import { handles, seedOrgAndOwner } from '../../../packages/db/test/helpers';

const info = inject('db');

describe.skipIf(!info.available)('emails de notification', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };
  const hashKey = randomBytes(32);
  const sent: EmailMessage[] = [];
  const later = () => new Date(Date.now() + 20 * 60_000);
  const run = () =>
    sendNotificationDigests({
      db: h.app.db,
      email: { send: async (m) => void sent.push(m) },
      appUrl: 'https://app.exemple.test/x',
      hashKey,
      now: later,
    });

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'notify');
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('rien sans abonnement ni adresse vérifiée ; un seul email regroupé, sans donnée', async () => {
    const task = () =>
      withTenant(h.app.db, O, (tx) =>
        tx.insert(schema.tasks).values({
          organizationId: O.orgId,
          assigneeUserId: O.userId,
          title: 'Rappeler M. Secret',
          dueAt: new Date(Date.now() + 60_000),
          createdBy: O.userId,
        }),
      );
    await task();
    await run();
    expect(sent).toHaveLength(0);
    await withTenant(h.app.db, O, (tx) =>
      setPreferences(tx, O.orgId, O.userId, { taskDue: true, reply: true, campaignDone: true }),
    );
    await run();
    expect(sent).toHaveLength(0); // adresse non vérifiée
    await h.auth.db
      .update(schema.users)
      .set({ emailVerified: true })
      .where(eq(schema.users.id, O.userId));
    await run();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.counts).toEqual({ tasksDue: 1, replies: 0, campaignsDone: 0 });
    const { text } = buildEmail(sent[0]!);
    expect(text).not.toContain('Secret');
    expect(text).toContain('https://app.exemple.test/api/email/unsubscribe?token=');
    await run();
    expect(sent).toHaveLength(1); // curseur avancé
  });

  it('jeton de désinscription : signé, non falsifiable', () => {
    const t = unsubscribeToken(O.orgId, O.userId, hashKey);
    expect(readUnsubscribeToken(t, hashKey)).toEqual({ orgId: O.orgId, userId: O.userId });
    expect(
      readUnsubscribeToken(t.slice(0, -1) + (t.endsWith('0') ? '1' : '0'), hashKey),
    ).toBeNull();
    expect(readUnsubscribeToken(t, randomBytes(32))).toBeNull();
    expect(readUnsubscribeToken('a.b', hashKey)).toBeNull();
  });
});
