import { ConvexError } from 'convex/values';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { Doc } from '../_generated/dataModel';

/**
 * Server-side SyncBoard session verification for queries and mutations.
 *
 * Every admin query and mutation must call requireSyncboardSession as its first step.
 * For actions, use requireSyncboardAction from ./syncboardAction.
 * Fails closed when SYNCBOARD_PASSWORD_HASH is unset, when a legacy
 * "no-auth-required" token is supplied, or when expiresAt is missing/expired.
 */

export const NO_AUTH_TOKEN = 'no-auth-required';
export const SYNCBOARD_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Constant-time string comparison for SHA-256 hex digests.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verify a SyncBoard session token inside a query or mutation.
 * Throws ConvexError("UNAUTHORIZED") if auth is unconfigured, token is missing,
 * token is invalid, or session is expired (missing expiresAt is treated as expired).
 */
export async function requireSyncboardSession(
  ctx: QueryCtx | MutationCtx,
  sessionToken: string
): Promise<Doc<'syncSessions'>> {
  const storedHash = process.env.SYNCBOARD_PASSWORD_HASH;
  if (!storedHash || storedHash.length === 0) {
    throw new ConvexError('UNAUTHORIZED');
  }

  if (!sessionToken || sessionToken === NO_AUTH_TOKEN) {
    throw new ConvexError('UNAUTHORIZED');
  }

  const session = await ctx.db
    .query('syncSessions')
    .withIndex('by_token', (q) => q.eq('sessionToken', sessionToken))
    .first();

  if (!session) {
    throw new ConvexError('UNAUTHORIZED');
  }

  // Treat missing expiresAt on legacy rows as expired so old rows cannot bypass auth
  if (typeof session.expiresAt !== 'number' || Date.now() > session.expiresAt) {
    throw new ConvexError('UNAUTHORIZED');
  }

  return session;
}
