'use client';
import * as React from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { Button, EmptyState, Input, Panel, cn, toast } from '@scoutra/ui';
import { CATEGORIES, HUB, type AuthType, type HubCatalog, type HubCategory } from '@/lib/hub-api';
import { useT } from '@/lib/i18n/client';
import type { MessageKey } from '@scoutra/i18n';
import { V2, useV2, type Mailbox } from '@/lib/v2-api';
import { Gate } from '../v2/shared';
import { Excluded } from './excluded';
import { Mailboxes } from './mailboxes';
import { AccessNotice, CategoryTag, StateStatus, stateOf, type HubState } from './shared';

interface Entry {
  id: string;
  name: string;
  category: HubCategory;
  access: AuthType;
  state: HubState | null;
  href: string;
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function HubCatalogView() {
  const t = useT();
  const hub = useV2<HubCatalog>(HUB.connectors);
  const boxes = useV2<{ items: Mailbox[]; providers?: string[] }>(V2.mailboxes);
  const [q, setQ] = React.useState('');
  const [cat, setCat] = React.useState<HubCategory | 'all'>('all');

  // Retour de l'écran de consentement : /integrations?connector=connected|refused|error
  React.useEffect(() => {
    const v = new URLSearchParams(window.location.search).get('connector');
    if (v === 'connected' || v === 'refused' || v === 'error') {
      toast(t(`hub.connect.returned.${v}`));
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [t]);

  const mailState = (provider: 'google' | 'microsoft'): HubState => {
    const b = boxes.data?.items.find((x) => x.provider === provider);
    if (b) return b.status;
    return boxes.data?.providers?.includes(provider) ? 'none' : 'platform';
  };
  const entries: Entry[] = [
    ...(hub.data?.items ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      category: c.category,
      access: c.auth,
      // Zapier, Make et n8n passent par l'API publique : pas de « connexion » à afficher.
      state: c.auth === 'public_api' ? null : stateOf(c),
      href: `/integrations/${encodeURIComponent(c.id)}`,
    })),
    ...(boxes.data
      ? (
          [
            ['gmail', 'Gmail', 'google'],
            ['outlook', 'Outlook', 'microsoft'],
          ] as const
        ).map(([id, name, provider]) => ({
          id,
          name,
          category: 'email' as const,
          access: 'oauth2' as const,
          state: mailState(provider),
          href: '#boites',
        }))
      : []),
    ...(
      [
        ['api', 'API v1', 'keys', 'api_key'],
        ['webhooks', 'Webhooks', 'webhooks', 'webhook_entrant'],
        ['mcp', 'MCP', 'mcp', 'api_key'],
      ] as const
    ).map(([id, name, hash, access]) => ({
      id,
      name,
      category: 'developers' as const,
      access,
      state: null,
      href: `/settings/developers#${hash}`,
    })),
  ];
  const needle = fold(q.trim());
  const shown = entries.filter(
    (e) =>
      (cat === 'all' || e.category === cat) &&
      (!needle ||
        fold(
          `${e.name} ${t(`hub.tools.${e.id}.body` as MessageKey)} ${t(`hub.categories.${e.category}`)}`,
        ).includes(needle)),
  );
  const present = CATEGORIES.filter((c) => entries.some((e) => e.category === c));

  return (
    <div className="grid gap-6">
      <AccessNotice />
      <Gate
        loading={hub.loading}
        error={hub.error}
        unavailable={hub.unavailable}
        reload={hub.reload}
        rows={6}
      >
        <div className="grid gap-4">
          <div className="grid gap-3">
            <div className="relative max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3"
                strokeWidth={1.75}
                aria-hidden
              />
              <Input
                type="search"
                className="pl-9 max-sm:h-11"
                aria-label={t('hub.search')}
                placeholder={t('hub.searchPh')}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <div
              role="group"
              aria-label={t('hub.filters')}
              className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
            >
              {(['all', ...present] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={cat === c}
                  onClick={() => setCat(c)}
                  className={cn(
                    'h-8 shrink-0 rounded-md border px-3 text-label-13 max-sm:h-11',
                    cat === c
                      ? 'border-ink bg-ink text-surface'
                      : 'border-line-strong bg-surface text-ink-2 hover:text-ink',
                  )}
                >
                  {c === 'all' ? t('hub.all') : t(`hub.categories.${c}`)}
                </button>
              ))}
            </div>
            <p role="status" className="text-label-12 font-normal text-ink-3">
              {t('hub.results', { n: shown.length })}
            </p>
          </div>
          {shown.length === 0 ? (
            <Panel>
              <EmptyState
                art="search"
                title={t('hub.noResult')}
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setQ('');
                      setCat('all');
                    }}
                  >
                    {t('hub.clear')}
                  </Button>
                }
              >
                {t('hub.noResultBody')}
              </EmptyState>
            </Panel>
          ) : (
            present
              .filter((c) => shown.some((e) => e.category === c))
              .map((c) => (
                <section key={c} aria-labelledby={`h-cat-${c}`} className="grid gap-2">
                  <h2 id={`h-cat-${c}`} className="t-heading-16">
                    {t(`hub.categories.${c}`)}
                  </h2>
                  <ul className="grid overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-2 2xl:grid-cols-3">
                    {shown
                      .filter((e) => e.category === c)
                      .map((e) => (
                        <Card key={e.id} entry={e} />
                      ))}
                  </ul>
                </section>
              ))
          )}
          <p className="text-label-12 font-normal text-ink-3">{t('hub.costNote')}</p>
        </div>
      </Gate>
      <Mailboxes boxes={boxes} />
      <Excluded />
    </div>
  );
}

/** Carte d'un outil : toute la surface mène à la fiche (un seul lien). */
function Card({ entry: e }: { entry: Entry }) {
  const t = useT();
  return (
    <li className="relative -mb-px -mr-px grid content-between gap-4 border-b border-r border-line p-4 hover:bg-canvas">
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[17px] font-semibold leading-6 [font-stretch:115%]">
            <Link
              href={e.href}
              className="rounded-sm after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent-text"
            >
              {e.name}
            </Link>
          </h3>
          <CategoryTag category={e.category} />
        </div>
        <p className="text-copy-14 text-ink-2">{t(`hub.tools.${e.id}.body` as MessageKey)}</p>
      </div>
      <div className="grid gap-2">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-label-12 font-normal">
          <dt className="text-ink-3">{t('hub.access')}</dt>
          <dd>{t(`hub.auth.${e.access}`)}</dd>
          <dt className="text-ink-3">{t('hub.cost')}</dt>
          <dd>{t(`hub.tools.${e.id}.cost` as MessageKey)}</dd>
        </dl>
        {e.state ? (
          <p>
            <StateStatus state={e.state} />
          </p>
        ) : null}
      </div>
    </li>
  );
}
