/** Catalogue déclaratif des connecteurs. Documentation : docs/integrations/connecteurs.md. */
import type { Manifest } from './types';

const DOC = 'docs/integrations/connecteurs.md';
const OUT = 'Reçoit les champs exportables des prospects (droits des sources appliqués).';
const NOTICE = 'Reçoit des avis sans donnée personnelle (type d’événement et lien).';
const IN = 'Seules les coordonnées utiles au rapprochement sont lues, jamais conservées.';

const m = (
  id: string,
  name: string,
  category: Manifest['category'],
  auth: Manifest['auth'],
  capabilities: Manifest['capabilities'],
  o: Partial<Manifest> = {},
): Manifest => ({
  id,
  name,
  category,
  auth,
  capabilities,
  dataRights: OUT,
  countries: ['*'],
  rateLimit: 60,
  hosts: [],
  docs: `${DOC}#${id}`,
  ...o,
});

const crm = ['push_prospect', 'pull_contacts', 'sync_activity'] as Manifest['capabilities'];
const oauthEnv = (p: string) => ({ id: `${p}_CLIENT_ID`, secret: `${p}_CLIENT_SECRET` });

export const MANIFESTS: readonly Manifest[] = [
  m('hubspot', 'HubSpot', 'crm', 'oauth2', crm, {
    hosts: ['api.hubapi.com'],
    rateLimit: 90,
    mapping: {
      company: 'name',
      email: 'email',
      phone: 'phone',
      website: 'website',
      city: 'city',
      country: 'country',
    },
    oauth: {
      authorizeUrl: 'https://app.hubspot.com/oauth/authorize',
      tokenUrl: 'https://api.hubapi.com/oauth/v1/token',
      revokeUrl: 'https://api.hubapi.com/oauth/v1/refresh-tokens/',
      scopes: ['crm.objects.contacts.read', 'crm.objects.contacts.write'],
      env: oauthEnv('HUBSPOT'),
    },
  }),
  m('pipedrive', 'Pipedrive', 'crm', 'oauth2', crm, {
    hosts: ['.pipedrive.com'],
    mapping: { name: 'name', email: 'email', phone: 'phone' },
    oauth: {
      authorizeUrl: 'https://oauth.pipedrive.com/oauth/authorize',
      tokenUrl: 'https://oauth.pipedrive.com/oauth/token',
      revokeUrl: 'https://oauth.pipedrive.com/oauth/revoke',
      scopes: ['base', 'contacts:full'],
      env: oauthEnv('PIPEDRIVE'),
      basicClientAuth: true,
      baseUrlField: 'api_domain',
    },
  }),
  m('salesforce', 'Salesforce', 'crm', 'oauth2', crm, {
    hosts: ['.salesforce.com', 'login.salesforce.com'],
    mapping: {
      LastName: 'name',
      Company: 'name',
      Email: 'email',
      Phone: 'phone',
      Website: 'website',
      City: 'city',
      Country: 'country',
    },
    oauth: {
      authorizeUrl: 'https://login.salesforce.com/services/oauth2/authorize',
      tokenUrl: 'https://login.salesforce.com/services/oauth2/token',
      revokeUrl: 'https://login.salesforce.com/services/oauth2/revoke',
      scopes: ['api', 'refresh_token'],
      env: oauthEnv('SALESFORCE'),
      baseUrlField: 'instance_url',
    },
  }),
  m('zoho', 'Zoho CRM', 'crm', 'oauth2', crm, {
    hosts: ['.zohoapis.com', '.zohoapis.eu', '.zohoapis.in'],
    mapping: {
      Last_Name: 'name',
      Company: 'name',
      Email: 'email',
      Phone: 'phone',
      Website: 'website',
      City: 'city',
      Country: 'country',
    },
    oauth: {
      authorizeUrl: 'https://accounts.zoho.com/oauth/v2/auth',
      tokenUrl: 'https://accounts.zoho.com/oauth/v2/token',
      revokeUrl: 'https://accounts.zoho.com/oauth/v2/token/revoke',
      scopes: ['ZohoCRM.modules.leads.ALL', 'ZohoCRM.modules.notes.CREATE'],
      env: oauthEnv('ZOHO'),
      extraAuthorize: { access_type: 'offline', prompt: 'consent' },
      baseUrlField: 'api_domain',
    },
  }),
  m('brevo_crm', 'Brevo CRM', 'crm', 'api_key', crm, {
    hosts: ['api.brevo.com'],
    mapping: { NOM: 'name', SMS: 'phone', VILLE: 'city', SITE: 'website' },
  }),
  m('google_sheets', 'Google Sheets', 'data', 'oauth2', ['push_prospect'], {
    hosts: ['sheets.googleapis.com'],
    rateLimit: 50,
    mapping: {
      Nom: 'name',
      Email: 'email',
      Téléphone: 'phone',
      Site: 'website',
      Ville: 'city',
      Pays: 'country',
      Score: 'score',
      Fiche: 'url',
    },
    oauth: {
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      revokeUrl: 'https://oauth2.googleapis.com/revoke',
      scopes: ['https://www.googleapis.com/auth/drive.file'],
      env: oauthEnv('GOOGLE_OAUTH'),
      extraAuthorize: { access_type: 'offline', prompt: 'consent' },
    },
  }),
  m('airtable', 'Airtable', 'data', 'api_key', ['push_prospect'], {
    hosts: ['api.airtable.com'],
    mapping: {
      Name: 'name',
      Email: 'email',
      Phone: 'phone',
      Website: 'website',
      City: 'city',
      Country: 'country',
      Score: 'score',
    },
  }),
  m('notion', 'Notion', 'data', 'api_key', ['push_prospect'], {
    hosts: ['api.notion.com'],
    rateLimit: 90,
    mapping: {
      Name: 'name',
      Email: 'email',
      Phone: 'phone',
      Website: 'website',
      City: 'city',
      Country: 'country',
      Score: 'score',
    },
  }),
  m('slack', 'Slack', 'chat', 'webhook_entrant', ['notify'], {
    hosts: ['hooks.slack.com'],
    rateLimit: 30,
    dataRights: NOTICE,
  }),
  m('teams', 'Microsoft Teams', 'chat', 'webhook_entrant', ['notify'], {
    hosts: ['.webhook.office.com', '.logic.azure.com', '.powerplatform.com'],
    rateLimit: 30,
    dataRights: NOTICE,
  }),
  m('discord', 'Discord', 'chat', 'webhook_entrant', ['notify'], {
    hosts: ['discord.com'],
    rateLimit: 20,
    dataRights: NOTICE,
  }),
  m('lemlist', 'Lemlist', 'outreach', 'api_key', ['push_prospect', 'send_message'], {
    hosts: ['api.lemlist.com'],
    mapping: { companyName: 'name', companyDomain: 'website', phone: 'phone' },
  }),
  m('instantly', 'Instantly', 'outreach', 'api_key', ['push_prospect', 'send_message'], {
    hosts: ['api.instantly.ai'],
    mapping: { company_name: 'name', website: 'website', phone: 'phone' },
  }),
  m('smartlead', 'Smartlead', 'outreach', 'api_key', ['push_prospect', 'send_message'], {
    hosts: ['server.smartlead.ai'],
    rateLimit: 30,
    mapping: { company_name: 'name', website: 'website', phone_number: 'phone' },
  }),
  m('brevo', 'Brevo (campagnes email)', 'outreach', 'api_key', ['push_prospect', 'send_message'], {
    hosts: ['api.brevo.com'],
    mapping: { NOM: 'name' },
  }),
  m('mailchimp', 'Mailchimp', 'outreach', 'api_key', ['push_prospect', 'send_message'], {
    hosts: ['.api.mailchimp.com'],
    mapping: { FNAME: 'name' },
  }),
  m('calendly', 'Calendly', 'calendar', 'api_key', ['trigger_in'], {
    hosts: ['api.calendly.com'],
    dataRights: IN,
  }),
  m('calcom', 'Cal.com', 'calendar', 'webhook_entrant', ['trigger_in'], { dataRights: IN }),
  m('whatsapp', 'WhatsApp Business', 'messaging', 'api_key', ['send_message', 'trigger_in'], {
    hosts: ['graph.facebook.com'],
    rateLimit: 30,
    dataRights: 'Envoi de modèles approuvés, à des destinataires ayant consenti (opt-in).',
  }),
  m('hunter', 'Hunter', 'enrichment', 'api_key', ['enrich'], {
    hosts: ['api.hunter.io'],
    rateLimit: 30,
    dataRights: 'Adresses génériques seulement ; affichage dans Scoutra, ni export ni API.',
  }),
  m('apollo', 'Apollo', 'enrichment', 'api_key', ['enrich'], {
    hosts: ['api.apollo.io'],
    rateLimit: 30,
    dataRights: 'Données d’entreprise ; affichage dans Scoutra, ni export ni API.',
  }),
  m('dropcontact', 'Dropcontact', 'enrichment', 'api_key', ['enrich'], {
    hosts: ['api.dropcontact.com'],
    rateLimit: 30,
    dataRights: 'Adresses génériques seulement ; affichage dans Scoutra, ni export ni API.',
  }),
  m('zapier', 'Zapier', 'automation', 'public_api', ['push_prospect', 'trigger_in']),
  m('make', 'Make', 'automation', 'public_api', ['push_prospect', 'trigger_in']),
  m('n8n', 'n8n', 'automation', 'public_api', ['push_prospect', 'trigger_in']),
];

/** Volontairement absents : leurs conditions d'utilisation interdisent l'automatisation. */
export const EXCLUDED_CONNECTORS = [
  { id: 'linkedin', name: 'LinkedIn', reason: 'terms_forbid_automation' },
  { id: 'facebook', name: 'Facebook', reason: 'terms_forbid_automation' },
  { id: 'instagram', name: 'Instagram', reason: 'terms_forbid_automation' },
] as const;

export const manifestOf = (id: string): Manifest | undefined => MANIFESTS.find((x) => x.id === id);
