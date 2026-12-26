import type { Metadata } from 'next';
import Link from 'next/link';
import { Check, Minus, Plus } from 'lucide-react';
import { buttonVariants, cn } from '@scoutra/ui';
import { getT } from '@/lib/i18n/server';
import { HeroLedger } from '@/components/marketing/hero-ledger';
import { WhoPicker } from '@/components/marketing/who-picker';
import { Wrap } from '@/components/marketing/frame';
import { formatUsd } from '@/lib/format';
import { CREDIT_PACKS, PLANS, ROLLOVER_SHARE, WRITING_SURCHARGE } from '@/lib/pricing';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return {
    title: { absolute: t('marketing.meta.title') },
    description: t('marketing.meta.description'),
  };
}

export default async function LandingPage() {
  const { t, locale } = await getT();
  const nf = new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-US');
  const money = (v: number) => formatUsd(v, locale);
  const pct = new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-US', {
    style: 'percent',
  }).format(ROLLOVER_SHARE);

  const steps = [
    ['interpret', '10:42:03'],
    ['search', '10:42:11'],
    ['enrich', '10:43:02'],
    ['verify', '10:44:20'],
    ['score', '10:44:51'],
    ['write', '10:45:09'],
  ] as const;
  const bars = [
    ['r1', 30],
    ['r2', 22],
    ['r3', 18],
    ['r4', 14],
    ['r5', 10],
  ] as const;
  const funnel = [
    ['contacted', 41, 310],
    ['replied', 20, 61],
    ['meeting', 48, 29],
    ['won', 62, 18],
  ] as const;
  const rules = ['eu', 'uk', 'us', 'ca', 'br', 'apac', 'africa'] as const;

  const yes = (
    <span className="inline-flex items-center gap-1.5 text-ink">
      <Check className="size-4 text-ok" strokeWidth={2} aria-hidden />
      <span className="sr-only">{t('marketing.pricing.included')}</span>
    </span>
  );
  const no = (
    <span className="inline-flex items-center gap-1.5 text-ink-3">
      <Minus className="size-4" strokeWidth={1.75} aria-hidden />
      {t('marketing.pricing.notIncluded')}
    </span>
  );
  type Cell = React.ReactNode;
  const priceRows: [string, Cell, Cell, Cell][] = [
    [t('marketing.pricing.rows.nl'), yes, yes, yes],
    [t('marketing.pricing.rows.kinds'), yes, yes, yes],
    [t('marketing.pricing.rows.zones'), yes, yes, t('marketing.pricing.licenseZone')],
    [t('marketing.pricing.rows.quality'), yes, yes, yes],
    [t('marketing.pricing.rows.export'), yes, yes, yes],
    [t('marketing.pricing.rows.pipeline'), no, yes, yes],
    [t('marketing.pricing.rows.dashboards'), no, yes, yes],
    [
      t('marketing.pricing.rows.credits'),
      <b key="c1" className="font-semibold tnum">
        {nf.format(PLANS.search.creditsPerMonth)}
      </b>,
      <b key="c2" className="font-semibold tnum">
        {nf.format(PLANS.pipeline.creditsPerMonth)}
      </b>,
      t('marketing.pricing.unlimited'),
    ],
    [
      t('marketing.pricing.rows.users'),
      nf.format(PLANS.search.usersIncluded),
      t('marketing.pricing.usersPipeline', {
        n: PLANS.pipeline.usersIncluded,
        price: money(PLANS.pipeline.extraSeat.priceUsd),
        credits: nf.format(PLANS.pipeline.extraSeat.credits),
      }),
      t('marketing.pricing.usersLicense', {
        n: PLANS.license.usersIncluded,
        price: money(PLANS.license.extraUserUsdPerYear),
      }),
    ],
    [
      t('marketing.pricing.rows.campaigns'),
      nf.format(PLANS.search.concurrentCampaigns),
      nf.format(PLANS.pipeline.concurrentCampaigns),
      t('marketing.pricing.campaignsUnlimited'),
    ],
    [
      t('marketing.pricing.rows.rollover'),
      t('marketing.pricing.rolloverValue', { pct }),
      t('marketing.pricing.rolloverValue', { pct }),
      '—',
    ],
    [
      t('marketing.pricing.rows.hosting'),
      t('marketing.pricing.byScoutra'),
      t('marketing.pricing.byScoutra'),
      t('marketing.pricing.yourServers'),
    ],
  ];
  const plans = [
    {
      id: 'search',
      name: t('marketing.pricing.search'),
      for: t('marketing.pricing.searchFor'),
      amt: money(PLANS.search.priceUsd),
      per: t('marketing.pricing.perMonth'),
      href: '/signup?plan=search',
      cta: t('marketing.pricing.choose', { plan: t('marketing.pricing.search') }),
      hl: false,
    },
    {
      id: 'pipeline',
      name: t('marketing.pricing.pipeline'),
      for: t('marketing.pricing.pipelineFor'),
      amt: money(PLANS.pipeline.priceUsd),
      per: t('marketing.pricing.perMonth'),
      href: '/signup?plan=pipeline',
      cta: t('marketing.pricing.choose', { plan: t('marketing.pricing.pipeline') }),
      hl: true,
    },
    {
      id: 'license',
      name: t('marketing.pricing.license'),
      for: t('marketing.pricing.licenseFor'),
      amt: money(PLANS.license.priceUsdPerYear),
      per: t('marketing.pricing.perYear'),
      href: 'mailto:contact@scoutra.ai',
      cta: t('marketing.pricing.talk'),
      hl: false,
    },
  ];

  const regions = [
    ['africa', ['SN', 'CI', 'MA', 'NG', 'GH', 'CM', 'KE', 'ZA']],
    ['europe', ['FR', 'GB', 'DE', 'ES', 'PT', 'BE', 'NL', 'PL']],
    ['americas', ['US', 'CA', 'MX', 'BR', 'CO', 'CL']],
    ['world', ['AE', 'SA', 'IN', 'AU', 'SG']],
  ] as const;
  const faqs = [1, 2, 3, 4, 5, 6] as const;
  const maxBar = Math.max(...bars.map(([, v]) => v));

  return (
    <>
      {/* Héros : titre élargi, puis le produit lui-même (relevé d'agents, données de démonstration) */}
      <section aria-labelledby="h-hero" className="relative overflow-hidden border-b border-line">
        <Wrap className="pb-16 pt-14 sm:pt-20 lg:pb-24">
          <h1 id="h-hero" className="t-display max-w-[11.5em] text-balance">
            {t('ui.landing.heroTitle')}
          </h1>
          <div className="mt-8 grid gap-8 lg:grid-cols-12 lg:items-end">
            <p className="max-w-[52ch] text-copy-18 text-ink-2 lg:col-span-7">
              {t('marketing.hero.lede')}
            </p>
            <div className="grid gap-3 lg:col-span-5 lg:justify-items-end">
              <div className="flex flex-wrap gap-3">
                <Link href="/signup" className={buttonVariants({ variant: 'primary', size: 'lg' })}>
                  {t('marketing.hero.cta')}
                </Link>
                <a href="#tarifs" className={buttonVariants({ variant: 'secondary', size: 'lg' })}>
                  {t('marketing.hero.ctaSecondary')}
                </a>
              </div>
              <p className="text-label-13 font-normal text-ink-3">{t('marketing.hero.fine')}</p>
            </div>
          </div>
          <div className="mt-12 lg:mt-16">
            <HeroLedger />
          </div>
        </Wrap>
      </section>

      {/* Sources interrogées */}
      <section aria-label={t('marketing.facts.title')} className="border-b border-line bg-canvas">
        <Wrap className="grid gap-2 py-6 text-copy-14 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-8">
          <p className="font-semibold text-ink">{t('marketing.facts.title')}</p>
          <p className="max-w-[90ch] text-ink-2">{t('marketing.facts.body')}</p>
        </Wrap>
      </section>

      {/* Couverture internationale */}
      <section id="couverture" aria-labelledby="h-coverage" className="bg-inverse text-inverse-ink">
        <Wrap className="py-20 lg:py-28">
          <div className="grid gap-6 lg:grid-cols-12">
            <h2 id="h-coverage" className="t-heading-40 text-balance lg:col-span-7">
              {t('ui.landing.coverageTitle')}
            </h2>
            <p className="max-w-[48ch] text-copy-16 text-inverse-2 lg:col-span-5 lg:pt-2">
              {t('ui.landing.coverageLede')}
            </p>
          </div>
          <ul className="mt-14 grid border-t border-inverse-line sm:grid-cols-2 lg:grid-cols-4">
            {regions.map(([id, codes], i) => (
              <li
                key={id}
                className={cn(
                  'grid content-start gap-4 border-b border-inverse-line py-7 sm:px-6 lg:border-b-0',
                  i > 0 && 'lg:border-l',
                  i % 2 === 1 && 'sm:border-l lg:border-l',
                  'sm:first:pl-0 lg:first:pl-0',
                )}
              >
                <h3 className="text-[19px] font-semibold leading-6 [font-stretch:110%]">
                  {t(`ui.landing.regions.${id}.name`)}
                </h3>
                <p className="text-copy-14 text-inverse-2">{t(`ui.landing.regions.${id}.body`)}</p>
                <p className="flex flex-wrap gap-1.5">
                  {codes.map((c) => (
                    <abbr
                      key={c}
                      className="rounded-xs bg-white/[0.07] px-1.5 text-[11.5px] font-semibold leading-5 text-inverse-ink no-underline"
                    >
                      {c}
                    </abbr>
                  ))}
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-8 max-w-[80ch] text-label-13 font-normal text-inverse-2">
            {t('ui.landing.coverageFoot')}
          </p>
        </Wrap>
      </section>

      {/* Pour qui */}
      <section id="pour-qui" aria-labelledby="h-who" className="border-b border-line">
        <Wrap className="py-20 lg:py-28">
          <div className="mb-12 grid gap-6 lg:grid-cols-12">
            <h2 id="h-who" className="t-heading-40 text-balance lg:col-span-7">
              {t('marketing.who.title')}
            </h2>
            <p className="max-w-[48ch] text-copy-16 text-ink-2 lg:col-span-5 lg:pt-2">
              {t('marketing.who.lede')}
            </p>
          </div>
          <WhoPicker />
          <p className="mt-8 max-w-[80ch] text-label-13 font-normal text-ink-3">
            {t('marketing.who.foot')}
          </p>
        </Wrap>
      </section>

      {/* Fonctionnement : les six agents, une vraie séquence */}
      <section
        id="fonctionnement"
        aria-labelledby="h-how"
        className="border-b border-line bg-canvas"
      >
        <Wrap className="grid gap-12 py-20 lg:grid-cols-12 lg:py-28">
          <div className="lg:col-span-5">
            <div className="lg:sticky lg:top-28">
              <h2 id="h-how" className="t-heading-40 text-balance">
                {t('marketing.how.title')}
              </h2>
              <p className="mt-5 max-w-[46ch] text-copy-16 text-ink-2">{t('marketing.how.lede')}</p>
              <p className="mt-6 text-label-13 font-normal text-ink-3">{t('marketing.how.note')}</p>
            </div>
          </div>
          <ol className="relative grid gap-3 lg:col-span-7">
            <span
              aria-hidden
              className="absolute bottom-8 left-[19px] top-8 w-0 border-l border-dashed border-line-strong"
            />
            {steps.map(([key, time], i) => (
              <li key={key} className="relative grid grid-cols-[40px_minmax(0,1fr)] gap-4">
                <span className="relative z-10 grid size-10 place-items-center rounded-full border border-line-strong bg-surface text-label-13 font-semibold tnum">
                  {i + 1}
                </span>
                <div className="rounded-xl border border-line bg-surface p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="t-heading-16">{t(`marketing.how.steps.${key}.title`)}</h3>
                    <time className="text-label-12 font-normal text-ink-3 tnum">{time}</time>
                  </div>
                  <p className="mt-1.5 text-copy-14 text-ink-2">
                    {t(`marketing.how.steps.${key}.body`)}
                  </p>
                  <p className="mt-4 border-l-2 border-accent pl-3 text-label-13 font-normal leading-5 text-ink">
                    {t(`marketing.how.steps.${key}.out`)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </Wrap>
      </section>

      {/* Preuve : un score vérifiable et le premier message */}
      <section aria-labelledby="h-score" className="border-b border-line">
        <Wrap className="py-20 lg:py-28">
          <div className="mb-12 grid gap-6 lg:grid-cols-12">
            <h2 id="h-score" className="t-heading-40 text-balance lg:col-span-7">
              {t('marketing.score.title')}
            </h2>
            <p className="max-w-[48ch] text-copy-16 text-ink-2 lg:col-span-5 lg:pt-2">
              {t('marketing.score.lede')}
            </p>
          </div>
          <div className="grid overflow-hidden rounded-xl border border-line lg:grid-cols-2">
            <div className="grid content-start gap-6 bg-surface p-6 sm:p-8">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-label-12 font-normal text-ink-3">
                    {t('marketing.score.card')}
                  </p>
                  <p className="mt-1 t-heading-20">{t('marketing.score.person')}</p>
                  <p className="text-copy-14 text-ink-2">{t('marketing.score.role')}</p>
                </div>
                <p className="text-right">
                  <span className="t-heading-40 tnum">94</span>
                  <span className="block text-label-12 font-normal text-ink-3">/ 100</span>
                </p>
              </div>
              <table className="w-full text-left">
                <caption className="sr-only">{t('marketing.score.tableCaption')}</caption>
                <thead>
                  <tr className="text-label-12 text-ink-3">
                    <th className="pb-2 font-normal">{t('marketing.score.colCriterion')}</th>
                    <th className="pb-2 text-right font-normal">
                      {t('marketing.score.colPoints')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bars.map(([k, v]) => (
                    <tr key={k} className="border-t border-line">
                      <td className="py-3 pr-4">
                        <span className="block text-label-13 font-normal text-ink">
                          {t(`marketing.score.${k}`)}
                        </span>
                        <span className="mt-2 block h-1.5 rounded-full bg-sunken" aria-hidden>
                          <span
                            className="block h-full rounded-full bg-accent"
                            style={{ width: `${(v / maxBar) * 100}%` }}
                          />
                        </span>
                      </td>
                      <td className="py-3 text-right text-label-14 font-semibold tnum">+{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-label-12 font-normal text-ink-3">{t('marketing.score.source')}</p>
            </div>
            <div className="grid content-start gap-4 border-t border-line bg-canvas p-6 sm:p-8 lg:border-l lg:border-t-0">
              <p className="text-label-13 text-ink-2">{t('marketing.score.messageTitle')}</p>
              <div className="rounded-lg border border-line bg-surface p-5 text-copy-14 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                <p className="font-semibold text-ink">{t('marketing.score.subject')}</p>
                <div className="mt-4 grid gap-3 text-ink-2">
                  <p>{t('marketing.score.greeting')}</p>
                  <p>{t('marketing.score.body')}</p>
                  <p>{t('marketing.score.ask')}</p>
                </div>
              </div>
              <p className="flex items-center gap-2 text-label-13 font-normal text-ok">
                <Check className="size-4" strokeWidth={2} aria-hidden />
                {t('marketing.score.confirmed')}
              </p>
            </div>
          </div>
        </Wrap>
      </section>

      {/* Suivi jusqu'à la vente */}
      <section id="pipeline" aria-labelledby="h-pipe" className="border-b border-line bg-canvas">
        <Wrap className="py-20 lg:py-28">
          <div className="mb-12 grid gap-6 lg:grid-cols-12">
            <h2 id="h-pipe" className="t-heading-40 text-balance lg:col-span-7">
              {t('marketing.pipeline.title')}
            </h2>
            <p className="max-w-[48ch] text-copy-16 text-ink-2 lg:col-span-5 lg:pt-2">
              {t('marketing.pipeline.lede')}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-6 sm:p-8">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <p className="t-heading-20">{t('marketing.pipeline.funnelTitle')}</p>
              <p className="text-label-12 font-normal text-ink-3">
                {t('marketing.pipeline.funnelSub')} · {t('marketing.hero.demo')}
              </p>
            </div>
            <ol className="mt-8 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
              {funnel.map(([k, rate, n]) => (
                <li key={k} className="grid gap-3 bg-surface p-5">
                  <p className="text-label-13 text-ink-2">{t(`marketing.pipeline.${k}`)}</p>
                  <p className="t-figure">{nf.format(n)}</p>
                  <p className="flex items-center gap-2 text-label-12 font-normal text-ink-3">
                    <span className="h-1 w-16 rounded-full bg-sunken" aria-hidden>
                      <span
                        className="block h-full rounded-full bg-ink"
                        style={{ width: `${rate}%` }}
                      />
                    </span>
                    <span className="tnum">{rate} %</span>
                  </p>
                </li>
              ))}
            </ol>
            <p className="mt-6 max-w-[70ch] text-copy-14 text-ink-2">
              {t('marketing.pipeline.insight')}
            </p>
          </div>
        </Wrap>
      </section>

      {/* Conformité */}
      <section id="conformite" aria-labelledby="h-comp" className="border-b border-line">
        <Wrap className="py-20 lg:py-28">
          <div className="mb-12 grid gap-6 lg:grid-cols-12">
            <h2 id="h-comp" className="t-heading-40 text-balance lg:col-span-7">
              {t('marketing.compliance.title')}
            </h2>
            <p className="max-w-[48ch] text-copy-16 text-ink-2 lg:col-span-5 lg:pt-2">
              {t('marketing.compliance.lede')}
            </p>
          </div>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[720px] text-left text-copy-14">
              <thead className="bg-canvas">
                <tr className="text-label-13 text-ink-2">
                  <th className="px-5 py-3 font-medium">{t('marketing.compliance.colZone')}</th>
                  <th className="px-5 py-3 font-medium">
                    {t('marketing.compliance.colCompanies')}
                  </th>
                  <th className="px-5 py-3 font-medium">{t('marketing.compliance.colPeople')}</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r} className="border-t border-line align-top">
                    <td className="px-5 py-4">
                      <span className="block font-semibold text-ink">
                        {t(`marketing.compliance.${r}`)}
                      </span>
                      <span className="text-label-12 font-normal text-ink-3">
                        {t(`marketing.compliance.${r}Law`)}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-ink-2">{t(`marketing.compliance.${r}B`)}</td>
                    <td className="px-5 py-4 text-ink-2">{t(`marketing.compliance.${r}C`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-6 max-w-[90ch] text-label-13 font-normal text-ink-3">
            {t('marketing.compliance.foot')}
          </p>
        </Wrap>
      </section>

      {/* Tarifs */}
      <section id="tarifs" aria-labelledby="h-price" className="border-b border-line bg-canvas">
        <Wrap className="py-20 lg:py-28">
          <div className="mb-12 grid gap-6 lg:grid-cols-12">
            <h2 id="h-price" className="t-heading-40 text-balance lg:col-span-7">
              {t('marketing.pricing.title')}
            </h2>
            <p className="max-w-[48ch] text-copy-16 text-ink-2 lg:col-span-5 lg:pt-2">
              {t('marketing.pricing.lede')}
            </p>
          </div>
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full min-w-[860px] table-fixed text-left text-copy-14">
              <caption className="sr-only">{t('marketing.pricing.caption')}</caption>
              <thead>
                <tr className="align-top">
                  <th scope="col" className="w-[28%] p-6 text-label-13 font-normal text-ink-3">
                    {t('marketing.pricing.feature')}
                  </th>
                  {plans.map((p) => (
                    <th
                      key={p.id}
                      scope="col"
                      className={cn(
                        'relative border-l border-line p-6 font-normal',
                        p.hl && 'bg-accent-soft/50',
                      )}
                    >
                      {p.hl ? (
                        <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-accent" />
                      ) : null}
                      <span className="block t-heading-20">{p.name}</span>
                      <span className="mt-1 block min-h-10 text-label-13 font-normal text-ink-2">
                        {p.for}
                      </span>
                      <span className="mt-4 block">
                        <span className="text-[34px] font-semibold leading-9 tracking-[-0.03em] [font-stretch:112%]">
                          {p.amt}
                        </span>
                        <span className="ml-1.5 text-label-13 font-normal text-ink-3">{p.per}</span>
                      </span>
                      <Link
                        href={p.href}
                        className={cn(
                          buttonVariants({ variant: p.hl ? 'primary' : 'secondary', size: 'lg' }),
                          'mt-5 w-full',
                        )}
                      >
                        {p.cta}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {priceRows.map(([label, a, b, c]) => (
                  <tr key={label} className="border-t border-line">
                    <th scope="row" className="px-6 py-3.5 font-normal text-ink-2">
                      {label}
                    </th>
                    <td className="border-l border-line px-6 py-3.5">{a}</td>
                    <td className="border-l border-line bg-accent-soft/50 px-6 py-3.5">{b}</td>
                    <td className="border-l border-line px-6 py-3.5">{c}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-10 grid gap-8 border-t border-line pt-8 md:grid-cols-3">
            <div>
              <h3 className="t-heading-16">{t('marketing.pricing.packsTitle')}</h3>
              <p className="mt-1 text-copy-14 text-ink-2">{t('marketing.pricing.packsBody')}</p>
              <ul className="mt-3 grid gap-1.5 text-copy-14">
                {CREDIT_PACKS.map((pk) => (
                  <li key={pk.credits} className="flex justify-between border-b border-line pb-1.5">
                    <span>{t('marketing.pricing.pack', { credits: nf.format(pk.credits) })}</span>
                    <b className="font-semibold tnum">{money(pk.priceUsd)}</b>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="t-heading-16">{t('marketing.pricing.optionsTitle')}</h3>
              <p className="mt-1 text-copy-14 text-ink-2">
                {t('marketing.pricing.optionsBody', {
                  careful: WRITING_SURCHARGE.careful,
                  premium: WRITING_SURCHARGE.premium,
                })}
              </p>
            </div>
            <div>
              <h3 className="t-heading-16">{t('marketing.pricing.paymentTitle')}</h3>
              <p className="mt-1 text-copy-14 text-ink-2">{t('marketing.pricing.paymentBody')}</p>
              <p className="mt-3 text-label-12 font-normal text-ink-3">
                {t('marketing.pricing.note')}
              </p>
            </div>
          </div>
        </Wrap>
      </section>

      {/* FAQ (sans JavaScript) */}
      <section id="faq" aria-labelledby="h-faq" className="border-b border-line">
        <Wrap className="grid gap-10 py-20 lg:grid-cols-12 lg:py-28">
          <h2 id="h-faq" className="t-heading-40 lg:col-span-4">
            {t('marketing.faq.title')}
          </h2>
          <div className="border-t border-line lg:col-span-8">
            {faqs.map((n) => (
              <details key={n} className="group border-b border-line">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-6 py-4 text-[17px] font-medium leading-6 [font-stretch:104%] [&::-webkit-details-marker]:hidden">
                  {t(`marketing.faq.q${n}`)}
                  <Plus
                    className="size-5 shrink-0 text-ink-3 transition-transform duration-200 group-open:rotate-45"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                </summary>
                <p className="max-w-[68ch] pb-6 text-copy-16 text-ink-2">
                  {t(`marketing.faq.a${n}`)}
                </p>
              </details>
            ))}
          </div>
        </Wrap>
      </section>

      {/* Appel final */}
      <section aria-labelledby="h-final" className="bg-inverse text-inverse-ink">
        <Wrap className="grid gap-8 py-20 lg:grid-cols-12 lg:items-end lg:py-24">
          <h2 id="h-final" className="t-heading-40 text-balance lg:col-span-8">
            {t('ui.landing.finalTitle')}
          </h2>
          <div className="grid gap-3 lg:col-span-4 lg:justify-items-end">
            <Link href="/signup" className={buttonVariants({ variant: 'primary', size: 'lg' })}>
              {t('marketing.hero.cta')}
            </Link>
            <p className="text-label-13 font-normal text-inverse-2">{t('marketing.hero.fine')}</p>
          </div>
        </Wrap>
      </section>
    </>
  );
}
