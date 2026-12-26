/**
 * Éligibilité à l'essai gratuit (revue B13). Un essai par adresse normalisée (alias `+…` et
 * points Gmail ignorés), et au plus 3 par domaine d'entreprise sur 365 jours glissants (une
 * petite équipe peut essayer à plusieurs, un domaine « attrape-tout » ne donne pas des essais à
 * volonté). Les messageries grand public n'ont pas de limite de domaine. Un refus n'empêche rien :
 * l'organisation est créée en offre gratuite.
 */
import { isFreeMailDomain, normalizeTrialEmail, registrableDomain } from '@scoutra/core';
import { sha256Hex } from '@scoutra/crypto';
import { and, count, eq, gt, schema, sql, type Database } from '@scoutra/db';

export const TRIALS_PER_COMPANY_DOMAIN = 3;
export const TRIAL_DOMAIN_WINDOW_DAYS = 365;

/** Réserve l'essai pour cette adresse ; `false` s'il n'y a pas droit. Atomique. */
export async function claimTrial(authDb: Database, email: string): Promise<boolean> {
  const n = normalizeTrialEmail(email);
  if (!n) return false;
  const shared = isFreeMailDomain(n.domain);
  const domain = shared ? n.domain : registrableDomain(n.domain);
  return authDb.transaction(async (tx) => {
    const t = schema.trialClaims;
    if (!shared) {
      // Deux inscriptions simultanées du même domaine ne doivent pas dépasser la limite.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${domain}, 0))`);
      const since = new Date(Date.now() - TRIAL_DOMAIN_WINDOW_DAYS * 86_400_000);
      const [row] = await tx
        .select({ n: count() })
        .from(t)
        .where(and(eq(t.domain, domain), gt(t.createdAt, since)));
      if ((row?.n ?? 0) >= TRIALS_PER_COMPANY_DOMAIN) return false;
    }
    const claimed = await tx
      .insert(t)
      .values({ emailHash: sha256Hex(n.email), domain })
      .onConflictDoNothing()
      .returning({ d: t.domain });
    return claimed.length === 1;
  });
}
