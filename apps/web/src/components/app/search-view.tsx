'use client';
import * as React from 'react';
import { Play } from 'lucide-react';
import { TraceIcon } from '@/components/brand/trace-icon';
import {
  Button,
  Label,
  Input,
  Panel,
  PanelHeader,
  PanelTitle,
  Segmented,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  Tooltip,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useT } from '@/lib/i18n/client';
import { WRITING_SURCHARGE } from '@/lib/pricing';
import { usePerm } from './app-provider';
import { CountryPicker } from './country-picker';
import { LiveRun } from './live-search';
import { apiFetch } from '@/lib/api';
import { useCredits } from '@/lib/use-credits';

type Kind = 'companies' | 'people' | 'both';
type Zone = 'one' | 'many' | 'world';
type Writing = 'standard' | 'careful' | 'premium';
const AGENTS = ['interpret', 'search', 'enrich', 'verify', 'score', 'write'] as const;
const EXAMPLES = ['ex1', 'ex2', 'ex3', 'ex4', 'ex5', 'ex6'] as const;

export function SearchView({
  models,
  defaultCountry,
  initialModel,
  initialQuery,
}: {
  models: string[];
  defaultCountry: string;
  initialModel?: string;
  initialQuery?: string;
}) {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const canRun = can('campaign:write');
  const [query, setQuery] = React.useState(initialQuery?.slice(0, 2000) ?? '');
  const [kind, setKind] = React.useState<Kind>('companies');
  const [model, setModel] = React.useState(
    initialModel && models.includes(initialModel) ? initialModel : 'b2b',
  );
  const [zone, setZone] = React.useState<Zone>('many');
  const [countries, setCountries] = React.useState<string[]>([defaultCountry]);
  const [writing, setWriting] = React.useState<Writing>('standard');
  const [max, setMax] = React.useState(50);
  const [error, setError] = React.useState<string | null>(null);
  const [liveId, setLiveId] = React.useState<string | null>(null);

  // Solde réel (GET /api/credits) si disponible, sinon démonstration.
  const realCredits = useCredits();
  const left = realCredits?.balance ?? null;
  const perProspect = 1 + WRITING_SURCHARGE[writing];
  const estimate = max * perProspect;

  const validate = () => {
    let err: string | null = null;
    if (query.trim().length < 10) err = t('search.queryTooShort');
    else if (zone !== 'world' && countries.length === 0) err = t('search.needCountry');
    setError(err);
    return err === null;
  };

  /** Vraie recherche (POST /api/campaigns) ; repli sur la démonstration si l'API ne répond pas. */
  const launch = async () => {
    if (!validate()) return;
    const zoneText =
      zone === 'world' ? t('app.common.world') : countries.map((c) => fmt.country(c)).join(', ');
    const prompt = `${query.trim()}\n${t('search.zone')} : ${zoneText}. ${t('search.target')} : ${t(`app.kinds.${kind}`)}.`;
    const r = await apiFetch<{ id: string }>('/api/campaigns', {
      method: 'POST',
      body: { prompt, model, maxProspects: max, quality: writing },
    });
    if (r.data) {
      toast(t('search.launched'));
      setLiveId(r.data.id);
      return;
    }
    if (r.error && r.error.status > 0 && r.error.status < 500) {
      const key = `live.errors.${r.error.code}` as MessageKey;
      return setError(t(key) === key ? r.error.message || t('auth.errors.unknown') : t(key));
    }
    setError(
      r.error?.code === 'network'
        ? t('auth.errors.network')
        : r.error?.message || t('auth.errors.unknown'),
    );
  };

  return (
    <div className="grid gap-6">
      {/* Composeur : la phrase d'abord, les réglages ensuite */}
      <form
        aria-labelledby="h-composer"
        className="overflow-hidden rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow] focus-within:border-ink-3/60 focus-within:shadow-[0_0_0_4px_var(--accent-soft)]"
        onSubmit={(e) => {
          e.preventDefault();
          void launch();
        }}
      >
        <h2 id="h-composer" className="sr-only">
          {t('search.composer')}
        </h2>
        <div className="grid gap-3 px-5 pb-4 pt-5 sm:px-6">
          <div className="flex items-center gap-2">
            <TraceIcon className="size-4 text-accent-text" />
            <Label htmlFor="q" className="text-label-14">
              {t('search.query')}
            </Label>
          </div>
          <Textarea
            id="q"
            rows={3}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('search.queryPlaceholder')}
            aria-describedby="q-hint"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void launch();
            }}
            className="resize-none border-0 bg-transparent px-0 py-0 text-[19px] leading-[28px] shadow-none [font-stretch:102%] hover:border-0 focus-visible:ring-0 sm:text-[21px] sm:leading-[30px]"
          />
          <p id="q-hint" className="text-label-12 font-normal text-ink-3">
            {t('search.queryHint')}
          </p>
          <div className="flex flex-wrap gap-1.5" aria-label={t('search.examples')} role="group">
            {EXAMPLES.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setQuery(t(`search.${k}`))}
                className="max-w-full truncate rounded-full border border-line bg-canvas px-3 py-1 text-left text-label-12 font-normal text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
              >
                {t(`search.${k}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-5 border-t border-line bg-canvas/60 px-5 py-5 sm:px-6 lg:grid-cols-[auto_minmax(0,1fr)]">
          <div className="grid content-start gap-1.5">
            <span className="text-label-13">{t('search.target')}</span>
            <Segmented<Kind>
              label={t('search.target')}
              value={kind}
              onChange={setKind}
              options={[
                { value: 'companies', label: t('app.kinds.companies') },
                { value: 'people', label: t('app.kinds.people') },
                { value: 'both', label: t('app.kinds.both') },
              ]}
            />
            {kind !== 'companies' ? (
              <p className="max-w-[34ch] text-label-12 font-normal text-ink-3">
                {t('search.targetPeopleNote')}
              </p>
            ) : null}
          </div>
          <div className="grid content-start gap-2">
            <span className="text-label-13">{t('search.zone')}</span>
            <Segmented<Zone>
              label={t('search.zone')}
              value={zone}
              onChange={(z) => {
                setZone(z);
                if (z === 'one') setCountries((c) => c.slice(0, 1));
              }}
              options={[
                { value: 'one', label: t('search.zoneOne') },
                { value: 'many', label: t('search.zoneMany') },
                { value: 'world', label: t('search.zoneWorld') },
              ]}
            />
            {zone === 'world' ? (
              <p className="text-label-12 font-normal text-ink-3">{t('search.worldNote')}</p>
            ) : (
              <CountryPicker value={countries} onChange={setCountries} multiple={zone === 'many'} />
            )}
          </div>
          <div className="grid content-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_120px] lg:col-span-2">
            <div className="grid gap-1.5">
              <Label htmlFor="model">{t('search.model')}</Label>
              <Select value={model} onValueChange={setModel}>
                <SelectTrigger id="model">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {models.map((m) => (
                    <SelectItem key={m} value={m}>
                      {t(`prospectingModels.${m}` as MessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="writing">{t('search.writing')}</Label>
              <Select value={writing} onValueChange={(v) => setWriting(v as Writing)}>
                <SelectTrigger id="writing">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard">{t('search.writingStandard')}</SelectItem>
                  <SelectItem value="careful">
                    {t('search.writingCareful', { n: WRITING_SURCHARGE.careful })}
                  </SelectItem>
                  <SelectItem value="premium">
                    {t('search.writingPremium', { n: WRITING_SURCHARGE.premium })}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="max">{t('search.max')}</Label>
              <Input
                id="max"
                type="number"
                min={5}
                max={500}
                step={5}
                value={max}
                onChange={(e) => setMax(Math.max(5, Math.min(500, Number(e.target.value) || 5)))}
                className="tnum"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line px-5 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="text-label-14 font-semibold tnum">
              {t('search.estimate', { n: fmt.n(estimate) })}
            </p>
            <p className="text-label-12 font-normal text-ink-3">
              {left === null ? '' : t('search.estimateNote', { left: fmt.n(left) })}
            </p>
          </div>
          {error ? (
            <p role="alert" className="w-full text-label-13 text-bad sm:order-none sm:w-auto">
              {error}
            </p>
          ) : null}
          {canRun ? (
            <Button type="submit" variant="primary" size="lg" className="max-sm:w-full">
              <Play aria-hidden strokeWidth={1.75} />
              {t('search.launch')}
              <span className="ml-1 text-[11px] font-medium opacity-70 max-sm:hidden" aria-hidden>
                ⌘↵
              </span>
            </Button>
          ) : (
            <Tooltip content={t('search.readOnly')}>
              <span tabIndex={0} className="block max-sm:w-full">
                <Button type="button" variant="primary" size="lg" className="w-full" disabled>
                  {t('search.launch')}
                </Button>
              </span>
            </Tooltip>
          )}
        </div>
      </form>

      {/* Déroulé et résultats (données réelles) */}
      {liveId ? (
        <LiveRun id={liveId} onReset={() => setLiveId(null)} />
      ) : (
        <Panel aria-labelledby="h-idle" className="overflow-hidden">
          <PanelHeader className="px-5">
            <PanelTitle id="h-idle">{t('search.idleTitle')}</PanelTitle>
          </PanelHeader>
          <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <p className="max-w-[44ch] text-copy-14 text-ink-2">{t('search.idleLede')}</p>
            <ol className="relative grid gap-1 sm:grid-cols-2">
              {AGENTS.map((a, i) => (
                <li key={a} className="grid grid-cols-[28px_minmax(0,1fr)] gap-3 py-2.5 pr-4">
                  <span className="grid size-7 place-items-center rounded-full border border-dashed border-line-strong text-label-12 text-ink-3 tnum">
                    {i + 1}
                  </span>
                  <div>
                    <p className="text-label-14 font-semibold">{t(`app.agents.${a}`)}</p>
                    <p className="text-[13px] leading-5 text-ink-2">
                      {t(`search.idle${i + 1}` as MessageKey)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Panel>
      )}
    </div>
  );
}
