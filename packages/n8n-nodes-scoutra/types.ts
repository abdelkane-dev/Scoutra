/** Sous-ensemble des types n8n utilisés (aucune dépendance d'exécution). */
export interface HttpOptions {
  method: 'GET' | 'POST' | 'DELETE';
  url: string;
  qs?: Record<string, unknown>;
  body?: unknown;
  headers?: Record<string, string>;
  json: boolean;
}

export interface Helpers {
  httpRequestWithAuthentication(
    this: unknown,
    credential: string,
    options: HttpOptions,
  ): Promise<unknown>;
}

export interface ExecuteContext {
  getInputData(): { json: Record<string, unknown> }[];
  getNodeParameter(name: string, index: number, fallback?: unknown): unknown;
  getCredentials(name: string): Promise<Record<string, unknown>>;
  continueOnFail(): boolean;
  helpers: Helpers;
}

export interface HookContext {
  getNodeParameter(name: string, fallback?: unknown): unknown;
  getCredentials(name: string): Promise<Record<string, unknown>>;
  getNodeWebhookUrl(name: string): string;
  getWorkflowStaticData(type: 'node'): Record<string, unknown>;
  helpers: Helpers;
}

export interface WebhookContext {
  getRequestObject(): { rawBody?: Buffer; headers: Record<string, string | undefined> };
  getHeaderData(): Record<string, string | undefined>;
  getBodyData(): Record<string, unknown>;
  getResponseObject(): { status(code: number): { end(): void } };
  getWorkflowStaticData(type: 'node'): Record<string, unknown>;
}
