'use client';
import * as React from 'react';
import Link from 'next/link';
import { Badge, Status, buttonVariants, type StatusTone } from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import type { Connector, HubCategory } from '@/lib/hub-api';
import { useT } from '@/lib/i18n/client';
import { msgId } from '@/lib/v2-api';
import { usePerm } from '../app-provider';

export type HubState = 'connected' | 'error' | 'expired' | 'none' | 'platform' | 'paused';

export function stateOf(c: Pick<Connector, 'connection' | 'configured'>): HubState {
  if (c.connection) return c.connection.health?.pausedUntil ? 'paused' : c.connection.status;
  return c.configured ? 'none' : 'platform';
}

const TONE: Record<HubState, StatusTone> = {
  connected: 'ok',
  error: 'bad',
  expired: 'warn',
  paused: 'warn',
  platform: 'warn',
  none: 'none',
};

export function StateStatus({ state }: { state: HubState }) {
  const t = useT();
  return (
    <Status tone={TONE[state]} soft>
      {t(`hub.state.${state}`)}
    </Status>
  );
}

export function CategoryTag({ category }: { category: HubCategory }) {
  const t = useT();
  return <Badge tone="outline">{t(`hub.categories.${category}`)}</Badge>;
}

/** Libellé d'un événement du bus ; l'identifiant brut s'il est inconnu. */
export function useEventLabel() {
  const t = useT();
  return React.useCallback(
    (event: string) => {
      const key = `hub.events.${msgId(event)}` as MessageKey;
      const label = t(key);
      return label === key ? event : label;
    },
    [t],
  );
}

/** Lecture seule ou 2FA manquante : on explique pourquoi les actions sont absentes. */
export function AccessNotice() {
  const t = useT();
  const { can, needs2fa } = usePerm();
  if (can('integration:manage')) return null;
  const twoFactor = needs2fa('integration:manage');
  return (
    <div
      role="note"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-warn-soft px-4 py-3"
    >
      <p className="min-w-0 flex-1 text-copy-14">{t(twoFactor ? 'hub.need2fa' : 'hub.readOnly')}</p>
      {twoFactor ? (
        <Link
          href="/two-factor/setup?next=/integrations"
          className={buttonVariants({ variant: 'secondary', size: 'sm' })}
        >
          {t('hub.enable2fa')}
        </Link>
      ) : null}
    </div>
  );
}
