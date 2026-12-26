import type { uiFr } from './ui.fr';

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

export const uiEn: Widen<typeof uiFr> = {
  theme: {
    toggle: 'Toggle light / dark',
    switch: 'Switch to {theme} theme',
    light: 'light',
    dark: 'dark',
    system: 'system',
  },
  spaces: {
    home: 'Home',
    homeHint: 'Your day: priorities, messages, calendar.',
    prospect: 'Prospect',
    prospectHint: 'Describe a target and let the agents search.',
    base: 'Base',
    baseHint: 'Delivered prospects, qualified leads, contacts.',
    engage: 'Engage',
    engageHint: 'Pipeline, sequences and automations.',
    steer: 'Steer',
    steerHint: 'Results, team and exports.',
    orgRail: 'Settings',
    org: 'Organization',
    orgHint: 'Integrations, compliance, settings and help.',
  },
  nav: {
    newSearch: 'New search',
  },
  shell: {
    spaces: 'Spaces',
    hidePanel: 'Hide panel ( [ )',
    showPanel: 'Show panel ( [ )',
    togglePanel: 'Hide or show the panel',
    commandBar: 'Search, go to, run an action…',
    more: 'More',
    creditsOfTotal: '{left} / {total}',
  },
  home: {
    askLabel: 'Describe who you are looking for',
    askPlaceholder: 'E.g. medical equipment distributors in Dakar and Abidjan, 10 to 200 employees',
    askSubmit: 'Prepare search',
    attention: 'Needs attention',
    attentionHint: 'Running agents, today’s follow-ups and signals, most urgent first.',
    attentionEmpty: 'Nothing waiting',
    attentionEmptyBody:
      'No search running, no follow-up today, no recent signal. Describe a target to put the agents to work.',
    taskKind: 'Follow-up',
    team: 'Team, last 30 days',
    teamEmpty: 'Results per member will appear after the first deliveries.',
    member: 'Member',
    health: 'Organization status',
    health2fa: 'Two-factor authentication (you)',
    healthProfile: 'Organization profile',
    healthLicense: 'License',
    on: 'On',
    off: 'Turn on',
    complete: 'Complete',
    incomplete: 'Incomplete',
    openValue: 'open in the pipeline',
    scopeTeam: 'Team, last 30 days',
    scopeOwn: 'Your prospects, last 30 days',
    repliesOf: '{n} replies out of {total} sent',
    creditsNote: 'Balance this month',
    viewerNote: 'Read-only access: you can view the team’s results but not change them.',
    licenseNoCredits: 'Self-hosted license: no credits, usage is not billed.',
  },
  landing: {
    heroTitle: 'Your next customers, wherever they are.',
    ledgerTitle: 'Search log',
    demoQuery:
      'Private clinics and medical equipment distributors in Dakar, Abidjan, Lyon, Houston and Casablanca, 10 to 200 employees',
    analysedOf: 'out of {n} analysed',
    resultsCaption: 'Top prospects from the demo search',
    colProspect: 'Prospect',
    colCity: 'City',
    colScore: 'Score',
    whyTop:
      'Why 94: exact sector, procurement director identified, new wing opened in 2026, orders still placed by phone.',
    navCoverage: 'Coverage',
    navFaq: 'Questions',
    coverageTitle: 'Prospecting without borders, with each country’s rules.',
    coverageLede:
      'Dakar, Lagos, Paris, Toronto or São Paulo: one search can target a city, a country or several continents. The agents pick the allowed sources and permitted channels country by country.',
    regions: {
      africa: {
        name: 'Africa',
        body: 'West, North, East and Southern Africa: maps, public directories, organization websites, public tenders.',
      },
      europe: {
        name: 'Europe',
        body: 'Company registries (SIRENE, Companies House, OpenCorporates), maps, websites, TED public tenders.',
      },
      americas: {
        name: 'Americas',
        body: 'United States, Canada and Latin America: SEC EDGAR, SAM.gov, Google Places, OpenStreetMap, websites.',
      },
      world: {
        name: 'Middle East and beyond',
        body: 'Gulf, India, Australia, Singapore: organization websites, maps and public business pages.',
      },
    },
    coverageFoot:
      'Examples of covered countries. The exact sources and channels depend on the target’s country and your organization’s country.',
    whoTry: 'Try this search',
    finalTitle: 'Describe your next target. The agents handle the rest.',
  },
  live: { done: 'Done', run: 'Working…', wait: 'Waiting' },
};
