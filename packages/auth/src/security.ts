/**
 * Journal des événements de sécurité (audit M3). Événements de COMPTE (connexions, échecs, 2FA,
 * mot de passe) dans `security_events` ; événements d'ORGANISATION (invitations, rôles, retraits)
 * dans le journal d'audit de l'organisation. Jamais de secret ni de mot de passe.
 */
import { createHmac } from 'node:crypto';
import { schema, sql, type Database } from '@scoutra/db';

export interface SecurityEvent {
  event: string;
  userId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  /** Empreinte de l'adresse visée par un échec (jamais l'adresse elle-même). */
  subjectHash?: string | null;
}

export function createSecurityLog(db: Database, secret: string) {
  const hmac = (v: string) => createHmac('sha256', secret).update(v).digest('hex');
  return {
    subject: (email: string) => hmac(`email:${email.trim().toLowerCase()}`),
    async record(e: SecurityEvent): Promise<void> {
      try {
        await db.insert(schema.securityEvents).values({
          event: e.event,
          userId: e.userId ?? null,
          ipHash: e.ip ? hmac(`ip:${e.ip}`) : null,
          userAgent: e.userAgent?.slice(0, 300) ?? null,
          subjectHash: e.subjectHash ?? null,
        });
        if (e.event === 'sign_in.failed') console.warn('[sécurité] échec de connexion');
      } catch (err) {
        console.error('[sécurité] journal :', err instanceof Error ? err.message : 'erreur');
      }
    },
    async organization(o: {
      orgId: string;
      actorId: string | null;
      action: string;
      targetType: string;
      targetId: string;
      metadata?: Record<string, string>;
    }): Promise<void> {
      try {
        await db.execute(
          sql`select app_auth_audit(${o.orgId}::uuid, ${o.actorId}::uuid, ${o.action},
              ${o.targetType}, ${o.targetId}, ${JSON.stringify(o.metadata ?? {})}::jsonb)`,
        );
      } catch (err) {
        console.error('[sécurité] journal :', err instanceof Error ? err.message : 'erreur');
      }
    },
  };
}
