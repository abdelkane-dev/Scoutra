'use client';
import * as React from 'react';
import { addMonths, monthsCovering } from '@scoutra/billing/periods';
import { PLANS, PLAN_CODES, type PlanCode } from '@scoutra/billing/plans';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
  toast,
} from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import type { MessageKey } from '@scoutra/i18n';
import { apiSend } from '@/lib/api';

export interface OperatorSubscription {
  plan: string;
  status: string;
  seats: number;
  periodStart: string;
  periodEnd: string;
  contractStart: string | null;
  contractEnd: string | null;
  provider: string;
  reference: string | null;
}

type Action = 'assign' | 'renew' | 'cancel';
const select =
  'h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-copy-14 text-ink';
const today = () => new Date().toISOString().slice(0, 10);
const clamp = (v: string, min: number, max: number) =>
  Math.max(min, Math.min(max, Number(v) || min));

/** Attribuer, renouveler ou résilier une formule payée hors ligne. */
export function PlanDialog({
  orgId,
  subscription,
  open,
  onOpenChange,
  onDone,
}: {
  orgId: string;
  subscription: OperatorSubscription | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const manual =
    subscription?.provider === 'manual' && subscription.status !== 'canceled' ? subscription : null;
  const [action, setAction] = React.useState<Action>('assign');
  const [plan, setPlan] = React.useState<PlanCode>('research');
  const [seats, setSeats] = React.useState(1);
  const [start, setStart] = React.useState(today);
  const [months, setMonths] = React.useState(1);
  const [when, setWhen] = React.useState<'now' | 'period_end'>('period_end');
  const [reference, setReference] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  // Clé d'idempotence générée à l'ouverture : un double clic n'agit qu'une fois.
  const requestId = React.useMemo(() => (open ? crypto.randomUUID() : ''), [open]);

  const paid = action === 'renew' || (action === 'assign' && plan !== 'free');
  const extraSeats = PLANS[plan].extraSeatPriceUsd !== null;
  // « Aujourd'hui » part de l'instant présent ; un jour passé, de minuit UTC.
  const startDate = start === today() ? new Date() : new Date(`${start}T00:00:00Z`);
  const date = (d: Date) =>
    d.toLocaleDateString(fmt.tag, { day: 'numeric', month: 'long', year: 'numeric' });
  let preview: string | null = null;
  if (action === 'assign' && plan !== 'free' && !Number.isNaN(startDate.getTime()))
    preview = t('ui.operator.planUntil', { date: date(addMonths(startDate, months)) });
  if (action === 'renew' && manual?.contractStart && manual.contractEnd) {
    const from = new Date(manual.contractStart);
    const total = monthsCovering(from, new Date(manual.contractEnd)) + months;
    preview = t('ui.operator.planNewEnd', { date: date(addMonths(from, total)) });
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3 || (paid && reference.trim().length < 3))
      return setErr(t('ui.operator.planMissing'));
    const common = { action, reason: reason.trim(), requestId };
    const body =
      action === 'cancel'
        ? { ...common, when }
        : action === 'renew'
          ? { ...common, months, reference: reference.trim() }
          : plan === 'free'
            ? { ...common, plan }
            : {
                ...common,
                plan,
                months,
                startsAt: startDate.toISOString(),
                reference: reference.trim(),
                ...(extraSeats ? { seats: Math.max(seats, PLANS[plan].includedSeats) } : {}),
              };
    setBusy(true);
    setErr(null);
    const r = await apiSend<{ applied: boolean }>(
      `/api/operator/organizations/${orgId}/subscription`,
      'POST',
      body,
    );
    setBusy(false);
    if (r.error) {
      return setErr(
        r.error.reason
          ? t(`ui.operator.planErrors.${r.error.reason}` as MessageKey)
          : r.error.message || t('ui.operator.errGeneric'),
      );
    }
    toast(t(r.data?.applied === false ? 'ui.operator.planReplayed' : 'ui.operator.planDone'));
    onOpenChange(false);
    setReason('');
    setReference('');
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('app.common.close')}>
        <DialogHeader>
          <DialogTitle>{t('ui.operator.plan')}</DialogTitle>
          <DialogDescription>{t('ui.operator.planLede')}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          {manual ? (
            <div className="grid gap-1.5">
              <Label htmlFor="p-action">{t('ui.operator.planAction')}</Label>
              <select
                id="p-action"
                className={select}
                value={action}
                onChange={(e) => setAction(e.target.value as Action)}
              >
                <option value="assign">{t('ui.operator.planAssign')}</option>
                <option value="renew">{t('ui.operator.planRenew')}</option>
                <option value="cancel">{t('ui.operator.planCancel')}</option>
              </select>
            </div>
          ) : null}
          {action === 'assign' ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="p-plan">{t('ui.operator.planField')}</Label>
                <select
                  id="p-plan"
                  className={select}
                  value={plan}
                  onChange={(e) => {
                    const next = e.target.value as PlanCode;
                    setPlan(next);
                    setSeats(PLANS[next].includedSeats);
                  }}
                >
                  {PLAN_CODES.map((c) => (
                    <option key={c} value={c}>
                      {t(`ui.operator.planNames.${c}` as MessageKey)}
                    </option>
                  ))}
                </select>
              </div>
              {plan !== 'free' ? (
                <>
                  <div className="grid gap-1.5">
                    <Label htmlFor="p-start">{t('ui.operator.planStart')}</Label>
                    <Input
                      id="p-start"
                      type="date"
                      max={today()}
                      value={start}
                      onChange={(e) => setStart(e.target.value || today())}
                    />
                  </div>
                  {extraSeats ? (
                    <div className="grid gap-1.5">
                      <Label htmlFor="p-seats">{t('ui.operator.planSeats')}</Label>
                      <Input
                        id="p-seats"
                        type="number"
                        min={PLANS[plan].includedSeats}
                        max={500}
                        value={seats}
                        onChange={(e) =>
                          setSeats(clamp(e.target.value, PLANS[plan].includedSeats, 500))
                        }
                        className="tnum"
                      />
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
          {paid ? (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="p-months">{t('ui.operator.planMonths')}</Label>
                <Input
                  id="p-months"
                  type="number"
                  min={1}
                  max={12}
                  value={months}
                  onChange={(e) => setMonths(clamp(e.target.value, 1, 12))}
                  className="tnum"
                />
                {preview ? <p className="text-label-12 text-ink-3">{preview}</p> : null}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="p-ref">{t('ui.operator.planReference')}</Label>
                <Input
                  id="p-ref"
                  value={reference}
                  maxLength={200}
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
            </>
          ) : null}
          {action === 'cancel' ? (
            <div className="grid gap-1.5">
              <Label htmlFor="p-when">{t('ui.operator.planWhen')}</Label>
              <select
                id="p-when"
                className={select}
                value={when}
                onChange={(e) => setWhen(e.target.value as 'now' | 'period_end')}
              >
                <option value="period_end">{t('ui.operator.planPeriodEnd')}</option>
                <option value="now">{t('ui.operator.planNow')}</option>
              </select>
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="p-reason">{t('ui.operator.reason')}</Label>
            <Textarea
              id="p-reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {err ? (
            <p role="alert" className="text-label-13 text-bad">
              {err}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" variant="primary" disabled={busy}>
              {t('ui.operator.planConfirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
