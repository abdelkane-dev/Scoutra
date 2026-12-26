'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, Check, Globe2, Mail, MessageSquareText, Phone } from 'lucide-react';
import {
  Badge,
  Button,
  CountryCode,
  Field,
  Input,
  Panel,
  PanelHeader,
  PanelTitle,
  Skeleton,
  Textarea,
  buttonVariants,
  cn,
  toast,
} from '@scoutra/ui';
import { apiFetch, apiSend } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n/client';
import { useLevel } from '@/lib/level';
import { safeHref } from '@/lib/safe-url';
import {
  V2,
  isUnavailable,
  type CoachSuggestion,
  type Level,
  type Mission,
  type PreviewResult,
} from '@/lib/v2-api';
import { indexTarget, searchableLength, INDEX_MIN_QUERY } from '@/lib/index-query';
import { CountryPicker } from '../country-picker';
import { NotYet } from './shared';
import { TemplateGallery } from './templates';

const KINDS = [
  'beginner',
  'freelance',
  'closer',
  'marketer',
  'local',
  'agency',
  'org',
  'expert',
] as const;
type Kind = (typeof KINDS)[number];
const LEVEL_FOR: Record<Kind, Level> = {
  beginner: 'guided',
  local: 'guided',
  freelance: 'standard',
  closer: 'standard',
  marketer: 'standard',
  agency: 'standard',
  org: 'standard',
  expert: 'expert',
};

interface Answers {
  kind: Kind | null;
  trade: string;
  what: string;
  whom: string;
  site: string;
  city: string;
  countries: string[];
}

/**
 * Démarrage en 2 minutes (lot 2) : trois écrans, puis le coach propose trois cibles ; l'aperçu vient
 * de l'index (sans crédit) ; « Lancer ma mission » crée la mission. Le niveau d'affichage suit le
 * profil choisi (modifiable ensuite).
 */
