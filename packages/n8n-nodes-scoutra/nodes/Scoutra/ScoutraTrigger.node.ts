import { createHmac, timingSafeEqual } from 'node:crypto';
import type { HookContext, WebhookContext } from '../../types';
import { scoutraRequest } from './api';

/** Vérifie la signature Standard Webhooks envoyée par Scoutra. */
export function verifySignature(
  secret: string,
  headers: Record<string, string | undefined>,
  body: string,
  now = Math.floor(Date.now() / 1000),
): boolean {
  const id = headers['webhook-id'] ?? '';
  const ts = Number(headers['webhook-timestamp']);
  if (!id || !Number.isFinite(ts) || Math.abs(now - ts) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = Buffer.from(
    `v1,${createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64')}`,
  );
  return (headers['webhook-signature'] ?? '').split(' ').some((s) => {
    const got = Buffer.from(s);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

export class ScoutraTrigger {
  description = {
    displayName: 'Scoutra Trigger',
    name: 'scoutraTrigger',
    icon: 'file:scoutra.svg',
    group: ['trigger'],
    version: 1,
    description: 'Starts when Scoutra delivers a prospect, finishes a mission or detects a signal',
    defaults: { name: 'Scoutra Trigger' },
    inputs: [],
    outputs: ['main'],
    credentials: [{ name: 'scoutraApi', required: true }],
    webhooks: [
      { name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
    ],
    properties: [
      {
        displayName: 'Events',
        name: 'events',
        type: 'multiOptions',
        default: ['prospect.delivered'],
        required: true,
        options: [
          { name: 'Campaign Completed', value: 'campaign.completed' },
          { name: 'Credits Low', value: 'credits.low' },
          { name: 'Message Drafted', value: 'message.drafted' },
          { name: 'Meeting Booked', value: 'meeting.booked' },
          { name: 'Message Approved', value: 'message.approved' },
          { name: 'Message Replied', value: 'message.replied' },
          { name: 'Message Sent', value: 'message.sent' },
          { name: 'Mission Run Completed', value: 'mission.run_completed' },
          { name: 'Opt-Out Added', value: 'suppression.added' },
          { name: 'Prospect Delivered', value: 'prospect.delivered' },
          { name: 'Prospect Stage Changed', value: 'prospect.stage_changed' },
          { name: 'Signal Detected', value: 'signal.detected' },
          { name: 'Task Due', value: 'task.due' },
        ],
      },
    ],
  };

  webhookMethods = {
    default: {
      async checkExists(this: HookContext): Promise<boolean> {
        const data = this.getWorkflowStaticData('node');
        if (!data.webhookId) return false;
        const r = await scoutraRequest(this, 'GET', '/webhooks');
        return (r.items as { id: string }[]).some((w) => w.id === data.webhookId);
      },
      async create(this: HookContext): Promise<boolean> {
        const r = (await scoutraRequest(this, 'POST', '/webhooks', {
          body: {
            url: this.getNodeWebhookUrl('default'),
            description: 'n8n',
            events: this.getNodeParameter('events'),
          },
        })) as { webhook: { id: string }; secret: string };
        const data = this.getWorkflowStaticData('node');
        data.webhookId = r.webhook.id;
        data.secret = r.secret;
        return true;
      },
      async delete(this: HookContext): Promise<boolean> {
        const data = this.getWorkflowStaticData('node');
        if (data.webhookId)
          await scoutraRequest(this, 'DELETE', `/webhooks/${String(data.webhookId)}`);
        delete data.webhookId;
        delete data.secret;
        return true;
      },
    },
  };

  async webhook(this: WebhookContext) {
    const data = this.getWorkflowStaticData('node');
    const req = this.getRequestObject();
    const raw = req.rawBody?.toString('utf8') ?? '';
    if (!data.secret || !verifySignature(String(data.secret), this.getHeaderData(), raw)) {
      this.getResponseObject().status(401).end();
      return { noWebhookResponse: true };
    }
    return { workflowData: [[{ json: this.getBodyData() }]] };
  }
}
