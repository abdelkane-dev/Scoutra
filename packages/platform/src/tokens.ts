/** Clés de l'API publique : création, rotation, révocation (interface) et authentification. */
import { randomBytes } from 'node:crypto';
import { AppError } from '@scoutra/core';
import { sha256Hex } from '@scoutra/crypto';
import {
  and,
  count,
  desc,
  eq,
  gte,
  isNull,
  lockOrgQuotas,
  schema,
  sql,
  writeAudit,
  type Transaction,
} from '@scoutra/db';
import { z } from 'zod';
import { disableTokenWebhooks } from './webhooks';

export const API_SCOPES = [
  'index:read',
  'prospects:read',
  'prospects:write',
  'missions:read',
  'missions:write',
  'lists:write',
  'suppressions:write',
  'webhooks:manage',
  'usage:read',
  'credits:spend',
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const MAX_ACTIVE_TOKENS = 20;

export const tokenInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    scopes: z.array(z.enum(API_SCOPES)).min(1).max(API_SCOPES.length),
    expiresInDays: z.int().min(1).max(730).nullable().default(365),
    ratePerMinute: z.int().min(1).max(600).default(60),
  })
  .strict();

export const tokenHash = (secret: string) => sha256Hex(secret);
export const newSecret = () => `sk_live_${randomBytes(32).toString('base64url')}`;

type TokenRow = typeof schema.apiTokens.$inferSelect;
export const tokenView = (t: TokenRow) => ({
  id: t.id,
  name: t.name,
  prefix: t.prefix,
  scopes: t.scopes,
  ratePerMinute: t.ratePerMinute,
  createdAt: t.createdAt,
  lastUsedAt: t.lastUsedAt,
  expiresAt: t.expiresAt,
  revokedAt: t.revokedAt,
});

export async function listTokens(tx: Transaction) {
  const t = schema.apiTokens;
  return (await tx.select().from(t).orderBy(desc(t.createdAt)).limit(200)).map(tokenView);
}

const audit = (tx: Transaction, o: { orgId: string; userId: string }, action: string, id: string) =>
  writeAudit(tx, {
    orgId: o.orgId,
    actorType: 'user',
    actorUserId: o.userId,
    action,
    targetType: 'api_token',
    targetId: id,
  });

/** La clé complète n'est renvoyée qu'ICI, une seule fois. */
export async function createToken(
  tx: Transaction,
  o: { orgId: string; userId: string },
  input: z.infer<typeof tokenInputSchema>,
) {
  await lockOrgQuotas(tx, o.orgId);
  const t = schema.apiTokens;
  const [n] = await tx.select({ n: count() }).from(t).where(isNull(t.revokedAt));
  if ((n?.n ?? 0) >= MAX_ACTIVE_TOKENS) throw new AppError('quota_exceeded', 'clés actives');
  const secret = newSecret();
  const [row] = await tx
    .insert(t)
    .values({
      organizationId: o.orgId,
      name: input.name,
      prefix: secret.slice(0, 14),
      tokenHash: tokenHash(secret),
      scopes: [...new Set(input.scopes)],
      createdBy: o.userId,
      ratePerMinute: input.ratePerMinute,
      expiresAt: input.expiresInDays
        ? new Date(Date.now() + input.expiresInDays * 86_400_000)
        : null,
    })
    .returning();
  await audit(tx, o, 'api_token.created', row!.id);
  return { key: tokenView(row!), secret };
}

export async function rotateToken(
  tx: Transaction,
  o: { orgId: string; userId: string },
  id: string,
) {
  const t = schema.apiTokens;
  const secret = newSecret();
  const [row] = await tx
    .update(t)
    // Le nouveau porteur devient le créateur : les droits suivent la personne qui a la clé.
    .set({ tokenHash: tokenHash(secret), prefix: secret.slice(0, 14), createdBy: o.userId })
    .where(and(eq(t.id, id), isNull(t.revokedAt)))
    .returning();
  if (!row) throw new AppError('not_found');
  await disableTokenWebhooks(tx, id);
  await audit(tx, o, 'api_token.rotated', id);
  return { key: tokenView(row), secret };
}

export async function revokeToken(
  tx: Transaction,
  o: { orgId: string; userId: string },
  id: string,
) {
  const t = schema.apiTokens;
  const [row] = await tx
    .update(t)
    .set({ revokedAt: new Date() })
    .where(and(eq(t.id, id), isNull(t.revokedAt)))
    .returning({ id: t.id });
  if (!row) throw new AppError('not_found');
  await disableTokenWebhooks(tx, id);
  await audit(tx, o, 'api_token.revoked', id);
}

/** Consommation du mois en cours, par point d'entrée. */
export async function usageSummary(tx: Transaction) {
  const u = schema.apiUsage;
  const since = `${new Date().toISOString().slice(0, 7)}-01`;
  const rows = await tx
    .select({
      endpoint: u.endpoint,
      calls: sql<string>`sum(${u.requests})`,
      errors: sql<string>`sum(${u.errors})`,
      mc: sql<string>`sum(${u.creditsMc})`,
    })
    .from(u)
    .where(gte(u.day, since))
    .groupBy(u.endpoint);
  const [rate] = await tx
    .select({ max: sql<number | null>`max(${schema.apiTokens.ratePerMinute})` })
    .from(schema.apiTokens)
    .where(isNull(schema.apiTokens.revokedAt));
  return {
    ratePerMinute: rate?.max ?? null,
    month: {
      requests: rows.reduce((t, r) => t + Number(r.calls), 0),
      errors: rows.reduce((t, r) => t + Number(r.errors), 0),
      credits: rows.reduce((t, r) => t + Number(r.mc), 0) / 1000,
    },
    byEndpoint: rows
      .map((r) => ({ endpoint: r.endpoint, calls: Number(r.calls) }))
      .sort((a, b) => b.calls - a.calls),
  };
}
