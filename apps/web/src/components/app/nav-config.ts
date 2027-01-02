import {
  Home,
  Search,
  Inbox,
  ListChecks,
  Bookmark,
  BookOpen,
  Radio,
  Megaphone,
  Database,
  UserCheck,
  Contact,
  KanbanSquare,
  Workflow,
  Zap,
  BarChart3,
  Users,
  Download,
  Plug,
  ShieldCheck,
  Settings,
  FileText,
  LifeBuoy,
  Compass,
  Send,
  Gauge,
  Building2,
  CalendarDays,
  Target,
  Sparkles,
  LayoutTemplate,
  Table2,
  Code2,
  BadgeCheck,
  type LucideIcon,
} from 'lucide-react';
import type { Action } from '@scoutra/auth';
import type { MessageKey } from '@scoutra/i18n';

export interface NavItem {
  id: string;
  href: string;
  label: MessageKey;
  icon: LucideIcon;
  /** Permission(s) : l'élément est visible si l'une d'elles est accordée (ou demande la 2FA). */
  perm?: Action[];
  /** Raccourci « G puis lettre ». */
  key?: string;
  /** Compteur affiché (démonstration). */
  count?: number;
}
export interface NavSection {
  id: string;
  label: MessageKey;
  items: NavItem[];
}

export const PRIMARY: NavItem[] = [
  { id: 'home', href: '/home', label: 'app.nav.home', icon: Home, key: 'h' },
  {
    id: 'search',
    href: '/search',
    label: 'app.nav.search',
    icon: Search,
    perm: ['campaign:read'],
    key: 's',
  },
  {
    id: 'inbox',
    href: '/inbox',
    label: 'app.nav.inbox',
    icon: Inbox,
    perm: ['message:read'],
    key: 'm',
  },
  {
    id: 'tasks',
    href: '/tasks',
    label: 'app.nav.tasks',
    icon: ListChecks,
    perm: ['task:read'],
    key: 't',
  },
];

export const SECTIONS: NavSection[] = [
  {
    id: 'prospecting',
    label: 'app.nav.prospecting',
    items: [
      {
        id: 'saved',
        href: '/search/saved',
        label: 'app.nav.saved',
        icon: Bookmark,
        perm: ['campaign:read'],
      },
      {
        id: 'playbooks',
        href: '/playbooks',
        label: 'app.nav.playbooks',
        icon: BookOpen,
        perm: ['campaign:read'],
        key: 'y',
      },
      {
        id: 'signals',
        href: '/signals',
        label: 'app.nav.signals',
        icon: Radio,
        perm: ['signal:read'],
        key: 'i',
      },
      {
        id: 'campaigns',
        href: '/campaigns',
        label: 'app.nav.campaigns',
        icon: Megaphone,
        perm: ['campaign:read'],
        key: 'c',
      },
    ],
  },
  {
    id: 'base',
    label: 'app.nav.base',
    items: [
      {
        id: 'prospects',
        href: '/prospects',
        label: 'app.nav.prospects',
        icon: Database,
        perm: ['prospect:read'],
        key: 'b',
      },
      {
        id: 'leads',
        href: '/leads',
        label: 'app.nav.leads',
        icon: UserCheck,
        perm: ['prospect:read'],
        key: 'l',
      },
      {
        id: 'contacts',
        href: '/contacts',
        label: 'app.nav.contacts',
        icon: Contact,
        perm: ['contact:read'],
      },
    ],
  },
  {
    id: 'followup',
    label: 'app.nav.followup',
    items: [
      {
        id: 'pipeline',
        href: '/pipeline',
        label: 'app.nav.pipeline',
        icon: KanbanSquare,
        perm: ['pipeline:read'],
        key: 'p',
      },
      {
        id: 'sequences',
        href: '/sequences',
        label: 'app.nav.sequences',
        icon: Workflow,
        perm: ['sequence:read'],
        key: 'q',
      },
      {
        id: 'automations',
        href: '/automations',
        label: 'app.nav.automations',
        icon: Zap,
        perm: ['automation:read'],
      },
    ],
  },
  {
    id: 'steering',
    label: 'app.nav.steering',
    items: [
      {
        id: 'analytics',
        href: '/analytics',
        label: 'app.nav.analytics',
        icon: BarChart3,
        perm: ['report:read_own'],
        key: 'a',
      },
      {
        id: 'quality',
        href: '/quality',
        label: 'quality.page.nav',
        icon: BadgeCheck,
        perm: ['quality:read'],
      },
      {
        id: 'team',
        href: '/team',
        label: 'app.nav.team',
        icon: Users,
        perm: ['member:list'],
        key: 'e',
      },
      {
        id: 'exports',
        href: '/exports',
        label: 'app.nav.exports',
        icon: Download,
        perm: ['prospect:export'],
      },
    ],
  },
  {
    id: 'admin',
    label: 'app.nav.admin',
    items: [
      {
        id: 'integrations',
        href: '/integrations',
        label: 'app.nav.integrations',
        icon: Plug,
      },
      {
        id: 'compliance',
        href: '/compliance',
        label: 'app.nav.compliance',
        icon: ShieldCheck,
        perm: ['compliance:read'],
      },
      { id: 'settings', href: '/settings', label: 'app.nav.settings', icon: Settings, key: ',' },
    ],
  },
];

