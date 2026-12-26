'use client';
import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import {
  Badge,
  CountryCode,
  EmptyState,
  Panel,
  Segmented,
  SkeletonRows,
  buttonVariants,
  cn,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useLocale, useT } from '@/lib/i18n/client';
import { useApi } from '@/lib/use-api';
import { V2, useV2, type Template } from '@/lib/v2-api';

interface Playbook {
  model: string;
  relevance: number;
  channels: string[];
  messageAngle?: { fr: string; en: string };
}

/**
 * Galerie de modèles par métier (GET /api/templates). Tant que le serveur ne publie pas les
 * modèles, on montre les playbooks réels de l'organisation (GET /api/playbooks), présentés
 * comme tels : rien n'est inventé côté interface.
 */
export function TemplateGallery({ compact }: { compact?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const tpl = useV2<{ items: Template[] }>(V2.templates);
  const books = useApi<{ items: Playbook[] }>(tpl.unavailable ? '/api/playbooks' : null);
  const [trade, setTrade] = React.useState('all');

  const trades = React.useMemo(
    () =>
      ['all', ...new Set((tpl.data?.items ?? []).map((x) => x.trade))].slice(0, compact ? 4 : 12),
    [tpl.data, compact],
  );
  const items = (tpl.data?.items ?? []).filter((x) => trade === 'all' || x.trade === trade);

  if (tpl.loading || books.loading)
    return (
      <Panel>
        <SkeletonRows rows={compact ? 3 : 6} />
      </Panel>
    );

  if (tpl.unavailable) {
    const list = (books.data?.items ?? []).slice(0, compact ? 4 : 24);
    if (!list.length)
      return (
        <Panel>
          <EmptyState art="list" title={t('v2.templates.empty')} />
        </Panel>
      );
    return (
      <div className="grid gap-2">
        <p className="text-label-12 font-normal text-ink-3">{t('v2.templates.fromPlaybooks')}</p>
        <ul
          className={cn(
            'grid gap-px overflow-hidden rounded-lg border border-line bg-line',
            !compact && 'sm:grid-cols-2 xl:grid-cols-3',
          )}
        >
          {list.map((p) => (
            <li key={p.model} className="bg-surface">
              <Link
                href={`/playbooks?model=${encodeURIComponent(p.model)}`}
                className="grid gap-1 px-4 py-3 hover:bg-hover"
              >
                <span className="flex items-center justify-between gap-2 text-label-14 font-medium">
                  {t(`prospectingModels.${p.model}` as MessageKey)}
                  <ArrowUpRight
                    className="size-3.5 shrink-0 text-ink-3"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                </span>
                {!compact && p.messageAngle ? (
                  <span className="line-clamp-2 text-copy-14 text-ink-2">
                    {p.messageAngle[locale]}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (tpl.error)
    return (
      <Panel>
        <EmptyState art="none" title={t('v2.na.error', { code: tpl.error.code })} />
      </Panel>
    );

  return (
    <div className="grid gap-3">
      {trades.length > 2 ? (
        <Segmented
          size="sm"
          label={t('v2.templates.filter')}
          value={trade}
          onChange={setTrade}
          options={trades.map((x) => ({
            value: x,
            label: x === 'all' ? t('v2.templates.all') : x,
          }))}
          className="max-w-full flex-wrap"
        />
      ) : null}
      {items.length === 0 ? (
        <Panel>
          <EmptyState art="list" title={t('v2.templates.empty')} />
        </Panel>
      ) : (
        <ul
          className={cn(
            'grid gap-px overflow-hidden rounded-lg border border-line bg-line',
            !compact && 'sm:grid-cols-2 xl:grid-cols-3',
          )}
        >
          {items.slice(0, compact ? 4 : 60).map((x) => (
            <li key={x.id} className="grid content-between gap-3 bg-surface p-4">
              <div className="grid gap-1">
                <span className="text-label-12 text-ink-3">{x.trade}</span>
                <span className="t-heading-16">{x.title}</span>
                {!compact && x.description ? (
                  <span className="line-clamp-3 text-copy-14 text-ink-2">{x.description}</span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(x.countries ?? []).slice(0, 5).map((c) => (
                  <CountryCode key={c} code={c} />
                ))}
                {x.channel ? <Badge tone="outline">{x.channel}</Badge> : null}
                <Link
                  href={`/missions/new?${new URLSearchParams({
                    name: x.title,
                    objective: x.objective ?? x.title,
                    countries: (x.countries ?? []).join(','),
                  }).toString()}`}
                  className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'ml-auto')}
                >
                  {t('v2.templates.use')}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