export function StartFlow() {
  const t = useT();
  const router = useRouter();
  const reduce = useReducedMotion();
  const { setLevel } = useLevel();
  const [step, setStep] = React.useState<1 | 2 | 3 | 4>(1);
  const [tried, setTried] = React.useState(false);
  const [a, setA] = React.useState<Answers>({
    kind: null,
    trade: '',
    what: '',
    whom: '',
    site: '',
    city: '',
    countries: [],
  });
  const set = <K extends keyof Answers>(k: K, v: Answers[K]) => setA((x) => ({ ...x, [k]: v }));
  const siteOk = !a.site.trim() || !!safeHref(a.site.trim());
  const valid =
    step === 1
      ? !!a.kind
      : step === 2
        ? a.what.trim().length >= 3 && searchableLength(a.whom) >= INDEX_MIN_QUERY && siteOk
        : step === 3
          ? a.countries.length > 0
          : true;

  const next = () => {
    setTried(true);
    if (!valid) return;
    setTried(false);
    if (step === 1 && a.kind) setLevel(LEVEL_FOR[a.kind]);
    setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s));
  };

  const motionProps = reduce
    ? {}
    : {
        initial: { opacity: 0, x: 16 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -16 },
        transition: { duration: 0.24 },
      };

  if (step === 4) return <CoachStep answers={a} onEdit={() => setStep(2)} router={router} />;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,640px)_minmax(0,1fr)] lg:items-start">
      <div className="grid gap-5">
        <ol aria-label={t('v2.start.progress')} className="flex items-center gap-2">
          {[1, 2, 3].map((n) => (
            <li key={n} className="flex items-center gap-2">
              <span
                aria-current={n === step ? 'step' : undefined}
                className={cn(
                  'grid size-7 place-items-center rounded-full border text-label-12 font-semibold tnum',
                  n < step
                    ? 'border-ink bg-ink text-surface'
                    : n === step
                      ? 'border-accent bg-accent text-on-accent'
                      : 'border-line-strong text-ink-3',
                )}
              >
                {n < step ? <Check className="size-3.5" strokeWidth={2.25} aria-hidden /> : n}
              </span>
              {n < 3 ? (
                <span aria-hidden className="h-0 w-10 border-t border-dashed border-line-strong" />
              ) : null}
            </li>
          ))}
          <li className="ml-2 text-label-13 font-normal text-ink-3">
            {t('v2.start.stepLabel', { n: step })}
          </li>
        </ol>

        <AnimatePresence mode="wait" initial={false}>
          <motion.form
            key={step}
            {...motionProps}
            onSubmit={(e) => {
              e.preventDefault();
              next();
            }}
            className="grid gap-5"
          >
            {step === 1 ? (
              <fieldset className="grid gap-4">
                <legend className="mb-5 grid gap-1.5">
                  <span className="block text-[26px] font-semibold leading-8 tracking-[-0.025em] [font-stretch:112%]">
                    {t('v2.start.profile.title')}
                  </span>
                  <span className="block text-copy-16 text-ink-2">
                    {t('v2.start.profile.lede')}
                  </span>
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {KINDS.map((k) => (
                    <label
                      key={k}
                      className={cn(
                        'flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border bg-surface px-3.5 text-label-14 transition-colors',
                        a.kind === k
                          ? 'border-ink shadow-[inset_0_0_0_1px_var(--ink)]'
                          : 'border-line hover:border-line-strong',
                      )}
                    >
                      <input
                        type="radio"
                        name="kind"
                        value={k}
                        checked={a.kind === k}
                        onChange={() => set('kind', k)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden
                        className={cn(
                          'grid size-4 shrink-0 place-items-center rounded-full border',
                          a.kind === k ? 'border-accent bg-accent' : 'border-line-strong',
                        )}
                      >
                        {a.kind === k ? <span className="size-1.5 rounded-full bg-ink" /> : null}
                      </span>
                      {t(`v2.start.profile.kinds.${k}`)}
                    </label>
                  ))}
                </div>
                {tried && !a.kind ? (
                  <p className="text-label-12 text-bad">{t('v2.start.required')}</p>
                ) : null}
                <Field id="s-trade" label={t('v2.start.profile.trade')}>
                  <Input
                    maxLength={120}
                    placeholder={t('v2.start.profile.tradePlaceholder')}
                    value={a.trade}
                    onChange={(e) => set('trade', e.target.value)}
                  />
                </Field>
              </fieldset>
            ) : step === 2 ? (
              <fieldset className="grid gap-4">
                <legend className="mb-5 grid gap-1.5">
                  <span className="block text-[26px] font-semibold leading-8 tracking-[-0.025em] [font-stretch:112%]">
                    {t('v2.start.offer.title')}
                  </span>
                  <span className="block text-copy-16 text-ink-2">{t('v2.start.offer.lede')}</span>
                </legend>
                <Field
                  id="s-what"
                  label={t('v2.start.offer.what')}
                  error={tried && a.what.trim().length < 3 ? t('v2.start.required') : undefined}
                >
                  <Textarea
                    rows={2}
                    maxLength={300}
                    placeholder={t('v2.start.offer.whatPlaceholder')}
                    value={a.what}
                    onChange={(e) => set('what', e.target.value)}
                  />
                </Field>
                <Field
                  id="s-whom"
                  label={t('v2.start.offer.whom')}
                  hint={
                    tried && searchableLength(a.whom) < INDEX_MIN_QUERY
                      ? undefined
                      : t('v2.start.offer.whomHint')
                  }
                  error={
                    tried && searchableLength(a.whom) < INDEX_MIN_QUERY
                      ? t('v2.start.offer.whomHint')
                      : undefined
                  }
                >
                  <Textarea
                    rows={2}
                    maxLength={300}
                    placeholder={t('v2.start.offer.whomPlaceholder')}
                    value={a.whom}
                    onChange={(e) => set('whom', e.target.value)}
                  />
                </Field>
                <Field
                  id="s-site"
                  label={t('v2.start.offer.site')}
                  error={!siteOk ? t('v2.start.offer.siteInvalid') : undefined}
                >
                  <Input
                    type="url"
                    inputMode="url"
                    maxLength={300}
                    placeholder={t('v2.start.offer.sitePlaceholder')}
                    value={a.site}
                    onChange={(e) => set('site', e.target.value)}
                  />
                </Field>
              </fieldset>
            ) : (
              <fieldset className="grid gap-4">
                <legend className="mb-5 grid gap-1.5">
                  <span className="block text-[26px] font-semibold leading-8 tracking-[-0.025em] [font-stretch:112%]">
                    {t('v2.start.where.title')}
                  </span>
                  <span className="block text-copy-16 text-ink-2">{t('v2.start.where.lede')}</span>
                </legend>
                <div className="grid gap-1.5">
                  <p className="text-label-13">{t('v2.start.where.countries')}</p>
                  <CountryPicker
                    multiple
                    value={a.countries}
                    onChange={(v) => set('countries', v)}
                  />
                  {a.countries.length === 0 ? (
                    <p className="text-label-12 font-normal text-ink-3">
                      {t('v2.start.where.countryHint')}
                    </p>
                  ) : null}
                  {tried && a.countries.length === 0 ? (
                    <p className="text-label-12 text-bad">{t('v2.start.required')}</p>
                  ) : null}
                </div>
                <Field id="s-city" label={t('v2.start.where.city')}>
                  <Input
                    maxLength={80}
                    placeholder={t('v2.start.where.cityPlaceholder')}
                    value={a.city}
                    onChange={(e) => set('city', e.target.value)}
                  />
                </Field>
              </fieldset>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="submit" variant="primary" size="lg">
                {step === 3 ? t('v2.start.submit') : t('v2.start.next')}
              </Button>
              {step > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
                >
                  <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
                  {t('v2.start.back')}
                </Button>
              ) : null}
            </div>
          </motion.form>
        </AnimatePresence>
      </div>

      <aside className="grid content-start gap-3 lg:pt-12">
        <h2 className="t-heading-16">{t('v2.start.templatesTitle')}</h2>
        <TemplateGallery compact />
      </aside>
    </div>
  );
}

