export class ScoutraApi {
  name = 'scoutraApi';
  displayName = 'Scoutra API';
  documentationUrl =
    'https://github.com/abdelkane-dev/Scoutra/blob/main/docs/integrations/n8n/README.md';
  properties = [
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      required: true,
    },
    {
      displayName: 'Base URL',
      name: 'baseUrl',
      type: 'string',
      default: 'https://app.scoutra.example',
      required: true,
    },
  ];
  authenticate = {
    type: 'generic',
    properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey}}' } },
  };
  test = {
    request: { baseURL: '={{$credentials.baseUrl}}', url: '/api/public/v1/usage' },
  };
}
