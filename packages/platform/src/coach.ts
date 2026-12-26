/**
 * Coach de démarrage (déterministe, sans coût d'IA) : à partir du métier, de l'offre et du pays,
 * propose trois cibles avec leur raison, un canal autorisé, un premier message et la requête
 * d'index à prévisualiser. Ne propose que des canaux permis ; aucune promesse de revenu.
 */
import { evaluate } from '@scoutra/compliance';
import { indexCategoriesFor } from '@scoutra/connectors';
import { isoCountrySchema, normalizeSearch } from '@scoutra/core';
import { countPlaces, type Database } from '@scoutra/db';
import { z } from 'zod';
import { TEMPLATES, type Template } from './templates';

export const coachInputSchema = z
  .object({
    profile: z.string().max(30).nullish(),
    trade: z.string().trim().max(120).optional(),
    offer: z.string().trim().min(2).max(500),
    audience: z.string().trim().max(200).optional(),
    website: z.string().max(300).optional(),
    city: z.string().trim().max(100).optional(),
    countries: z.array(isoCountrySchema).min(1).max(10),
    locale: z.enum(['fr', 'en']).default('fr'),
  })
  .strict();
export type CoachInput = z.infer<typeof coachInputSchema>;

/** Mots de l'offre ou du métier → modèles pertinents. */
const HINTS: [RegExp, string][] = [
  [/\b(site|web|application|referencement|seo)\b/, 'Agence web'],
  [/\b(marketing|publicite|reseaux sociaux|community|social media|ads)\b/, 'Marketing digital'],
  [/\b(photos?|videos?|film|drone)\b/, 'Photo et vidéo'],
  [
    /\b(aliment|legumes?|viande|poisson|boisson|farine|grossiste|food)\w*/,
    'Fournisseur alimentaire',
  ],
  [/\b(logiciel|software|saas|gestion de stock|caisse)\b/, 'Éditeur de logiciels'],
  [/\b(comptab|fiscal|accounting)\w*/, 'Comptable'],
  [/\b(assurance|insurance)\b/, 'Assurance'],
  [/\b(formation|coaching|coach|training)\b/, 'Formation'],
  [/\b(immobilier|local commercial|real estate)\b/, 'Immobilier'],
  [/\b(recrutement|recruteur|interim|staffing)\b/, 'Recrutement'],
  [/\b(nettoyage|entretien|menage|cleaning)\b/, 'Nettoyage et entretien'],
  [/\b(securite|gardiennage|security)\b/, 'Sécurité'],
  [/\b(imprim|enseigne|printing)\w*/, 'Imprimerie'],
  [/\b(solaire|solar|panneaux)\b/, 'Énergie solaire'],
  [/\b(meubles?|mobilier|furniture)\b/, 'Mobilier'],
  [/\b(design|graphi|logo)\w*/, 'Design freelance'],
];

export function templatesFor(input: Pick<CoachInput, 'trade' | 'offer'>): Template[] {
  const text = normalizeSearch(`${input.trade ?? ''} ${input.offer}`);
  const trades = HINTS.filter(([re]) => re.test(text)).map(([, t]) => t);
  const matched = trades.flatMap((trade) => TEMPLATES.filter((t) => t.trade === trade));
  // Repli : des cibles larges et fréquentes.
  const fallback = TEMPLATES.filter((t) =>
    ['web-restaurants', 'mkt-boutiques', 'compta-pme'].includes(t.id),
  );
  return [...new Set([...matched, ...fallback])];
}

function firstMessage(offer: string, target: string, lang: 'fr' | 'en') {
  return lang === 'fr'
    ? `Bonjour, je propose ${offer} à des structures comme la vôtre (${target.toLowerCase()}). Seriez-vous disponible pour un court échange cette semaine ?`
    : `Hello, I offer ${offer} to businesses like yours (${target.toLowerCase()}). Would you be open to a short call this week?`;
}

export async function coachSuggest(db: Database, input: CoachInput) {
  const country = input.countries[0]!;
  const city = input.city ? normalizeSearch(input.city) : undefined;
  // La cible dite par l'utilisateur d'abord, si l'index la comprend.
  const own = input.audience ? indexCategoriesFor(input.audience) : [];
  const candidates: {
    id: string;
    title: string;
    reason: string;
    categories: string[];
    noWebsite?: boolean;
    offer: string;
  }[] = [
    ...(own.length
      ? [
          {
            id: 'audience',
            title: input.audience!.slice(0, 80),
            reason:
              input.locale === 'fr'
                ? 'La cible que vous avez décrite.'
                : 'The audience you described.',
            categories: own,
            offer: input.offer,
          },
        ]
      : []),
    ...templatesFor(input).map((t) => ({
      id: t.id,
      title: t.title,
      reason: t.description,
      categories: t.categories,
      noWebsite: t.noWebsite,
      offer: input.offer,
    })),
  ];
  const channelFor = (): string => {
    const email = evaluate({
      recipientCountry: country,
      senderCountry: country,
      audience: 'business',
      channel: 'email',
    });
    return email.outcome === 'deny' ? 'phone' : 'email';
  };
  const scored = await Promise.all(
    candidates.slice(0, 8).map(async (c) => {
      const filters = { country, city, categories: c.categories, noWebsite: c.noWebsite };
      return { c, ...(await countPlaces(db, filters, 10_000)) };
    }),
  );
  // Les cibles présentes dans l'index d'abord, dans l'ordre de pertinence.
  const ordered = [...scored.filter((s) => s.total > 0), ...scored.filter((s) => s.total === 0)];
  return ordered.slice(0, 3).map(({ c, total, capped }) => {
    const n = capped ? `${total}+` : String(total);
    const found =
      total === 0
        ? ''
        : input.locale === 'fr'
          ? ` ${n} établissements dans l’index.`
          : ` ${n} businesses in the index.`;
    return {
      id: c.id,
      title: input.city ? `${c.title} — ${input.city}` : c.title,
      reason: `${c.reason}${found}`,
      playbook: 'local_business',
      channel: channelFor(),
      firstMessage: firstMessage(c.offer, c.title, input.locale),
      countries: input.countries,
      target: {
        country,
        category: c.categories,
        ...(input.city ? { city: input.city } : {}),
        ...(c.noWebsite ? { noWebsite: true } : {}),
      },
    };
  });
}
