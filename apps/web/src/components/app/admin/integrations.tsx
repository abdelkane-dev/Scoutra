'use client';
import * as React from 'react';
import { KeyRound } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Label,
  Panel,
  PanelHeader,
  PanelTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SkeletonRows,
  Status,
  toast,
} from '@scoutra/ui';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { usePerm } from '../app-provider';
import { useActionError } from './shared';

/* ---------------- Intégrations : sources, IA, clés des fournisseurs ---------------- */
interface Integration {
  code: string;
  name: string | { fr: string; en: string };
  role: string;
  status: 'ready' | 'missing_key' | 'not_configured';
  requiresKey: string | boolean | null;
  legalStatus: string;
  costTier: string;
  countries: string[] | string;
  dataLicense: string | null;
  legalNotes: string | null;
}
interface ApiKey {
  id: string;
  provider: string;
  label: string;
  last4: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}
export function IntegrationsView() {
  const t = useT();
  const locale = useLocale();
  const fmt = useFormat();
  const { can, needs2fa } = usePerm();
  const onError = useActionError();
  const integ = useApi<{
    items: Integration[];
    ai: { provider: string | null; available: boolean };
  }>('/api/integrations');
  const keys = useApi<{ items: ApiKey[]; providers: string[] }>(
    can('apikey:manage') ? '/api/api-keys' : null,
  );
  const [open, setOpen] = React.useState(false);
  const [provider, setProvider] = React.useState('serper');
  const tone = { ready: 'ok', missing_key: 'warn', not_configured: 'none' } as const;
  return (
    <div className="grid gap-4">
      <Panel aria-labelledby="h-ai">
        <PanelHeader>
          <PanelTitle id="h-ai">{t('crm.ai')}</PanelTitle>
        </PanelHeader>
        <p className="px-4 py-3 text-copy-14">
          {integ.data ? (
            integ.data.ai.available ? (
              <Status tone="ok">
                {t('crm.aiOn', { provider: integ.data.ai.provider ?? '—' })}
              </Status>
            ) : (
              <Status tone="warn" className="whitespace-normal">
                {t('crm.aiOff')}
              </Status>
            )
          ) : (
            '…'
          )}
        </p>
      </Panel>
      <Panel aria-labelledby="h-src">
        <PanelHeader>
          <PanelTitle id="h-src">{t('crm.sources')}</PanelTitle>
        </PanelHeader>
        {integ.loading ? (
          <SkeletonRows rows={5} />
        ) : (
          <ul className="divide-y divide-line">
            {(integ.data?.items ?? []).map((i) => (
              <li
                key={i.code}
                className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_140px_auto]"
              >
                <div className="min-w-0">
                  <p className="truncate text-label-14 font-semibold">
                    {typeof i.name === 'string' ? i.name : i.name[locale]}{' '}
                    <code className="ml-1 text-label-12 font-normal text-ink-3">{i.code}</code>
                  </p>
                  <p className="truncate text-label-12 font-normal text-ink-3">
                    {[
                      i.role,
                      i.dataLicense,
                      Array.isArray(i.countries)
                        ? i.countries.join(', ')
                        : i.countries === 'WORLD'
                          ? t('app.common.world')
                          : i.countries,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
                <Badge tone="outline">{i.costTier}</Badge>
                <Status tone={tone[i.status]}>{t(`crm.srcStatus.${i.status}`)}</Status>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {can('apikey:manage') || needs2fa('apikey:manage') ? (
        <Panel aria-labelledby="h-keys">
          <PanelHeader>
            <div className="min-w-0 flex-1">
              <PanelTitle id="h-keys">{t('crm.providers')}</PanelTitle>
              <p className="text-label-12 font-normal text-ink-3">{t('crm.providersLede')}</p>
            </div>
            <Button
              size="sm"
              onClick={() =>
                can('apikey:manage') ? setOpen(true) : onError({ message: 'two_factor_required' })
              }
            >
              <KeyRound aria-hidden strokeWidth={1.75} />
              {t('insight.integrations.newKey')}
            </Button>
          </PanelHeader>
          {!keys.data?.items.length ? (
            <p className="px-4 py-4 text-copy-14 text-ink-3">{t('insight.integrations.notSet')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-copy-14">
                <thead className="bg-sunken text-left text-label-13 text-ink-3">
                  <tr className="h-9">
                    <th scope="col" className="pl-4 font-medium">
                      {t('crm.provider')}
                    </th>
                    <th scope="col" className="px-3 font-medium">
                      {t('crm.label')}
                    </th>
                    <th scope="col" className="px-3 font-medium">
                      {t('crm.key')}
                    </th>
                    <th scope="col" className="px-3 font-medium max-sm:hidden">
                      {t('insight.integrations.colUsed')}
                    </th>
                    <th scope="col" className="pr-4">
                      <span className="sr-only">{t('app.common.more')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {keys.data.items.map((k) => (
                    <tr key={k.id} className="h-11 border-t border-line">
                      <th scope="row" className="pl-4 text-left font-medium">
                        <code className="text-label-13">{k.provider}</code>
                      </th>
                      <td className="px-3">{k.label}</td>
                      <td className="px-3">
                        <code className="text-label-13 text-ink-2 tnum">••••••••{k.last4}</code>
                      </td>
                      <td className="px-3 text-ink-3 max-sm:hidden">
                        {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleDateString(fmt.tag) : '—'}
                      </td>
                      <td className="pr-4 text-right">
                        {k.revokedAt ? (
                          <Badge>{t('crm.revoked')}</Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              const r = await apiSend(`/api/api-keys/${k.id}`, 'DELETE');
                              if (r.error) return onError(r.error);
                              toast(t('insight.integrations.revoked'));
                              keys.reload();
                            }}
                          >
                            {t('insight.integrations.revoke')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('insight.integrations.newKey')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            autoComplete="off"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const r = await apiSend('/api/api-keys', 'POST', {
                provider,
                label: String(f.get('label')),
                key: String(f.get('key')),
              });
              (e.target as HTMLFormElement).reset();
              if (r.error) return onError(r.error);
              setOpen(false);
              toast(t('crm.keyAdded'));
              keys.reload();
              integ.reload();
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="kp">{t('crm.provider')}</Label>
              <Select value={provider} onValueChange={setProvider}>
                <SelectTrigger id="kp">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    keys.data?.providers ?? [
                      'serper',
                      'brave',
                      'tavily',
                      'google_places',
                      'companies_house',
                    ]
                  ).map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Field id="kl" label={t('crm.label')}>
              <Input name="label" required maxLength={60} />
            </Field>
            <Field id="kk" label={t('crm.key')}>
              <Input
                name="key"
                type="password"
                required
                autoComplete="new-password"
                spellCheck={false}
              />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t('app.common.cancel')}
              </Button>
              <Button type="submit" variant="primary">
                {t('app.common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
