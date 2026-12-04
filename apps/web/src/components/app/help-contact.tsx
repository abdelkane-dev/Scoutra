'use client';
import * as React from 'react';
import {
  Button,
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
  Textarea,
  toast,
} from '@scoutra/ui';
import { useT } from '@/lib/i18n/client';
import { apiSend } from '@/lib/api';

/** Contact du support : POST /api/support (5 par heure). */
export function HelpContact() {
  const t = useT();
  const [category, setCategory] = React.useState('question');
  const [busy, setBusy] = React.useState(false);
  return (
    <Panel className="self-start">
      <PanelHeader>
        <PanelTitle>{t('prefs.help.contact')}</PanelTitle>
      </PanelHeader>
      <form
        className="grid gap-4 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          setBusy(true);
          const r = await apiSend('/api/support', 'POST', {
            category,
            subject: String(f.get('subject')),
            message: String(f.get('message')),
          });
          setBusy(false);
          if (r.error) return toast(r.error.message || t('auth.errors.unknown'));
          form.reset();
          toast(t('prefs.help.sent'));
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="h-cat">{t('crm.supportCategory')}</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger id="h-cat">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(['question', 'bug', 'billing', 'privacy', 'other'] as const).map((c) => (
                <SelectItem key={c} value={c}>
                  {t(`crm.supportCats.${c}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Field id="h-subject" label={t('prefs.help.subject')}>
          <Input name="subject" required maxLength={150} />
        </Field>
        <Field id="h-message" label={t('prefs.help.message')}>
          <Textarea name="message" rows={5} required maxLength={5000} />
        </Field>
        <Button type="submit" variant="primary" disabled={busy} className="justify-self-start">
          {t('prefs.help.send')}
        </Button>
      </form>
      <p className="border-t border-line px-4 py-3 text-label-12 font-normal text-ink-3">
        {t('prefs.help.shortcuts')} : {t('prefs.help.shortcutsLede')}
      </p>
    </Panel>
  );
}