/** Pages du concept v2 (missions, démarrage, modèles, tables, développeurs). */
export const V2_ITEMS: NavItem[] = [
  {
    id: 'missions',
    href: '/missions',
    label: 'v2.nav.missions',
    icon: Target,
    perm: ['campaign:read'],
    key: 'o',
  },
  {
    id: 'start',
    href: '/start',
    label: 'v2.nav.start',
    icon: Sparkles,
    perm: ['campaign:write'],
    key: 'd',
  },
  {
    id: 'templates',
    href: '/templates',
    label: 'v2.nav.templates',
    icon: LayoutTemplate,
    perm: ['campaign:read'],
  },
  {
    id: 'tables',
    href: '/tables',
    label: 'v2.nav.tables',
    icon: Table2,
    perm: ['prospect:read'],
    key: 'r',
  },
  {
    id: 'developers',
    href: '/settings/developers',
    label: 'v2.nav.developers',
    icon: Code2,
    perm: ['apikey:manage'],
  },
];

export const HELP: NavItem[] = [
  { id: 'docs', href: '/docs', label: 'app.nav.docs', icon: FileText },
  { id: 'help', href: '/help', label: 'app.nav.helpCenter', icon: LifeBuoy },
];

export const ALL_ITEMS: NavItem[] = [
  ...PRIMARY,
  ...SECTIONS.flatMap((s) => s.items),
  ...V2_ITEMS,
  ...HELP,
];

/* ------------------------------------------------------------------------------------------ */
/* Navigation v2 : six espaces (rail) contenant chacun leurs pages (panneau). Charte v2 §8.     */
/* ------------------------------------------------------------------------------------------ */

export interface NavSpace {
  id: 'home' | 'prospect' | 'base' | 'engage' | 'steer' | 'org';
  label: MessageKey;
  hint: MessageKey;
  icon: LucideIcon;
  items: NavItem[];
}

const byId = (id: string) => ALL_ITEMS.find((i) => i.id === id)!;

export const SPACES: NavSpace[] = [
  {
    id: 'home',
    label: 'ui.spaces.home',
    hint: 'ui.spaces.homeHint',
    icon: Home,
    items: [
      { ...byId('home'), label: 'v2.nav.today' },
      byId('missions'),
      byId('inbox'),
      { ...byId('tasks'), icon: CalendarDays },
    ],
  },
  {
    id: 'prospect',
    label: 'ui.spaces.prospect',
    hint: 'ui.spaces.prospectHint',
    icon: Compass,
    items: [
      byId('start'),
      { ...byId('search'), label: 'ui.nav.newSearch' },
      byId('templates'),
      byId('saved'),
      byId('playbooks'),
      byId('signals'),
      byId('campaigns'),
    ],
  },
  {
    id: 'base',
    label: 'ui.spaces.base',
    hint: 'ui.spaces.baseHint',
    icon: Database,
    items: [byId('prospects'), byId('tables'), byId('leads'), byId('contacts')],
  },
  {
    id: 'engage',
    label: 'ui.spaces.engage',
    hint: 'ui.spaces.engageHint',
    icon: Send,
    items: [byId('pipeline'), byId('sequences'), byId('automations')],
  },
  {
    id: 'steer',
    label: 'ui.spaces.steer',
    hint: 'ui.spaces.steerHint',
    icon: Gauge,
    items: [byId('analytics'), byId('quality'), byId('team'), byId('exports')],
  },
  {
    id: 'org',
    label: 'ui.spaces.org',
    hint: 'ui.spaces.orgHint',
    icon: Building2,
    items: [
      byId('integrations'),
      byId('developers'),
      byId('compliance'),
      byId('settings'),
      byId('docs'),
      byId('help'),
    ],
  },
];

export function isActivePath(pathname: string, href: string) {
  if (href === '/search') return pathname === '/search';
  // Développeurs a sa propre entrée : Paramètres ne s'allume pas en même temps.
  if (href === '/settings' && pathname.startsWith('/settings/developers')) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Espace qui contient la page courante (le plus long préfixe gagne). */
export function spaceForPath(pathname: string): NavSpace {
  let best: { space: NavSpace; len: number } | null = null;
  for (const space of SPACES)
    for (const item of space.items)
      if (isActivePath(pathname, item.href) && (!best || item.href.length > best.len))
        best = { space, len: item.href.length };
  return best?.space ?? SPACES[0]!;
}
