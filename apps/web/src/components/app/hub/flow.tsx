'use client';
import * as React from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { Panel, cn } from '@scoutra/ui';
import { HUB, INBOUND_EVENT, type HubCatalog } from '@/lib/hub-api';
import { useLocale, useT } from '@/lib/i18n/client';
import { V2, useV2, type Webhook } from '@/lib/v2-api';
import { usePerm } from '../app-provider';
import { Gate } from '../v2/shared';
import { AccessNotice, useEventLabel } from './shared';

/** Hauteur d'une ligne du schéma (nœud + écart) : les tracés se calculent sans mesurer le DOM. */
const ROW = 60;

interface Node {
  id: string;
  label: string;
  href?: string;
  events: string[];
}

export function FlowView() {
  const t = useT();
  const locale = useLocale();
  const { can } = usePerm();
  const label = useEventLabel();
  const hub = useV2<HubCatalog>(HUB.connectors);
  const hooks = useV2<{ items: Webhook[] }>(can('integration:manage') ? V2.webhooks : null);
  const [active, setActive] = React.useState<string | null>(null);

  const connected = (hub.data?.items ?? []).filter((c) => c.connection);
  const inbound: Node[] = connected
    .filter((c) => c.capabilities.includes('trigger_in') && INBOUND_EVENT[c.id])
    .map((c) => ({
      id: `in:${c.id}`,
      label: c.name,
      href: `/integrations/${c.id}`,
      events: [INBOUND_EVENT[c.id]!],
    }));
  const outbound: Node[] = [
    ...connected
      .filter((c) => (c.connection!.events?.length ?? 0) > 0)
      .map((c) => ({
        id: `out:${c.id}`,
        label: c.name,
        href: `/integrations/${c.id}`,
        events: c.connection!.events ?? [],
      })),
    ...(hooks.data?.items ?? [])
      .filter((w) => w.enabled)
      .map((w, i) => ({
        id: `hook:${w.id}`,
        label: w.description || `${t('hub.flows.webhooks')} ${i + 1}`,
        href: '/settings/developers#webhooks',
        events: w.events,
      })),
  ];
  const order = [
    'prospect.delivered',
    'prospect.stage_changed',
    'message.replied',
    'meeting.booked',
  ];
  const used = new Set([...inbound, ...outbound].flatMap((n) => n.events));
  const events = [...order, ...[...used].filter((e) => !order.includes(e))];

  const lit = (nodeId: string, event: string) =>
    !active || active === nodeId || active === `ev:${event}`;
  const height = Math.max(events.length, inbound.length, outbound.length) * ROW;
  const y = (i: number) => i * ROW + 24;
  const join = (names: string[]) =>
    new Intl.ListFormat(locale === 'fr' ? 'fr-FR' : 'en-US').format(names);

  const wires = (nodes: Node[], side: 'in' | 'out') => (
    <svg
      aria-hidden
      className="h-full w-full"
      viewBox={`0 0 100 ${height}`}
      preserveAspectRatio="none"
    >
      {nodes.flatMap((n, i) =>
        n.events.map((e) => {
          const j = events.indexOf(e);
          const [a, b] = side === 'in' ? [y(i), y(j)] : [y(j), y(i)];
          return (
            <motion.path
              key={`${n.id}-${e}`}
              d={`M0 ${a} C50 ${a} 50 ${b} 100 ${b}`}
              fill="none"
              vectorEffect="non-scaling-stroke"
              strokeWidth={1.75}
              strokeDasharray="4 4"
              strokeLinecap="round"
              className={lit(n.id, e) ? 'stroke-accent' : 'stroke-line-strong'}
              initial={{ opacity: 0 }}
              animate={{ opacity: lit(n.id, e) ? 1 : 0.45 }}
              transition={{ duration: 0.24 }}
            />
          );
        }),
      )}
    </svg>
  );

  const box =
    'flex h-12 w-full items-center gap-2 rounded-md border bg-surface px-3 text-left text-label-13';
  const column = (title: string, nodes: Node[], empty: string) => (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3">
      <h3 className="text-label-13 text-ink-3">{title}</h3>
      {nodes.length === 0 ? (
        <p className="rounded-md border border-dashed border-line-strong px-3 py-3 text-label-13 font-normal text-ink-3">
          {empty}
        </p>
      ) : (
        <ul>
          {nodes.map((n) => (
            <li key={n.id} style={{ height: ROW }}>
              <Link
                href={n.href!}
                onMouseEnter={() => setActive(n.id)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(n.id)}
                onBlur={() => setActive(null)}
                className={cn(box, 'border-line-strong font-semibold hover:border-ink-3')}
              >
                <span className="min-w-0 truncate">{n.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="grid gap-4">
      <AccessNotice />
      <p className="max-w-[72ch] text-copy-14 text-ink-2">{t('hub.flows.lede')}</p>
      <Gate
        loading={hub.loading || hooks.loading}
        error={hub.error}
        unavailable={hub.unavailable}
        reload={hub.reload}
      >
        {can('integration:manage') ? null : (
          <p className="text-copy-14 text-ink-3">{t('hub.flows.restricted')}</p>
        )}
        <Panel aria-label={t('hub.flows.diagram')} className="p-4 max-md:hidden">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(40px,0.6fr)_minmax(0,1fr)_minmax(40px,0.6fr)_minmax(0,1fr)]">
            {column(t('hub.flows.inbound'), inbound, t('hub.flows.noInbound'))}
            <div className="pt-7" style={{ height: height + 28 }}>
              {wires(inbound, 'in')}
            </div>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3">
              <h3 className="text-label-13 text-ink-3">{t('hub.flows.events')}</h3>
              <ul>
                {events.map((e) => (
                  <li key={e} style={{ height: ROW }}>
                    <button
                      type="button"
                      aria-pressed={active === `ev:${e}`}
                      onClick={() => setActive((a) => (a === `ev:${e}` ? null : `ev:${e}`))}
                      onKeyDown={(ev) => ev.key === 'Escape' && setActive(null)}
                      className={cn(
                        box,
                        active === `ev:${e}` ? 'border-ink' : 'border-line',
                        'bg-canvas',
                      )}
                    >
                      <span className="size-2 shrink-0 rounded-full bg-accent" aria-hidden />
                      <span className="truncate">{label(e)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="pt-7" style={{ height: height + 28 }}>
              {wires(outbound, 'out')}
            </div>
            {column(t('hub.flows.outbound'), outbound, t('hub.flows.noOutbound'))}
          </div>
        </Panel>
        <Panel aria-labelledby="h-flow-text">
          <h2 id="h-flow-text" className="border-b border-line px-4 py-3 t-heading-16">
            {t('hub.flows.text')}
          </h2>
          <ul className="divide-y divide-line">
            {events.map((e) => {
              const to = outbound.filter((n) => n.events.includes(e)).map((n) => n.label);
              const from = inbound.filter((n) => n.events.includes(e)).map((n) => n.label);
              return (
                <li
                  key={e}
                  className="grid gap-0.5 px-4 py-3 text-copy-14 sm:grid-cols-[220px_1fr]"
                >
                  <span className="font-medium">{label(e)}</span>
                  <span className="text-ink-2">
                    {[
                      from.length ? t('hub.flows.from', { list: join(from) }) : null,
                      to.length ? t('hub.flows.to', { list: join(to) }) : t('hub.flows.nowhere'),
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                </li>
              );
            })}
          </ul>
        </Panel>
      </Gate>
    </div>
  );
}
