/** Spécification OpenAPI 3.1 générée à partir des routes et de leurs schémas Zod. */
import { z } from 'zod';
import { ROUTES } from './routes';

const jsonSchema = (s: z.ZodType): Record<string, unknown> => {
  const out = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  delete out.$schema;
  return out;
};

const errorResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});

export function openApiDocument(baseUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of ROUTES) {
    const path = r.path.replace(/:(\w+)/g, '{$1}');
    const parameters: unknown[] = [...r.path.matchAll(/:(\w+)/g)].map((m) => ({
      name: m[1],
      in: 'path',
      required: true,
      schema: { type: 'string', format: 'uuid' },
    }));
    if (r.query) {
      const q = jsonSchema(r.query) as {
        properties?: Record<string, unknown>;
        required?: string[];
      };
      for (const [name, schema] of Object.entries(q.properties ?? {}))
        parameters.push({ name, in: 'query', required: !!q.required?.includes(name), schema });
    }
    if (r.method === 'POST') parameters.push({ $ref: '#/components/parameters/IdempotencyKey' });
    (paths[path] ??= {})[r.method.toLowerCase()] = {
      operationId: `${r.method.toLowerCase()}${r.path.replace(/[/:]+(\w)/g, (_, c: string) => c.toUpperCase())}`,
      summary: r.summary,
      tags: [r.path.split('/')[1]],
      'x-scope': r.scope,
      ...(r.spends ? { 'x-spends-credits': true, 'x-extra-scope': 'credits:spend' } : {}),
      parameters,
      ...(r.body
        ? {
            requestBody: {
              required: true,
              content: { 'application/json': { schema: jsonSchema(r.body) } },
            },
          }
        : {}),
      responses: {
        '2XX': { description: 'Succès', content: { 'application/json': { schema: {} } } },
        '400': errorResponse('Entrée invalide'),
        '401': errorResponse('Clé absente, révoquée ou expirée'),
        '402': errorResponse('Crédits insuffisants'),
        '403': errorResponse('Portée ou rôle insuffisant'),
        '404': errorResponse('Introuvable'),
        '429': errorResponse('Trop de requêtes (Retry-After)'),
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Scoutra API',
      version: '1.0.0',
      description:
        'Index d’entreprises, recherches, prospects et webhooks. Authentification : `Authorization: Bearer sk_live_…`.',
    },
    servers: [{ url: `${baseUrl}/api/public/v1` }],
    security: [{ apiKey: [] }],
    'x-mcp-url': '/api/mcp',
    components: {
      securitySchemes: { apiKey: { type: 'http', scheme: 'bearer' } },
      parameters: {
        IdempotencyKey: {
          name: 'Idempotency-Key',
          in: 'header',
          required: false,
          schema: { type: 'string', maxLength: 200 },
          description: 'Une même clé rejoue la première réponse pendant 24 h.',
        },
      },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                requestId: { type: 'string' },
                issues: { type: 'array', items: { type: 'object' } },
              },
              required: ['code', 'message', 'requestId'],
            },
          },
        },
      },
    },
    paths,
  };
}
