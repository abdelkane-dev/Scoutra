/**
 * Boîte d'envoi des webhooks : appelée DANS la transaction métier. Seuls des identifiants sont
 * enregistrés ; le contenu est rendu à la livraison (droits des sources et oppositions à jour).
 */
import { and, eq, schema, sql, type Transaction } from '@scoutra/db';

export const WEBHOOK_EVENTS = [
  'prospect.delivered',
  'signal.detected',
  'mission.run_completed',
  'campaign.completed',
  'message.drafted',
  'message.replied',
  'prospect.stage_changed',
  'credits.low',
  'suppression.added',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export async function emitEvent(
  tx: Transaction,
  orgId: string,
  event: WebhookEvent,
  ref: Record<string, string | number> = {},
): Promise<number> {
  const w = schema.webhooks;
  const hooks = await tx
    .select({ id: w.id })
    .from(w)
    .where(and(eq(w.enabled, true), sql`${event} = any(${w.events})`));
  if (hooks.length)
    await tx
      .insert(schema.webhookDeliveries)
      .values(hooks.map((h) => ({ organizationId: orgId, webhookId: h.id, event, ref })));
  return hooks.length;
}
