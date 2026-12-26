'use client';
import Link from 'next/link';
import { buttonVariants, cn } from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { PLANS } from '@/lib/pricing';

const ORDER = ['free', 'search', 'pipeline', 'apiScale', 'apiVolume', 'license'] as const;
type Id = (typeof ORDER)[number];

/** Les six offres (source unique : lib/pricing.ts), pour la landing et la facturation. */
export function PlansTable({
  current,
  links = true,
}: {
  current?: string | null;
  links?: boolean;
}) {
  const t = useT();
  const fmt = useFormat();
  const price = (id: Id) =>
    id === 'license' ? fmt.money(PLANS.license.priceUsdPerYear) : fmt.money(PLANS[id].priceUsd);
  const per = (id: Id) => (id === 'license' ? t('v2.plans.perYear') : t('v2.plans.perMonth'));
  const credits = (id: Id) =>
    id === 'license'
      ? t('v2.plans.unlimited')
      : t('v2.plans.credits', { n: fmt.n(PLANS[id].creditsPerMonth) });
  const rpm = (id: Id) =>
    id === 'apiScale' || id === 'apiVolume'
      ? t('v2.plans.rpm', { n: fmt.n(PLANS[id].requestsPerMinute) })
      : null;
  const href = (id: Id) => (id === 'license' ? 'mailto:contact@scoutra.ai' : `/signup?plan=${id}`);
  const cta = (id: Id) =>
    id === 'free'
      ? t('v2.plans.start')
      : id === 'license'
        ? t('v2.plans.talk')
        : `${t('v2.plans.choose')} ${t(`v2.plans.names.${id}`)}`;
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
      <table className="w-full min-w-[1080px] table-fixed text-left text-copy-14">
        <caption className="sr-only">{t('v2.plans.caption')}</caption>
        <thead>
          <tr className="align-top">
            {ORDER.map((id, i) => {
              const hl = id === 'pipeline';
              return (
                <th
                  key={id}
                  scope="col"
                  className={cn(
                    'relative p-5 font-normal',
                    i > 0 && 'border-l border-line',
                    hl && 'bg-accent-soft/50',
                  )}
                >
                  {hl ? (
                    <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-accent" />
                  ) : null}
                  <span className="block t-heading-16">{t(`v2.plans.names.${id}`)}</span>
                  <span className="mt-1 block min-h-[60px] text-label-13 font-normal text-ink-2">
                    {t(`v2.plans.for.${id}`)}
                  </span>
                  <span className="mt-3 block">
                    <span className="text-[28px] font-semibold leading-8 tracking-[-0.03em] [font-stretch:112%] tnum">
                      {price(id)}
                    </span>
                    <span className="block text-label-12 font-normal text-ink-3">{per(id)}</span>
                  </span>
                  {current === id ? (
                    <span className="mt-4 inline-flex h-6 items-center rounded-xs bg-ink px-1.5 text-label-12 text-surface">
                      {t('v2.plans.current')}
                    </span>
                  ) : links ? (
                    <Link
                      href={href(id)}
                      className={cn(
                        buttonVariants({ variant: hl ? 'primary' : 'secondary' }),
                        'mt-4 w-full whitespace-normal text-center',
                      )}
                    >
                      {cta(id)}
                    </Link>
                  ) : null}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          <tr className="border-t border-line align-top">
            {ORDER.map((id, i) => (
              <td
                key={id}
                className={cn(
                  'px-5 py-3 font-semibold tnum',
                  i > 0 && 'border-l border-line',
                  id === 'pipeline' && 'bg-accent-soft/50',
                )}
              >
                {credits(id)}
              </td>
            ))}
          </tr>
          <tr className="border-t border-line align-top">
            {ORDER.map((id, i) => (
              <td
                key={id}
                className={cn(
                  'px-5 py-3 text-ink-2',
                  i > 0 && 'border-l border-line',
                  id === 'pipeline' && 'bg-accent-soft/50',
                )}
              >
                {t('v2.plans.users', { n: PLANS[id].usersIncluded })}
                {rpm(id) ? <span className="block">{rpm(id)}</span> : null}
              </td>
            ))}
          </tr>
          <tr className="border-t border-line align-top">
            {ORDER.map((id, i) => (
              <td
                key={id}
                className={cn(
                  'px-5 py-3 text-ink-2',
                  i > 0 && 'border-l border-line',
                  id === 'pipeline' && 'bg-accent-soft/50',
                )}
              >
                {t(`v2.plans.features.${id}`)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
