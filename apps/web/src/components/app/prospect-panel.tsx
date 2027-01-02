'use client';
import * as React from 'react';
import {
  Copy,
  Send,
  MessageSquareReply,
  RefreshCw,
  ExternalLink,
  Mail,
  Phone,
  Globe,
} from 'lucide-react';
import {
  Badge,
  Button,
  CountryCode,
  Input,
  Label,
  Segmented,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Status,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from '@scoutra/ui';
import type { MessageKey } from '@scoutra/i18n';
import { useFormat, useLocale, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import { safeHref } from '@/lib/safe-url';
import { useMembers, useStages } from '@/lib/use-refs';
import type { ApiActivity, ApiProspectDetail } from '@/lib/api-types';
import { usePerm } from './app-provider';
import { ProspectActions } from './prospect-actions';

type Detail = ApiProspectDetail & {
  prospect: ApiProspectDetail['prospect'] & {
    stage?: string;
    qualification?: string;
    ownerUserId?: string | null;
    valueAmount?: number | null;
    deliveredAt?: string | null;
    individual?: boolean;
  };
};

/** Fiche prospect réelle : score expliqué, coordonnées, étape/propriétaire/qualification, messages, historique. */
export function ProspectPanel({
  id,
  onClose,
  onChanged,
}: {
  id: string | null;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const fmt = useFormat();
  const { can } = usePerm();
  const detail = useApi<Detail>(id ? `/api/prospects/${id}` : null);
  const acts = useApi<{ items: ApiActivity[] }>(id ? `/api/prospects/${id}/activities` : null);
  const stages = useStages(!!id);
  const members = useMembers(!!id && can('prospect:assign'));
  const [note, setNote] = React.useState('');
  const [reply, setReply] = React.useState('');
  const d = detail.data;

  const patch = async (body: Record<string, unknown>, ok?: string) => {
    if (!id) return;
    const r = await apiSend(`/api/prospects/${id}`, 'PATCH', body);
    if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
    toast(ok ?? t('crm.saved'));
    detail.reload();
    acts.reload();
    onChanged?.();
  };
  const msgAction = async (mid: string, body: Record<string, unknown>, ok: string) => {
    const r = await apiSend(`/api/messages/${mid}`, 'PATCH', body);
    if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
    toast(ok);
    detail.reload();
    acts.reload();
  };
  const bounce = async (contactId: string) => {
    const r = await apiSend<{ results: { status: string; credits: number }[] }>(
      '/api/bounces',
      'POST',
      { contactId },
    );
    if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
    const first = r.data.results[0];
    toast(
      first?.status === 'refunded' || first?.status === 'partial'
        ? t('quality.bounce.refunded', { credits: first.credits })
        : first
          ? t(`quality.bounce.status.${first.status}` as MessageKey)
          : t('quality.bounce.none'),
    );
    detail.reload();
    onChanged?.();
  };
  const icon: Record<string, typeof Mail> = { email: Mail, phone: Phone };
  const max = d?.score
    ? Math.max(1, ...d.score.reasons.map((r) => r.max || Math.abs(r.points)))
    : 1;
  const msg = d?.messages.find((m) => m.status !== 'discarded');
  const acting = can('message:write') || can('contact:write');

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent closeLabel={t('app.common.close')} aria-describedby={undefined}>
        {!d ? (
          <div className="grid gap-3 p-5" aria-busy="true">
            <SheetTitle className="sr-only">{t('app.prospect.title')}</SheetTitle>
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-4 w-3/4" />
            {detail.error ? <p className="text-copy-14 text-bad">{t('crm.loadError')}</p> : null}
          </div>
        ) : (
          <>
            <SheetHeader>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <SheetTitle className="truncate">{d.prospect.displayName}</SheetTitle>
                  <SheetDescription className="flex flex-wrap items-center gap-1.5">
                    {[d.prospect.city, d.prospect.websiteDomain].filter(Boolean).join(', ')}
                    {d.prospect.countryCode ? (
                      <CountryCode
                        code={d.prospect.countryCode}
                        title={fmt.country(d.prospect.countryCode)}
                      />
                    ) : null}
                  </SheetDescription>
                </div>
                {d.score ? (
                  <p className="shrink-0 text-[32px] font-semibold leading-8 tracking-[-0.03em] tnum">
                    {d.score.value}
                    <small className="ml-0.5 text-[13px] font-medium tracking-normal text-ink-3">
                      /100
                    </small>
                  </p>
                ) : null}
              </div>
              {d.indexChange ? (
                <p className="mt-2">
                  <Badge tone="outline">
                    {t(`quality.indexChange.${d.indexChange.change}`, {
                      release: d.indexChange.release,
                    })}
                  </Badge>
                </p>
              ) : null}
              {can('prospect:write') ? (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="grid gap-1">
                    <Label htmlFor="pp-stage">{t('crm.stage')}</Label>
                    <Select
                      value={d.prospect.stage ?? 'new'}
                      onValueChange={(v) => void patch({ stage: v })}
                    >
                      <SelectTrigger id="pp-stage" className="h-8">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {stages.map((s) => (
                          <SelectItem key={s.key} value={s.key}>
                            {s.label[locale]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {can('prospect:assign') ? (
                    <div className="grid gap-1">
                      <Label htmlFor="pp-owner">{t('crm.owner')}</Label>
                      <Select
                        value={d.prospect.ownerUserId ?? 'none'}
                        onValueChange={(v) => void patch({ ownerUserId: v === 'none' ? null : v })}
                      >
                        <SelectTrigger id="pp-owner" className="h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">{t('crm.unassigned')}</SelectItem>
                          {members.map((m) => (
                            <SelectItem key={m.userId} value={m.userId}>
                              {m.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : null}
                  <div className="sm:col-span-2">
                    <Segmented
                      size="sm"
                      label={t('work.base.colQualif')}
                      value={(d.prospect.qualification as 'unqualified') ?? 'unqualified'}
                      onChange={(v) => void patch({ qualification: v })}
                      options={(['unqualified', 'qualified', 'disqualified'] as const).map((q) => ({
                        value: q,
                        label: t(`crm.qualification.${q}`),
                      }))}
                    />
                  </div>
                </div>
              ) : null}
            </SheetHeader>
            <Tabs defaultValue="score" className="flex min-h-0 flex-1 flex-col">
              <TabsList className="px-5">
                <TabsTrigger value="score">
                  {t('app.prospect.whyScore', { n: d.score?.value ?? '—' })}
                </TabsTrigger>
                <TabsTrigger value="message">{t('app.prospect.message')}</TabsTrigger>
                <TabsTrigger value="history">{t('crm.activityTab')}</TabsTrigger>
                {acting ? <TabsTrigger value="actions">{t('hub.fiche.tab')}</TabsTrigger> : null}
              </TabsList>
              <SheetBody>
                <TabsContent value="score" className="grid gap-6">
                  {d.score ? (
                    <ul className="grid gap-2.5">
                      {d.score.reasons.map((r, i) => (
                        <li
                          key={i}
                          className="grid grid-cols-[minmax(0,1fr)_72px_40px] items-center gap-3 text-[13px] sm:grid-cols-[minmax(0,1fr)_96px_40px]"
                        >
                          <span className="text-ink-2">
                            {r.finding.replace(/_/g, ' ')}
                            {r.params ? ` : ${Object.values(r.params).join(', ')}` : ''}
                          </span>
                          <span className="relative h-2.5 rounded-[2px] bg-sunken" aria-hidden>
                            <i
                              className="absolute inset-y-0 left-0 rounded-r-[4px] bg-accent"
                              style={{ width: `${(Math.max(0, r.points) / max) * 100}%` }}
                            />
                          </span>
                          <span className="text-right font-semibold tnum">
                            {r.points > 0 ? `+${r.points}` : r.points}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <section className="grid gap-2">
                    <h3 className="t-heading-16">{t('app.prospect.contact')}</h3>
                    {d.contacts.length === 0 ? (
                      <p className="text-copy-14 text-ink-3">{t('app.prospect.noEmail')}</p>
                    ) : (
                      <ul className="divide-y divide-line rounded-md border border-line">
                        {d.contacts.map((c) => {
                          const I = icon[c.channel] ?? Globe;
                          return (
                            <li
                              key={c.id}
                              className="flex items-center gap-3 px-3 py-2.5 text-copy-14"
                            >
                              <I className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
                              <span className="min-w-0 flex-1 truncate">{c.value}</span>
                              <span className="text-right text-label-12 text-ink-3">
                                {c.revealed ? (
                                  <>
                                    {t(`quality.levels.${c.verification}`)}
                                    <br />
                                    {c.verifiedAt
                                      ? t('quality.checkedOn', {
                                          date: new Date(c.verifiedAt).toLocaleDateString(fmt.tag),
                                        })
                                      : t('quality.neverChecked')}
                                  </>
                                ) : (
                                  t('live.masked')
                                )}
                              </span>
                              {c.revealed &&
                              c.verification !== 'invalid' &&
                              (c.channel === 'email' || c.channel === 'phone') &&
                              can('prospect:write') ? (
                                <Button size="sm" variant="ghost" onClick={() => void bounce(c.id)}>
                                  {t(`quality.bounce.${c.channel}`)}
                                </Button>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <p className="flex flex-wrap gap-1.5">
                      {d.channels.map((c) => (
                        <Badge key={c.channel} tone="outline">
                          {t(`app.channels.${c.channel}` as MessageKey)},{' '}
                          {t(`crm.outcome.${c.outcome}` as MessageKey)}
                        </Badge>
                      ))}
                    </p>
                  </section>
                  <section className="grid gap-2">
                    <h3 className="t-heading-16">{t('app.prospect.provenance')}</h3>
                    <ul className="grid divide-y divide-line rounded-md border border-line text-copy-14">
                      {Object.entries(d.evidence).flatMap(([field, list]) =>
                        list.map((e, i) => {
                          const href = safeHref(e.url);
                          return (
                            <li
                              key={`${field}-${i}`}
                              className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2"
                            >
                              <code className="text-label-12 text-ink-3">{field}</code>
                              <span>{e.source}</span>
                              <span className="text-label-12 text-ink-3">
                                {t('app.prospect.collected', {
                                  date: new Date(e.collectedAt).toLocaleDateString(fmt.tag),
                                })}
                                , {t(`app.legal.${e.legalBasis}` as MessageKey)}
                                {e.license
                                  ? `, ${t('quality.license', { license: e.license })}`
                                  : null}
                              </span>
                              {href ? (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer nofollow"
                                  className="ml-auto inline-flex items-center gap-1 text-label-12 text-accent-text hover:underline"
                                >
                                  <ExternalLink
                                    className="size-3.5"
                                    strokeWidth={1.75}
                                    aria-hidden
                                  />
                                  {new URL(href).hostname}
                                </a>
                              ) : null}
                            </li>
                          );
                        }),
                      )}
                    </ul>
                  </section>
                </TabsContent>
                <TabsContent value="message" className="grid gap-3">
                  {!msg ? (
                    <p className="text-copy-14 text-ink-3">{t('crm.empty.inbox')}</p>
                  ) : (
                    <>
                      <p className="flex items-center gap-2 text-label-13 font-normal text-ink-3">
                        <Status
                          tone={
                            msg.status === 'replied'
                              ? 'ok'
                              : msg.status === 'sent_manually'
                                ? 'ok'
                                : 'none'
                          }
                        >
                          {t(`crm.msgStatus.${msg.status}` as MessageKey)}
                        </Status>
                        {t('crm.sentInfo')}
                      </p>
                      {msg.subject ? (
                        <p className="text-label-14 font-semibold">{msg.subject}</p>
                      ) : null}
                      <p className="whitespace-pre-line rounded-md border border-line bg-canvas px-3 py-2.5 text-copy-14">
                        {msg.body}
                      </p>
                      {msg.footer ? (
                        <p className="text-label-12 font-normal text-ink-3">
                          {t('live.footer')} : {msg.footer}
                        </p>
                      ) : null}
                      {can('message:write') ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            onClick={async () => {
                              await navigator.clipboard.writeText(
                                `${msg.subject ?? ''}\n\n${msg.body}\n\n${msg.footer ?? ''}`.trim(),
                              );
                              void msgAction(
                                msg.id,
                                { status: 'copied' },
                                t('app.prospect.messageCopied'),
                              );
                            }}
                          >
                            <Copy aria-hidden strokeWidth={1.75} />
                            {t('crm.copyAndMark')}
                          </Button>
                          <Button
                            variant="primary"
                            disabled={msg.status === 'sent_manually' || msg.status === 'replied'}
                            onClick={() =>
                              void msgAction(
                                msg.id,
                                { status: 'sent_manually' },
                                t('crm.msgStatus.sent_manually'),
                              )
                            }
                          >
                            <Send aria-hidden strokeWidth={1.75} />
                            {t('crm.markSent')}
                          </Button>
                          <Button
                            variant="ghost"
                            disabled={msg.status === 'sent_manually' || msg.status === 'replied'}
                            onClick={async () => {
                              const r = await apiSend(
                                `/api/messages/${msg.id}/regenerate`,
                                'POST',
                                { language: locale },
                              );
                              if (r.error)
                                return toast(r.error.message || t('auth.errors.unknown'));
                              toast(t('crm.regenerated'));
                              detail.reload();
                            }}
                          >
                            <RefreshCw aria-hidden strokeWidth={1.75} />
                            {t('crm.regenerate')}
                          </Button>
                        </div>
                      ) : null}
                      {can('message:write') && msg.status === 'sent_manually' ? (
                        <form
                          className="grid gap-2 border-t border-line pt-3"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void msgAction(
                              msg.id,
                              { status: 'replied', replyText: reply },
                              t('crm.msgStatus.replied'),
                            );
                            setReply('');
                          }}
                        >
                          <Label htmlFor="pp-reply">{t('crm.replyText')}</Label>
                          <Textarea
                            id="pp-reply"
                            rows={3}
                            value={reply}
                            onChange={(e) => setReply(e.target.value)}
                            required
                          />
                          <Button type="submit" className="justify-self-start">
                            <MessageSquareReply aria-hidden strokeWidth={1.75} />
                            {t('crm.logReply')}
                          </Button>
                        </form>
                      ) : null}
                    </>
                  )}
                </TabsContent>
                {acting ? (
                  <TabsContent value="actions">
                    <ProspectActions
                      key={d.prospect.id}
                      prospect={d.prospect}
                      channels={d.channels}
                      onChanged={() => {
                        detail.reload();
                        acts.reload();
                        onChanged?.();
                      }}
                    />
                  </TabsContent>
                ) : null}
                <TabsContent value="history" className="grid gap-3">
                  {can('prospect:write') ? (
                    <form
                      className="flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (note.trim()) void patch({ note: note.trim() }, t('crm.noteSaved'));
                        setNote('');
                      }}
                    >
                      <Input
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder={t('crm.note')}
                        aria-label={t('crm.note')}
                        maxLength={2000}
                      />
                      <Button type="submit">{t('app.common.save')}</Button>
                    </form>
                  ) : null}
                  {!acts.data?.items.length ? (
                    <p className="text-copy-14 text-ink-3">{t('crm.empty.activity')}</p>
                  ) : (
                    <ol className="border-l border-line pl-4">
                      {acts.data.items.map((a) => (
                        <li
                          key={a.id}
                          className="relative pb-3 text-copy-14 before:absolute before:-left-[21px] before:top-1.5 before:size-2 before:rounded-full before:bg-line-strong"
                        >
                          <p className="font-medium">
                            {t(`crm.activity.${a.type}` as MessageKey)}
                            {typeof a.payload.to === 'string'
                              ? ` : ${a.payload.to}`
                              : typeof a.payload.text === 'string'
                                ? ` : ${a.payload.text}`
                                : ''}
                          </p>
                          <p className="text-label-12 font-normal text-ink-3">
                            {a.actorName ?? '—'},{' '}
                            {new Date(a.at).toLocaleString(fmt.tag, {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </TabsContent>
              </SheetBody>
            </Tabs>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
