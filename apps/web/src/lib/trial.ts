import type { MessageKey } from '@scoutra/i18n';
import type { ApiCredits } from './api-types';

/** Message d'essai exact selon /api/credits (trial), ou générique si le champ manque. */
export function trialMessage(
  c: ApiCredits | null | undefined,
  t: (k: MessageKey, p?: Record<string, string | number>) => string,
): string | null {
  if (!c || c.mode !== 'saas' || c.balance !== 0 || c.buckets?.length) return null;
  if (!c.trial) return t('ui.shell.trialHint');
  if (c.trial.eligible && !c.trial.granted) return t('ui.shell.trialReady', { n: c.trial.amount });
  if (!c.trial.eligible) return t('ui.shell.trialOtherOrg');
  return t('ui.shell.trialUsed');
}
