import { getT } from '@/lib/i18n/server';

const STEPS = ['keys', 'build', 'collect', 'sign', 'deliver', 'renew', 'rotate'] as const;
const COMMANDS: Partial<Record<(typeof STEPS)[number], string>> = {
  keys: 'pnpm -s license keygen --kid k2027 --out ~/scoutra-cles',
  build:
    'SCOUTRA_LICENSE_BUILD_KEYS=\'{"k2027":"<clé publique>"}\' docker compose build web worker',
  sign: 'pnpm -s license sign --key ~/scoutra-cles/k2027.key --kid k2027 --org "Client SARL" \\\n  --org-id <uuid> --country ML --max-users 5 --days 365',
};

/** Aide-mémoire des licences pays. Aucune clé n'est manipulée ici : tout se fait hors ligne. */
export default async function OperatorLicensesPage() {
  const { t } = await getT();
  return (
    <>
      <div>
        <h1 className="t-title">{t('ui.licenseHelp.title')}</h1>
        <p className="mt-1 max-w-[70ch] text-copy-14 text-ink-3">{t('ui.licenseHelp.lede')}</p>
      </div>
      <p className="max-w-[70ch] rounded-lg border border-warn/25 bg-warn-soft px-4 py-3 text-copy-14 text-warn">
        {t('ui.licenseHelp.warning')}
      </p>
      <ol className="grid max-w-[900px] gap-4">
        {STEPS.map((step, i) => (
          <li key={step} className="rounded-xl border border-line bg-surface p-5">
            <h2 className="t-heading-16">
              {i + 1}. {t(`ui.licenseHelp.steps.${step}.title`)}
            </h2>
            <p className="mt-1 max-w-[70ch] text-copy-14 text-ink-2">
              {t(`ui.licenseHelp.steps.${step}.body`)}
            </p>
            {COMMANDS[step] ? (
              <pre className="mt-3 overflow-x-auto rounded-md bg-canvas p-3 text-label-12">
                <code>{COMMANDS[step]}</code>
              </pre>
            ) : null}
          </li>
        ))}
      </ol>
      <p className="text-label-13 text-ink-3">{t('ui.licenseHelp.more')}</p>
    </>
  );
}
