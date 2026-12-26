import type { ExecuteContext } from '../../types';
import { clean, scoutraRequest } from './api';

const show = (...operation: string[]) => ({ show: { operation } });

export class Scoutra {
  description = {
    displayName: 'Scoutra',
    name: 'scoutra',
    icon: 'file:scoutra.svg',
    group: ['transform'],
    version: 1,
    subtitle: '={{$parameter["operation"]}}',
    description: 'Search companies, enrich them and read prospects with Scoutra',
    defaults: { name: 'Scoutra' },
    inputs: ['main'],
    outputs: ['main'],
    usableAsTool: true,
    credentials: [{ name: 'scoutraApi', required: true }],
    properties: [
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        default: 'searchIndex',
        options: [
          { name: 'Add Opt-Out', value: 'addSuppression', action: 'Add an opt out' },
          { name: 'Create Search', value: 'createSearch', action: 'Create a prospect search' },
          { name: 'Enrich Company', value: 'enrichCompany', action: 'Enrich a company' },
          { name: 'List Prospects', value: 'listProspects', action: 'List delivered prospects' },
          { name: 'Search Companies', value: 'searchIndex', action: 'Search the company index' },
        ],
      },
      {
        displayName: 'Country (ISO Code)',
        name: 'country',
        type: 'string',
        default: '',
        required: true,
        displayOptions: show('searchIndex'),
      },
      {
        displayName: 'Activity or Name',
        name: 'q',
        type: 'string',
        default: '',
        displayOptions: show('searchIndex'),
      },
      {
        displayName: 'City',
        name: 'city',
        type: 'string',
        default: '',
        displayOptions: show('searchIndex'),
      },
      {
        displayName: 'Limit',
        name: 'limit',
        type: 'number',
        typeOptions: { minValue: 1, maxValue: 100 },
        default: 50,
        description: 'Max number of results to return',
        displayOptions: show('searchIndex', 'listProspects'),
      },
      {
        displayName: 'Website Domain',
        name: 'domain',
        type: 'string',
        default: '',
        required: true,
        displayOptions: show('enrichCompany'),
      },
      {
        displayName: 'Country (ISO Code)',
        name: 'companyCountry',
        type: 'string',
        default: '',
        displayOptions: show('enrichCompany'),
      },
      {
        displayName: 'Read the Website (1 Credit if Contacts Are Found)',
        name: 'deep',
        type: 'boolean',
        default: false,
        displayOptions: show('enrichCompany'),
      },
      {
        displayName: 'Brief',
        name: 'prompt',
        type: 'string',
        default: '',
        required: true,
        displayOptions: show('createSearch'),
      },
      {
        displayName: 'Type',
        name: 'kind',
        type: 'options',
        options: [
          { name: 'Email', value: 'email' },
          { name: 'Phone', value: 'phone' },
        ],
        default: 'email',
        displayOptions: show('addSuppression'),
      },
      {
        displayName: 'Value',
        name: 'value',
        type: 'string',
        default: '',
        required: true,
        displayOptions: show('addSuppression'),
      },
    ],
  };

  async execute(this: ExecuteContext) {
    const out: { json: Record<string, unknown>; pairedItem: { item: number } }[] = [];
    const items = this.getInputData();
    for (let i = 0; i < items.length; i++) {
      const p = (name: string, fallback?: unknown) => this.getNodeParameter(name, i, fallback);
      const push = (json: unknown) =>
        out.push({ json: json as Record<string, unknown>, pairedItem: { item: i } });
      try {
        const op = p('operation');
        if (op === 'searchIndex') {
          const r = await scoutraRequest(this, 'POST', '/index/search', {
            body: {
              filters: clean({ country: p('country'), q: p('q', ''), city: p('city', '') }),
              limit: p('limit', 50),
            },
          });
          for (const row of r.items as unknown[]) push(row);
        } else if (op === 'listProspects') {
          const r = await scoutraRequest(this, 'GET', '/prospects', {
            qs: { limit: p('limit', 50) },
          });
          for (const row of r.items as unknown[]) push(row);
        } else if (op === 'enrichCompany') {
          push(
            await scoutraRequest(this, 'POST', '/companies/enrich', {
              body: clean({
                domain: p('domain'),
                country: p('companyCountry', ''),
                deep: p('deep', false),
              }),
            }),
          );
        } else if (op === 'createSearch') {
          push(await scoutraRequest(this, 'POST', '/campaigns', { body: { prompt: p('prompt') } }));
        } else {
          push(
            await scoutraRequest(this, 'POST', '/suppressions', {
              body: { kind: p('kind'), value: p('value') },
            }),
          );
        }
      } catch (error) {
        if (!this.continueOnFail()) throw error;
        push({ error: (error as Error).message });
      }
    }
    return [out];
  }
}
