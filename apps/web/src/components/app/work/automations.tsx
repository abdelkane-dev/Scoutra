'use client';
import * as React from 'react';
import { Plus, Zap, Trash2 } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Label,
  Panel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  cn,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { useMembers, useStages } from '@/lib/use-refs';
import { usePerm } from '../app-provider';
import { Loading, SIGNAL_KEYS, dt, err } from './shared';

/* ---------------- Automatisations ---------------- */
interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: 'delivered' | 'score_above' | 'signal' | 'replied' | 'stage_changed';
  triggerArg: string;
  action: 'assign' | 'create_task' | 'move_stage' | 'notify';
  actionArg: string;
  runs: number;
  lastRunAt: string | null;
}
export function AutomationsView() {
  const t = useT();
  const locale = useLocale();
  const fmt = useFormat();
  const { can } = usePerm();
  const manage = can('automation:manage');
  const rules = useApi<{ items: Rule[] }>('/api/automations');
  const stages = useStages();
  const members = useMembers(manage);
  const [builder, setBuilder] = React.useState(false);
  const [trigger, setTrigger] = React.useState<Rule['trigger']>('replied');
  const [action, setAction] = React.useState<Rule['action']>('create_task');
  const argLabel = (kind: string, v: string) => {
    if (!v) return '';
    if (kind === 'stage_changed' || kind === 'move_stage')
      return stages.find((s) => s.key === v)?.label[locale] ?? v;
    if (kind === 'assign' || kind === 'notify')
      return v === 'owner'
        ? t('crm.owner').toLowerCase()
        : (members.find((m) => m.userId === v)?.name ?? v);
    if (kind === 'signal') return t(`work.signalNames.${v}` as MessageKey);
    return v;
  };
  const save = async (r: Rule, body: Partial<Rule>) => {
    const res = await apiSend(`/api/automations/${r.id}`, 'PUT', {
      name: r.name,
      enabled: r.enabled,
      trigger: r.trigger,
      triggerArg: r.triggerArg,
      action: r.action,
      actionArg: r.actionArg,
      ...body,
    });
    if (res.error) return err(t, res.error);
    rules.reload();
  };
  if (rules.loading || rules.error) return <Loading error={rules.error} reload={rules.reload} />;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {!manage ? (
          <p className="text-label-13 font-normal text-ink-3">{t('work.automations.readOnly')}</p>
        ) : null}
        <span className="flex-1" />
        {manage ? (
          <Button variant="primary" onClick={() => setBuilder(true)}>
            <Plus aria-hidden strokeWidth={1.75} />
            {t('work.automations.newRule')}
          </Button>
        ) : null}
      </div>
      {!rules.data?.items.length ? (
        <Panel>
          <EmptyState art="flow" title={t('crm.empty.automations')}>
            {t('crm.empty.automationsBody')}
          </EmptyState>
        </Panel>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {rules.data.items.map((r) => (
            <li
              key={r.id}
              className={cn(
                'grid items-center gap-x-4 gap-y-2 px-4 py-3.5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_160px_auto_auto]',
                !r.enabled && 'opacity-60',
              )}
            >
              <p className="flex items-center gap-2 text-copy-14">
                <Zap className="size-4 shrink-0 text-ink-3" strokeWidth={1.75} aria-hidden />
                <span className="text-label-12 text-ink-3">{t('work.automations.when')}</span>
                <b className="font-semibold">
                  {t(`crm.trigger.${r.trigger}`, { arg: argLabel(r.trigger, r.triggerArg) })}
                </b>
              </p>
              <p className="flex items-center gap-2 text-copy-14">
                <span className="text-label-12 text-ink-3">{t('work.automations.then')}</span>
                {t(`crm.action.${r.action}`, { arg: argLabel(r.action, r.actionArg) })}
              </p>
              <p className="text-label-12 font-normal text-ink-3 tnum">
                {t('work.automations.runs', { n: r.runs })}
                <br />
                {r.lastRunAt ? t('work.automations.last', { when: dt(fmt.tag, r.lastRunAt) }) : ''}
              </p>
              <Switch
                checked={r.enabled}
                disabled={!manage}
                aria-label={r.name}
                onCheckedChange={(v) => void save(r, { enabled: v })}
              />
              {manage ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`${t('app.common.delete')} : ${r.name}`}
                  onClick={async () => {
                    await apiSend(`/api/automations/${r.id}`, 'DELETE');
                    toast(t('crm.ruleDeleted'));
                    rules.reload();
                  }}
                >
                  <Trash2 aria-hidden strokeWidth={1.75} />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={builder} onOpenChange={setBuilder}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('work.automations.builderTitle')}</DialogTitle>
            <DialogDescription>{t('work.automations.builderLede')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const res = await apiSend('/api/automations', 'POST', {
                name: String(f.get('name')),
                enabled: true,
                trigger,
                triggerArg: String(f.get('targ') ?? ''),
                action,
                actionArg: String(f.get('aarg') ?? ''),
              });
              if (res.error) return err(t, res.error);
              setBuilder(false);
              toast(t('work.automations.created'));
              rules.reload();
            }}
          >
            <Field id="r-name" label={t('crm.ruleName')}>
              <Input name="name" required maxLength={80} />
            </Field>
            <div className="grid gap-1.5">
              <Label htmlFor="trg">{t('work.automations.triggerLabel')}</Label>
              <Select value={trigger} onValueChange={(v) => setTrigger(v as Rule['trigger'])}>
                <SelectTrigger id="trg">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    ['delivered', 'score_above', 'signal', 'replied', 'stage_changed'] as const
                  ).map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`crm.trigger.${k}`, { arg: '…' })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {trigger === 'score_above' ? (
                <Input
                  name="targ"
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={80}
                  aria-label={t('crm.triggerArg')}
                />
              ) : null}
              {trigger === 'signal' ? (
                <select
                  name="targ"
                  className="h-9 rounded-sm border border-line-strong bg-surface px-2"
                  aria-label={t('crm.triggerArg')}
                >
                  {SIGNAL_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {t(`work.signalNames.${k}` as MessageKey)}
                    </option>
                  ))}
                </select>
              ) : null}
              {trigger === 'stage_changed' ? (
                <select
                  name="targ"
                  className="h-9 rounded-sm border border-line-strong bg-surface px-2"
                  aria-label={t('crm.triggerArg')}
                >
                  <option value="">{t('app.common.all')}</option>
                  {stages.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label[locale]}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="act">{t('work.automations.actionLabel')}</Label>
              <Select value={action} onValueChange={(v) => setAction(v as Rule['action'])}>
                <SelectTrigger id="act">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(['assign', 'create_task', 'move_stage', 'notify'] as const).map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`crm.action.${k}`, { arg: '…' })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {action === 'create_task' ? (
                <Input
                  name="aarg"
                  required
                  maxLength={120}
                  aria-label={t('crm.actionArg')}
                  placeholder={t('work.tasks.taskTitle')}
                />
              ) : null}
              {action === 'move_stage' ? (
                <select
                  name="aarg"
                  className="h-9 rounded-sm border border-line-strong bg-surface px-2"
                  aria-label={t('crm.actionArg')}
                >
                  {stages.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label[locale]}
                    </option>
                  ))}
                </select>
              ) : null}
              {action === 'assign' || action === 'notify' ? (
                <select
                  name="aarg"
                  className="h-9 rounded-sm border border-line-strong bg-surface px-2"
                  aria-label={t('crm.actionArg')}
                >
                  {action === 'notify' ? <option value="owner">{t('crm.owner')}</option> : null}
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
            <DialogFooter>
              <Button variant="ghost" type="button" onClick={() => setBuilder(false)}>
                {t('app.common.cancel')}
              </Button>
              <Button variant="primary" type="submit">
                {t('app.common.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
