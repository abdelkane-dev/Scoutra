import type { Metadata } from 'next';
import Link from 'next/link';
import { Check, Plus } from 'lucide-react';
import { buttonVariants, cn } from '@scoutra/ui';
import { getT } from '@/lib/i18n/server';
import { HeroToday } from '@/components/marketing/hero-today';
import { ProfilePicker } from '@/components/marketing/profile-picker';
import { PlansTable } from '@/components/marketing/plans-table';
import { Wrap } from '@/components/marketing/frame';
import { formatUsd } from '@/lib/format';
import { CREDIT_PACKS, WRITING_SURCHARGE } from '@/lib/pricing';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return {
    title: { absolute: t('v2.landing.metaTitle') },
    description: t('v2.landing.metaDescription'),
  };
}

const CODE = `curl https://app.scoutra.ai/api/public/v1/index/search \\
  -H "Authorization: Bearer $SCOUTRA_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{ "country": "SN", "q": "restaurants", "noWebsite": true }'

{
  "total": 679,
  "items": [{ "name": "…", "city": "Dakar", "countryCode": "SN",
              "source": "overture", "license": "CDLA-Permissive-2.0" }],
  "next_cursor": "c_…"
}`;

export default async function LandingPage() {
  const { t, locale } = await getT();
  const nf = new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-US');
  const money = (v: number) => formatUsd(v, locale);

  const bars = [
    ['r1', 30],
    ['r2', 22],
    ['r3', 18],
    ['r4', 14],
    ['r5', 10],
  ] as const;
  const rules = ['eu', 'uk', 'us', 'ca', 'br', 'apac', 'africa'] as const;
  const regions = [
    ['africa', ['SN', 'CI', 'MA', 'NG', 'GH', 'CM', 'KE', 'ZA']],
    ['europe', ['FR', 'GB', 'DE', 'ES', 'PT', 'BE', 'NL', 'PL']],
    ['americas', ['US', 'CA', 'MX', 'BR', 'CO', 'CL']],
    ['world', ['AE', 'SA', 'IN', 'AU', 'SG']],
  ] as const;
  const faqs = [1, 2, 3, 4, 5, 6] as const;
  const maxBar = Math.max(...bars.map(([, v]) => v));
  const pillars = ['missions', 'everywhere', 'open'] as const;
  const steps = ['say', 'preview', 'run', 'morning', 'follow'] as const;
  const dev = ['api', 'webhooks', 'n8n', 'mcp'] as const;

  return (
    <>
      {/* Héros : la promesse, puis le produit lui-même (mission et file du matin, démonstration) */}
      <section aria-labelledby="h-hero" className="relative overflow-hidden border-b border-line">
        <Wrap className="pb-16 pt-14 sm:pt-20 lg:pb-24">
          <h1 id="h-hero" className="t-display max-w-[13em] text-balance">
            {t('v2.landing.heroTitle')}
          </h1>
          <div className="mt-8 grid gap-8 lg:grid-cols-12 lg:items-end">
            <p className="max-w-[46ch] text-copy-18 text-ink-2 lg:col-span-7 lg:text-[20px] lg:leading-[30px]">
              {t('v2.landing.heroLede')}
            </p>
            <div className="grid gap-3 lg:col-span-5 lg:justify-items-end">
              <div className="flex flex-wrap gap-3">
                <Link href="/signup" className={buttonVariants({ variant: 'primary', size: 'lg' })}>
                  {t('v2.landing.cta')}
                </Link>
                <a
                  href="#missions"
                  className={buttonVariants({ variant: 'secondary', size: 'lg' })}
                >
                  {t('v2.landing.ctaSecondary')}
                </a>
              </div>
              <p className="text-label-13 font-normal text-ink-3">{t('v2.landing.fine')}</p>
            </div>
          </div>
          <div className="mt-12 lg:mt-16">
            <HeroToday />
          </div>
        </Wrap>
      </section>

      {/* Trois piliers : un registre, pas trois cartes */}
      <section aria-labelledby="h-pillars" className="border-b border-line">
        <Wrap className="py-20 lg:py-28">
          <h2 id="h-pillars" className="t-heading-40 max-w-[18em] text-balance">
            {t('v2.landing.pillarsTitle')}
          </h2>
          <div className="mt-12 border-t border-ink">
            {pillars.map((p) => (
              <div
                key={p}
                className="grid gap-3 border-b border-line py-8 lg:grid-cols-12 lg:gap-8"
              >
                <h3 className="text-[24px] font-semibold leading-8 tracking-[-0.02em] [font-stretch:112%] lg:col-span-4">
                  {t(`v2.landing.pillars.${p}.title`)}
                </h3>
                <p className="max-w-[56ch] text-copy-16 text-ink-2 lg:col-span-5">
                  {t(`v2.landing.pillars.${p}.body`)}
                </p>
                <p className="flex gap-2 text-label-13 font-normal leading-5 text-ink lg:col-span-3">
                  <Check className="mt-0.5 size-4 shrink-0 text-ok" strokeWidth={2} aria-hidden />
                  {t(`v2.landing.pillars.${p}.proof`)}
                </p>
              </div>
            ))}
          </div>
        </Wrap>
      </section>

      {/* Déroulé d'une mission : une vraie séquence */}
      <section id="missions" aria-labelledby="h-steps" className="border-b border-line bg-canvas">
        <Wrap className="py-20 lg:py-28">
          <div className="grid gap-6 lg:grid-cols-12">
            <h2 id="h-steps" className="t-heading-40 text-balance lg:col-span-7">
              {t('v2.landing.stepsTitle')}
            </h2>
            <p className="max-w-[46ch] text-copy-16 text-ink-2 lg:col-span-5 lg:pt-2">
              {t('v2.landing.stepsLede')}
            </p>
          </div>
          <ol className="relative mt-14 grid gap-8 md:grid-cols-5 md:gap-6">
            <span
              aria-hidden
              className="absolute left-[15px] top-4 hidden h-0 border-t border-dashed border-line-strong md:block md:right-[calc(20%-15px)]"
            />
            {steps.map((k, i) => (
              <li key={k} className="relative grid content-start gap-3">
                <span
                  className={cn(
                    'relative z-10 grid size-8 place-items-center rounded-full border text-label-13 font-semibold tnum',
                    k === 'morning'
                      ? 'border-accent bg-accent text-on-accent'
                      : 'border-line-strong bg-surface',
                  )}
                >
                  {i + 1}
                </span>
                <h3 className="t-heading-16">{t(`v2.landing.steps.${k}.title`)}</h3>
                <p className="text-copy-14 text-ink-2">{t(`v2.landing.steps.${k}.body`)}</p>
              </li>
            ))}
          </ol>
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

      {/* Parcours par profil */}
      <section id="pour-qui" aria-labelledby="h-who" className="border-b border-line">
        <Wrap className="py-20 lg:py-28">
          <div className="mb-12 grid gap-6 lg:grid-cols-12">
            <h2 id="h-who" className="t-heading-40 text-balance lg:col-span-7">
              {t('v2.landing.whoTitle')}
            </h2>
            <p className="max-w-[46ch] text-copy-16 text-ink-2 lg:col-span-5 lg:pt-2">
              {t('v2.landing.whoLede')}
            </p>
          </div>
          <ProfilePicker />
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

      {/* Développeurs : le même moteur depuis le code */}
      <section id="developpeurs" aria-labelledby="h-dev" className="bg-inverse text-inverse-ink">
        <Wrap className="grid gap-12 py-20 lg:grid-cols-12 lg:py-28">
          <div className="grid content-start gap-6 lg:col-span-5">
            <h2 id="h-dev" className="t-heading-40 text-balance">
              {t('v2.landing.devTitle')}
            </h2>
            <p className="max-w-[48ch] text-copy-16 text-inverse-2">{t('v2.landing.devLede')}</p>
            <dl className="grid border-t border-inverse-line">
              {dev.map((k) => (
                <div
                  key={k}
                  className="grid gap-1 border-b border-inverse-line py-4 sm:grid-cols-[120px_minmax(0,1fr)] sm:gap-4"
                >
                  <dt className="text-label-14 font-semibold">
                    {t(`v2.landing.devItems.${k}.title`)}
                  </dt>
                  <dd className="text-copy-14 text-inverse-2">
                    {t(`v2.landing.devItems.${k}.body`)}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-label-13 font-normal text-inverse-2">{t('v2.landing.devNote')}</p>
          </div>
          <figure className="grid content-start gap-2 lg:col-span-7">
            <figcaption className="text-label-12 text-inverse-2">
              {t('v2.landing.devCodeLabel')} · {t('v2.landing.demo')}
            </figcaption>
            <pre
              tabIndex={0}
              className="overflow-x-auto rounded-xl border border-inverse-line bg-white/[0.04] p-5 font-mono text-[12.5px] leading-[1.7] text-inverse-ink"
            >
              <code>{CODE}</code>
            </pre>
          </figure>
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
              {t('v2.plans.title')}
            </h2>
            <p className="max-w-[48ch] text-copy-16 text-ink-2 lg:col-span-5 lg:pt-2">
              {t('v2.plans.lede')}
            </p>
          </div>
          <PlansTable />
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
            {t('v2.landing.finalTitle')}
          </h2>
          <div className="grid gap-3 lg:col-span-4 lg:justify-items-end">
            <Link href="/signup" className={buttonVariants({ variant: 'primary', size: 'lg' })}>
              {t('v2.landing.cta')}
            </Link>
            <p className="text-label-13 font-normal text-inverse-2">{t('v2.landing.fine')}</p>
          </div>
        </Wrap>
      </section>
    </>
  );
}
