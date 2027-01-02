'use client';
import { Button, EmptyState, Panel, SkeletonRows, toast } from '@scoutra/ui';
import { useT } from '@/lib/i18n/client';

export const SIGNAL_KEYS = [
  'new_company',
  'new_domain',
  'hiring',
  'funding',
  'public_request',
  'new_location',
  'no_website',
  'new_listing',
  'outdated_website',
  'recent_reviews',
  'public_tender',
  'insolvency',
  'leadership_change',
  'product_launch',
  'event_participation',
  'active_listing',
] as const;

export function Loading({ error, reload }: { error: unknown; reload: () => void }) {
  const t = useT();
  return (
    <Panel>
      {error ? (
        <EmptyState
          art="none"
          title={t('crm.loadError')}
          action={<Button onClick={reload}>{t('crm.retry')}</Button>}
        />
      ) : (
        <SkeletonRows rows={5} />
      )}
    </Panel>
  );
}
export const err = (t: ReturnType<typeof useT>, e: { message?: string } | null) =>
  toast(e?.message || t('auth.errors.unknown'));
export const dt = (tag: string, iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(tag, { day: 'numeric', month: 'short' }) : '—';

/* ---------------- Recherches enregistrées ---------------- */
export interface Saved {
  id: string;
  name: string;
  filters: { q?: string; countries?: string[]; minScore?: number };
  alert: boolean;
  results: number;
  fresh: number;
  lastSeenAt: string | null;
  createdAt: string;
}
