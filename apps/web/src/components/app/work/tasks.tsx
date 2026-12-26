'use client';
import * as React from 'react';
import { Plus, Mail, Phone, MessageCircle, CalendarClock } from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from '@scoutra/ui';
import { useFormat, useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import type { ApiTask } from '@/lib/api-types';
import { usePerm } from '../app-provider';
import { Loading, err } from './shared';

/* ---------------- Tâches et agenda ---------------- */
interface AgendaItem {
  id: string;
  title: string;
  kind: string;
  start: string;
  end: string;
  who: string | null;
  prospectId: string | null;
  prospectName: string | null;
  done: boolean;
}
const typeIcon: Record<string, typeof Mail> = {
  email: Mail,
  call: Phone,
  whatsapp: MessageCircle,
  meeting: CalendarClock,
};
function monday(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
export function TasksView() {
  const t = useT();
  const fmt = useFormat();
  const { can } = usePerm();
  const tasks = useApi<{ items: ApiTask[] }>('/api/tasks?status=open&limit=200');
  const week = React.useMemo(() => monday(), []);
  const weekEnd = new Date(week.getTime() + 7 * 864e5);
  const agenda = useApi<{ items: AgendaItem[] }>(
    `/api/agenda?from=${week.toISOString()}&to=${weekEnd.toISOString()}`,
  );
  const [create, setCreate] = React.useState(false);
  const [kind, setKind] = React.useState('follow_up');
  const items = tasks.data?.items ?? [];
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const tomorrow = new Date(today.getTime() + 864e5);
  const group = (x: ApiTask) =>
    x.overdue
      ? 'overdue'
      : !x.dueAt
        ? 'later'
        : new Date(x.dueAt) <= today
          ? 'today'
          : new Date(x.dueAt) <= tomorrow
            ? 'tomorrow'
            : 'later';
  const days = Array.from({ length: 7 }, (_, i) => new Date(week.getTime() + i * 864e5));
  const hours = Array.from({ length: 10 }, (_, i) => 8 + i);
  return (
    <Tabs defaultValue="list" className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="flex flex-wrap items-center gap-3">
        <TabsList className="border-0">
          <TabsTrigger value="list">{t('app.common.list')}</TabsTrigger>
          <TabsTrigger value="agenda">{t('app.common.calendar')}</TabsTrigger>
        </TabsList>
        <span className="flex-1" />
        {can('task:write') ? (
          <Button variant="primary" onClick={() => setCreate(true)}>
            <Plus aria-hidden strokeWidth={1.75} />
            {t('work.tasks.newTask')}
          </Button>
        ) : null}
      </div>
      {items.length ? (
        <section
          aria-label={t('ui.tasks.summary')}
          className="grid grid-cols-2 overflow-hidden rounded-xl border border-line bg-line [gap:1px] sm:grid-cols-4"
        >
          {(['overdue', 'today', 'tomorrow', 'later'] as const).map((g) => (
            <div key={g} className="grid gap-2 bg-surface px-5 py-4">
              <p
                className={cn(
                  'flex items-center gap-2 text-label-13 font-normal',
                  g === 'overdue' ? 'text-bad' : 'text-ink-2',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'size-1.5 rounded-full',
                    g === 'overdue' ? 'bg-bad' : g === 'today' ? 'bg-accent' : 'bg-line-strong',
                  )}
                />
                {t(`ui.tasks.${g}`)}
              </p>
              <p className="t-figure">{items.filter((x) => group(x) === g).length}</p>
            </div>
          ))}
        </section>
      ) : null}
      <TabsContent value="list" className="grid gap-4">
        {tasks.loading || tasks.error ? (
          <Loading error={tasks.error} reload={tasks.reload} />
        ) : items.length === 0 ? (
          <Panel>
            <EmptyState art="calendar" title={t('crm.empty.tasks')}>
              {t('crm.empty.tasksBody')}
            </EmptyState>
          </Panel>
        ) : (
          (['overdue', 'today', 'tomorrow', 'later'] as const).map((g) => {
            const list = items.filter((x) => group(x) === g);
            if (!list.length) return null;
            return (
              <section key={g} aria-labelledby={`g-${g}`}>
                <h2
                  id={`g-${g}`}
                  className={cn(
                    'mb-2 flex items-center gap-2 text-label-13',
                    g === 'overdue' ? 'text-bad' : 'text-ink-3',
                  )}
                >
                  {t(`work.tasks.groups.${g}`)}
                  <span className="tnum">{list.length}</span>
                </h2>
                <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                  {list.map((task) => {
                    const Icon = typeIcon[task.kind] ?? CalendarClock;
                    return (
                      <li
                        key={task.id}
                        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_200px_140px_100px]"
                      >
                        <Checkbox
                          disabled={!can('task:write')}
                          aria-label={`${t('work.tasks.done')} : ${task.title}`}
                          onCheckedChange={async (v) => {
                            if (v !== true) return;
                            const r = await apiSend(`/api/tasks/${task.id}`, 'PATCH', {
                              status: 'done',
                            });
                            if (r.error) return err(t, r.error);
                            toast(t('home.taskDone'));
                            tasks.reload();
                          }}
                        />
                        <span className="flex min-w-0 items-center gap-2">
                          <Icon
                            className="size-4 shrink-0 text-ink-3"
                            strokeWidth={1.75}
                            aria-hidden
                          />
                          <span className="truncate text-label-14">{task.title}</span>
                          {task.source !== 'manual' ? (
                            <Badge tone="outline">{task.source}</Badge>
                          ) : null}
                        </span>
                        <span className="truncate text-label-13 font-normal text-ink-2 max-sm:hidden">
                          {task.prospectName ?? '—'}
                        </span>
                        <span className="truncate text-label-13 font-normal text-ink-2 max-sm:hidden">
                          {task.assigneeName ?? '—'}
                        </span>
                        <time
                          className={cn(
                            'text-right text-label-13 tnum',
                            task.overdue ? 'text-bad' : 'text-ink-3',
                          )}
                        >
                          {task.dueAt
                            ? new Date(task.dueAt).toLocaleString(fmt.tag, {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '—'}
                        </time>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })
        )}
      </TabsContent>
      <TabsContent value="agenda">
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <p className="border-b border-line px-4 py-2.5 text-label-14 font-semibold">
            {t('crm.week', {
              date: week.toLocaleDateString(fmt.tag, { day: 'numeric', month: 'long' }),
            })}
          </p>
          {agenda.data && agenda.data.items.length === 0 ? (
            <p className="px-4 py-3 text-copy-14 text-ink-3">{t('crm.empty.agenda')}</p>
          ) : null}
          <div className="grid min-w-[880px] grid-cols-[56px_repeat(7,minmax(0,1fr))]">
            <div />
            {days.map((d) => (
              <div
                key={d.toISOString()}
                className="border-b border-l border-line px-2 py-2 text-label-13"
              >
                {d.toLocaleDateString(fmt.tag, { weekday: 'short', day: 'numeric' })}
              </div>
            ))}
            <div className="relative col-span-8 grid grid-cols-[56px_repeat(7,minmax(0,1fr))]">
              <div>
                {hours.map((h) => (
                  <div
                    key={h}
                    className="h-12 border-b border-line pr-2 pt-1 text-right text-label-12 font-normal text-ink-3 tnum"
                  >{`${h}:00`}</div>
                ))}
              </div>
              {days.map((d, di) => (
                <div key={di} className="relative border-l border-line">
                  {hours.map((h) => (
                    <div key={h} className="h-12 border-b border-line" />
                  ))}
                  {(agenda.data?.items ?? [])
                    .filter((e) => new Date(e.start).toDateString() === d.toDateString())
                    .map((e) => {
                      const s = new Date(e.start);
                      const en = new Date(e.end);
                      const top = Math.max(0, (s.getHours() + s.getMinutes() / 60 - 8) * 48);
                      const h = Math.max(20, ((en.getTime() - s.getTime()) / 3.6e6) * 48 - 4);
                      return (
                        <div
                          key={e.id}
                          className={cn(
                            'absolute inset-x-1 overflow-hidden rounded-sm border-l-2 border-accent bg-accent-soft px-1.5 py-1 text-label-12',
                            e.done && 'opacity-50',
                          )}
                          style={{ top: `${top + 2}px`, height: `${h}px` }}
                        >
                          <p className="truncate font-semibold">{e.title}</p>
                          <p className="truncate font-normal text-ink-2">
                            {e.prospectName ?? e.who ?? ''}
                          </p>
                        </div>
                      );
                    })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </TabsContent>
      <Dialog open={create} onOpenChange={setCreate}>
        <DialogContent closeLabel={t('app.common.close')}>
          <DialogHeader>
            <DialogTitle>{t('work.tasks.newTask')}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const due = String(f.get('due') || '');
              const r = await apiSend('/api/tasks', 'POST', {
                title: String(f.get('title')),
                kind,
                ...(due ? { dueAt: new Date(due).toISOString() } : {}),
              });
              if (r.error) return err(t, r.error);
              setCreate(false);
              toast(t('work.tasks.created'));
              tasks.reload();
              agenda.reload();
            }}
          >
            <Field id="tt" label={t('work.tasks.taskTitle')}>
              <Input name="title" required maxLength={200} />
            </Field>
            <div className="grid gap-1.5">
              <Label htmlFor="tk">{t('crm.stepKind')}</Label>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger id="tk">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    [
                      'call',
                      'email',
                      'whatsapp',
                      'meeting',
                      'follow_up',
                      'linkedin_manual',
                      'other',
                    ] as const
                  ).map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`crm.taskKinds.${k}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Field id="td" label={t('work.tasks.taskDue')}>
              <Input name="due" type="datetime-local" />
            </Field>
            <DialogFooter>
              <Button variant="ghost" type="button" onClick={() => setCreate(false)}>
                {t('app.common.cancel')}
              </Button>
              <Button variant="primary" type="submit">
                {t('app.common.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}