function channelIcon(c?: string | null) {
  if (!c) return Globe2;
  if (/mail/i.test(c)) return Mail;
  if (/t[ée]l[ée]phone|phone/i.test(c)) return Phone;
  return MessageSquareText;
}

function CoachStep({
  answers,
  onEdit,
  router,
}: {
  answers: Answers;
  onEdit: () => void;
  router: ReturnType<typeof useRouter>;
}) {
  const t = useT();
  const fmt = useFormat();
  const [state, setState] = React.useState<'loading' | 'ready' | 'unavailable' | 'error'>(
    'loading',
  );
  const [items, setItems] = React.useState<CoachSuggestion[]>([]);
  const [chosen, setChosen] = React.useState<CoachSuggestion | null>(null);
  const [preview, setPreview] = React.useState<PreviewResult | null>(null);
  const [previewState, setPreviewState] = React.useState<
    'idle' | 'loading' | 'ready' | 'unavailable' | 'error' | 'needs'
  >('idle');
  const [previewError, setPreviewError] = React.useState('');
  const [launching, setLaunching] = React.useState(false);

  const objectiveText = [answers.whom.trim(), answers.city.trim()].filter(Boolean).join(' — ');

  React.useEffect(() => {
    const ctrl = new AbortController();
    void apiSend<{ suggestions: CoachSuggestion[] }>(V2.coach, 'POST', {
      profile: answers.kind,
      trade: answers.trade.trim() || undefined,
      offer: answers.what.trim(),
      audience: answers.whom.trim(),
      website: safeHref(answers.site.trim()) ?? undefined,
      city: answers.city.trim() || undefined,
      countries: answers.countries,
    }).then((r) => {
      if (ctrl.signal.aborted) return;
      if (r.error) {
        setState(isUnavailable(r.error) ? 'unavailable' : 'error');
        // Sans coach : aperçu direct de l'index avec la cible saisie (gratuit, sans crédit).
        const target = indexTarget({
          country: answers.countries[0],
          q: answers.whom,
          city: answers.city,
        });
        if (!target) {
          setPreviewState('needs');
          return;
        }
        setPreviewState('loading');
        const qs = new URLSearchParams(target);
        void apiFetch<PreviewResult>(`${V2.preview}?${qs.toString()}`, {
          signal: ctrl.signal,
        }).then((p) => {
          if (ctrl.signal.aborted) return;
          if (p.error) {
            setPreviewError(p.error.message);
            return setPreviewState(isUnavailable(p.error) ? 'unavailable' : 'error');
          }
          setPreview(p.data);
          setPreviewState('ready');
        });
        return;
      }
      setItems((r.data.suggestions ?? []).slice(0, 3));
      setState('ready');
    });
    return () => ctrl.abort();
  }, [answers]);

  const choose = (s: CoachSuggestion) => {
    setChosen(s);
    setPreviewState('loading');
    void apiSend<PreviewResult>(V2.preview, 'POST', {
      target: s.target ?? null,
      countries: (s.countries ?? answers.countries).slice(0, 10),
      city: answers.city.trim() || undefined,
      limit: 20,
    }).then((r) => {
      if (isUnavailable(r.error)) return setPreviewState('unavailable');
      if (r.error) {
        setPreviewError(r.error.message);
        return setPreviewState('error');
      }
      setPreview(r.data);
      setPreviewState('ready');
    });
  };

  const missionHref = (s?: CoachSuggestion | null) =>
    `/missions/new?${new URLSearchParams({
      objective: s ? `${s.title}. ${s.reason}` : objectiveText,
      countries: (s?.countries ?? answers.countries).join(','),
      name: s?.title ?? '',
    }).toString()}`;

  // Sans coach : la cible saisie devient directement la mission (filtres de l'index).
  const directTarget = indexTarget({
    country: answers.countries[0],
    q: answers.whom,
    city: answers.city,
  });
  const direct: CoachSuggestion = {
    id: 'direct',
    title: answers.whom.trim().slice(0, 80),
    reason: objectiveText,
    countries: answers.countries,
    target: directTarget,
  };
  const launch = async (pick: CoachSuggestion | null = chosen) => {
    if (!pick) return;
    const chosen = pick;
    setLaunching(true);
    const r = await apiSend<Mission>(V2.missions, 'POST', {
      name: chosen.title.slice(0, 80),
      objective: (chosen.id === 'direct'
        ? objectiveText
        : `${chosen.title}. ${chosen.reason}`
      ).slice(0, 600),
      countries: chosen.countries ?? answers.countries,
      target: chosen.target ?? null,
      cadence: 'daily',
      creditCap: 200,
      perRun: 20,
      pauseWhenIdle: true,
    });
    setLaunching(false);
    if (r.error) {
      if (isUnavailable(r.error)) return router.push(missionHref(chosen));
      return toast(r.error.message || t('v2.na.error', { code: r.error.code }));
    }
    toast(t('v2.start.preview.launched'));
    router.push(`/missions/${encodeURIComponent(r.data.id)}`);
  };

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[26px] font-semibold leading-8 tracking-[-0.025em] [font-stretch:112%]">
            {t('v2.start.coach.title')}
          </h2>
          <p className="mt-1 text-copy-16 text-ink-2">{t('v2.start.coach.lede')}</p>
        </div>
        <Button variant="ghost" onClick={onEdit}>
          <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
          {t('v2.start.coach.edit')}
        </Button>
      </div>

      {state === 'loading' ? (
        <div
          className="grid gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-3"
          aria-busy="true"
        >
          <p className="sr-only" role="status">
            {t('v2.start.coach.loading')}
          </p>
          {[0, 1, 2].map((i) => (
            <div key={i} className="grid gap-3 bg-surface p-5">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-4/5" />
              <Skeleton className="mt-4 h-20 w-full" />
            </div>
          ))}
        </div>
      ) : state === 'unavailable' || state === 'error' ? (
        <Panel>
          <NotYet art="search" />
          <div className="flex flex-wrap gap-2 px-5 pb-6 sm:px-8">
            <Link href={missionHref()} className={buttonVariants({ variant: 'primary' })}>
              {t('v2.missions.form.create')}
            </Link>
            <Link
              href={`/search?q=${encodeURIComponent(objectiveText)}`}
              className={buttonVariants({ variant: 'secondary' })}
            >
              {t('v2.start.preview.search')}
            </Link>
          </div>
        </Panel>
      ) : items.length === 0 ? (
        <Panel className="px-5 py-6 text-copy-14 text-ink-2">{t('v2.start.coach.none')}</Panel>
      ) : (
        <ol className="grid gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-3">
          {items.map((s, i) => {
            const on = chosen?.id === s.id;
            const Icon = channelIcon(s.channel);
            return (
              <li
                key={s.id}
                className={cn('grid content-start gap-4 bg-surface p-5', on && 'bg-accent-soft/40')}
              >
                <div className="flex items-start gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full border border-line-strong text-label-12 font-semibold tnum">
                    {i + 1}
                  </span>
                  <h3 className="t-heading-16">{s.title}</h3>
                </div>
                <div>
                  <p className="text-label-12 text-ink-3">{t('v2.start.coach.reason')}</p>
                  <p className="text-copy-14 text-ink-2">{s.reason}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className="inline-flex h-6 items-center gap-1.5 rounded-xs border border-line px-1.5 text-label-12 text-ink-2">
                    <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
                    {s.channel ?? t('v2.start.coach.noChannel')}
                  </span>
                  {s.playbook ? <Badge tone="outline">{s.playbook}</Badge> : null}
                </div>
                {s.firstMessage ? (
                  <div>
                    <p className="mb-1 text-label-12 text-ink-3">
                      {t('v2.start.coach.firstMessage')}
                    </p>
                    <p className="whitespace-pre-line rounded-md border border-line bg-canvas px-3 py-2.5 text-copy-14 text-ink-2">
                      {s.firstMessage}
                    </p>
                  </div>
                ) : null}
                <Button
                  variant={on ? 'ink' : 'secondary'}
                  onClick={() => choose(s)}
                  aria-pressed={on}
                >
                  {on ? <Check className="size-4" strokeWidth={2} aria-hidden /> : null}
                  {on ? t('v2.start.coach.chosen') : t('v2.start.coach.choose')}
                </Button>
              </li>
            );
          })}
        </ol>
      )}

      {chosen || previewState !== 'idle' ? (
        <Panel aria-labelledby="h-preview">
          <PanelHeader>
            <PanelTitle id="h-preview">{t('v2.start.preview.title')}</PanelTitle>
            <Badge tone="accent">{t('v2.start.preview.free')}</Badge>
            {preview ? (
              <span className="ml-auto text-label-13 font-normal text-ink-2 tnum">
                {preview.total == null
                  ? t('v2.start.preview.totalUnknown')
                  : t('v2.start.preview.total', { n: fmt.n(preview.total) })}
              </span>
            ) : null}
          </PanelHeader>
          {previewState === 'loading' ? (
            <div className="grid gap-2 p-4" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : previewState === 'needs' && !chosen ? (
            <p className="px-4 py-5 text-copy-14 text-ink-2">{t('v2.start.preview.needs')}</p>
          ) : previewState === 'error' ? (
            <p className="px-4 py-5 text-copy-14 text-ink-2" role="alert">
              {previewError || t('v2.start.preview.empty')}
            </p>
          ) : previewState === 'unavailable' ? (
            chosen ? (
              <NotYet art="search" />
            ) : (
              <p className="px-4 py-5 text-copy-14 text-ink-2">{t('v2.start.preview.empty')}</p>
            )
          ) : preview && preview.items.length === 0 ? (
            <p className="px-4 py-5 text-copy-14 text-ink-2">{t('v2.start.preview.empty')}</p>
          ) : preview ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-copy-14">
                <tbody>
                  {preview.items.map((p, i) => (
                    <tr key={p.id ?? i} className="border-b border-line last:border-0">
                      <td className="px-4 py-2.5 font-medium">{p.name}</td>
                      <td className="px-4 py-2.5 text-ink-2">{p.category ?? '—'}</td>
                      <td className="px-4 py-2.5 text-ink-2">
                        <span className="inline-flex items-center gap-1.5">
                          {p.countryCode ? <CountryCode code={p.countryCode} /> : null}
                          {p.city ?? ''}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-label-12 font-normal text-ink-3">
                        {p.source ?? ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {preview?.attribution?.length ? (
            <p className="border-t border-line px-4 py-2.5 text-label-12 font-normal text-ink-3">
              {t('v2.start.preview.attribution')} :{' '}
              {preview.attribution.map((s, i) => {
                const href = safeHref(s.url);
                return (
                  <React.Fragment key={s.source}>
                    {i > 0 ? ', ' : ''}
                    {href ? (
                      <a
                        href={href}
                        rel="noopener noreferrer"
                        target="_blank"
                        className="underline underline-offset-2"
                      >
                        {s.source}
                      </a>
                    ) : (
                      s.source
                    )}{' '}
                    ({s.license})
                  </React.Fragment>
                );
              })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
            {chosen ? (
              <Button variant="primary" onClick={() => void launch()} disabled={launching}>
                {launching ? t('v2.start.preview.launching') : t('v2.start.preview.launch')}
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={() => void launch(direct)}
                disabled={launching || !directTarget}
              >
                {launching ? t('v2.start.preview.launching') : t('v2.start.preview.launch')}
              </Button>
            )}
            <Link href={missionHref(chosen)} className={buttonVariants({ variant: 'secondary' })}>
              {t('v2.missions.form.title')}
            </Link>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
