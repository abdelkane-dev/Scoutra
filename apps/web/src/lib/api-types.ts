/** Types des réponses de l'API (docs/api.md). Les champs non utilisés par l'interface sont omis. */
export type CampaignStatus =
  | 'interpreting'
  | 'awaiting_confirmation'
  | 'running'
  | 'paused'
  | 'cancelling'
  | 'cancelled'
  | 'completed'
  | 'failed';

export interface ApiCampaign {
  id: string;
  name: string;
  prompt: string;
  model: string;
  status: CampaignStatus;
  quality: 'standard' | 'careful' | 'premium';
  maxProspects: number;
  credits?: { reserved: number; consumed: number } | null;
  counts?: { candidates: number; duplicates: number; delivered: number; rejected: number };
  degraded?: boolean;
  costMode?: string;
  estimate?: {
    prospects: { requested: number; low: number };
    credits: { low: number; high: number; perProspect: number } | null;
    plannedQueries: number;
    degraded: boolean;
  } | null;
  sources?: { selected: string[]; excluded: { code: string; reason: string }[]; degraded: boolean };
  target?: {
    version: number;
    confirmed: boolean;
    spec: {
      model: string;
      kinds: string[];
      summary: string;
      countries: string[];
      regions: string[];
      keywords: string[];
      signals: { key: string }[];
    };
    interpretation: {
      method: 'ai' | 'heuristic';
      confidence: number;
      clarifyingQuestions: string[];
    };
  } | null;
  createdAt: string;
}

export interface ApiProspectItem {
  id: string;
  campaignId: string;
  kind: string;
  displayName: string;
  countryCode: string | null;
  city: string | null;
  websiteDomain: string | null;
  status: string;
  score: number | null;
  sourceCodes: string[];
  channels: { channel: string; outcome: string }[];
  deliveredAt: string | null;
  createdAt: string;
}

export interface ApiProspectDetail {
  prospect: {
    id: string;
    displayName: string;
    kind: string;
    countryCode: string | null;
    city: string | null;
    websiteDomain: string | null;
    status: string;
  };
  score: {
    value: number;
    reasons: {
      criterion: string;
      points: number;
      max: number;
      finding: string;
      params?: Record<string, string>;
    }[];
  } | null;
  indexChange: { change: 'new' | 'closed'; release: string } | null;
  channels: { channel: string; outcome: string }[];
  evidence: Record<
    string,
    { source: string; url?: string; collectedAt: string; legalBasis: string; license?: string }[]
  >;
  contacts: {
    id: string;
    channel: string;
    value: string;
    revealed: boolean;
    verificationStatus: string;
    verification: 'verified' | 'probable' | 'unverified' | 'invalid';
    verifiedAt: string | null;
  }[];
  messages: {
    id: string;
    channel: string;
    subject: string | null;
    body: string;
    footer: string | null;
    status: string;
  }[];
}

export interface ApiCredits {
  mode: 'saas' | 'license';
  balance?: number;
  buckets?: { origin: string; remaining: number; expiresAt: string }[];
  /** Essai sans carte : éligibilité (1re organisation du propriétaire), déjà octroyé, montant. */
  trial?: { eligible: boolean; granted: boolean; amount: number };
  plan?: {
    code: string;
    monthlyCredits: number;
    concurrentCampaigns: number;
    maxProspectsPerCampaign: number;
  };
}

export interface ApiReports {
  range: { days: number; since: string };
  scope: 'team' | 'own';
  funnel: { stage: string; label: { fr: string; en: string }; n: number }[];
  channels: { channel: string; sent: number; replied: number; rate: number }[];
  countries: { cc: string; n: number }[];
  weekly: { week: string; delivered: number; meetings: number }[];
  credits: { day: string; used: number }[];
  members?: { userId: string; name: string; prospects: number; meetings: number; won: number }[];
}
export interface ApiTask {
  id: string;
  title: string;
  kind: string;
  status: 'open' | 'done' | 'cancelled';
  source: string;
  dueAt: string | null;
  endAt: string | null;
  overdue: boolean;
  prospectId: string | null;
  prospectName: string | null;
  assigneeUserId: string | null;
  assigneeName: string | null;
  createdAt: string;
}
export interface ApiSignal {
  id: string;
  type: string;
  prospectId: string;
  prospectName: string;
  countryCode: string | null;
  score: number | null;
  text: string;
  source: string;
  url: string | null;
  at: string;
}
export interface ApiStage {
  key: string;
  label: { fr: string; en: string };
  kind: 'open' | 'won' | 'lost';
  position?: number;
}
export interface ApiPipeline {
  stages: (ApiStage & {
    count: number;
    value: number;
    items: {
      id: string;
      displayName: string;
      countryCode: string | null;
      city: string | null;
      score: number | null;
      ownerUserId: string | null;
      ownerName: string | null;
      valueAmount: number | null;
      qualification: string;
      stageChangedAt: string | null;
    }[];
  })[];
}
export interface ApiCampaignList {
  items: ApiCampaign[];
  nextOffset: number | null;
}

export interface ApiProspectRow extends ApiProspectItem {
  stage: string;
  qualification: 'unqualified' | 'qualified' | 'disqualified';
  valueAmount: number | null;
  ownerUserId: string | null;
  ownerName: string | null;
  emailStatus: 'valid' | 'risky' | 'invalid' | 'none';
}
export interface ApiActivity {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  actorUserId: string | null;
  actorName: string | null;
  at: string;
}
export interface ApiList {
  id: string;
  name: string;
  size: number;
  createdBy: string;
  createdAt: string;
}
export interface ApiView {
  id: string;
  name: string;
  filters: Record<string, unknown>;
  shared: boolean;
  mine: boolean;
}
export interface ApiSequence {
  id: string;
  name: string;
  status: string;
  steps: {
    day: number;
    channel: string;
    kind: 'task' | 'draft';
    title: string;
    template?: string;
  }[];
  enrolled: number;
  active: number;
  replyRate: number;
  createdBy: string;
  createdAt: string;
}
