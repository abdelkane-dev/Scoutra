import { can } from '@scoutra/auth/access';
import { AppError } from '@scoutra/core';
import { schema, sql, type Transaction } from '@scoutra/db';

export type ActivityType =
  | 'stage_changed'
  | 'owner_changed'
  | 'qualification_changed'
  | 'note'
  | 'message_status'
  | 'reply_logged'
  | 'task_created'
  | 'task_done'
  | 'sequence_enrolled'
  | 'list_added'
  | 'automation';

/** Historique d'un prospect (ajout seul). */
export async function logActivity(
  tx: Transaction,
  a: {
    orgId: string;
    prospectId: string;
    actorUserId?: string | null;
    type: ActivityType;
    payload?: Record<string, unknown>;
  },
): Promise<void> {
  await tx.insert(schema.prospectActivities).values({
    organizationId: a.orgId,
    prospectId: a.prospectId,
    actorUserId: a.actorUserId ?? null,
    type: a.type,
    payload: a.payload ?? {},
  });
}

/** Noms des membres de l'organisation courante (fonction SQL filtrée par organisation). */
export async function memberNames(
  tx: Transaction,
): Promise<Map<string, { name: string; role: string }>> {
  const res = await tx.execute<{ user_id: string; name: string; role: string }>(
    sql`select user_id, name, role from app_org_member_names()`,
  );
  return new Map(res.rows.map((r) => [r.user_id, { name: r.name, role: r.role }]));
}

/**
 * Un prospect, une tâche ou une notification ne peut être confié qu'à un membre dont le rôle LIT
 * les prospects (pas « facturation ») — constat 11 de la revue CRM.
 */
export async function assertAssignee(tx: Transaction, userId: string, path: string) {
  const member = (await memberNames(tx)).get(userId);
  if (!member || !can(member.role, 'prospect:read'))
    throw new AppError('invalid_input', 'membre inconnu ou sans accès aux prospects', [
      { path, code: member ? 'role_without_access' : 'unknown_member' },
    ]);
}
