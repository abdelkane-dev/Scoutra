/** Création d'une recherche : mêmes contrôles depuis l'interface, l'API et le MCP. */
import { AppError, prospectingModelSchema, targetsNamedPerson } from '@scoutra/core';
import { count, gte, lockOrgQuotas, schema, withTenant, type Database } from '@scoutra/db';
import { planFor, startInterpretation, type Boss } from '@scoutra/queue';
import { z } from 'zod';
import type { Mode } from './billing';

export const campaignInputSchema = z
  .object({
    prompt: z.string().trim().min(10).max(2000),
    name: z.string().trim().min(1).max(200).optional(),
    /** Modèle imposé ; sinon l'Interprète le choisit. */
    model: prospectingModelSchema.optional(),
    maxProspects: z.int().min(5).max(1500).default(50),
    quality: z.enum(['standard', 'careful', 'premium']).default('standard'),
  })
  .strict();

export async function createCampaign(
  db: Database,
  boss: Boss,
  o: { orgId: string; userId: string; mode: Mode; locale: 'fr' | 'en' },
  input: z.infer<typeof campaignInputSchema>,
): Promise<{ id: string; status: 'interpreting' }> {
  // Refus déterministe d'une recherche visant une personne nommée (constat 8).
  const named = targetsNamedPerson(input.prompt);
  if (named)
    throw new AppError('invalid_input', 'personne nommée', [{ path: 'prompt', code: named }]);
  const t = { orgId: o.orgId, userId: o.userId };
  const id = await withTenant(db, t, async (tx) => {
    if (o.mode === 'saas') {
      await lockOrgQuotas(tx, o.orgId); // compter puis créer, sans course (constat 14)
      const { plan } = await planFor(tx, new Date());
      if (input.maxProspects > plan.maxProspectsPerCampaign)
        throw new AppError('quota_exceeded', 'prospects par campagne');
      const dayStart = new Date(new Date().setUTCHours(0, 0, 0, 0));
      const [today] = await tx
        .select({ n: count() })
        .from(schema.campaigns)
        .where(gte(schema.campaigns.createdAt, dayStart));
      if ((today?.n ?? 0) >= plan.interpretationsPerDay)
        throw new AppError('quota_exceeded', 'interprétations par jour');
    }
    const [c] = await tx
      .insert(schema.campaigns)
      .values({
        organizationId: o.orgId,
        createdBy: o.userId,
        name: input.name ?? input.prompt.slice(0, 80),
        promptText: input.prompt,
        prospectingModel: input.model ?? 'b2b',
        modelForced: !!input.model,
        status: 'interpreting',
        maxProspects: input.maxProspects,
        quality: input.quality,
      })
      .returning({ id: schema.campaigns.id });
    return c!.id;
  });
  await startInterpretation(boss, db, { ...t, campaignId: id, locale: o.locale });
  return { id, status: 'interpreting' };
}
