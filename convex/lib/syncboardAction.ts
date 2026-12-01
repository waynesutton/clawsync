import { ConvexError } from 'convex/values';
import type { ActionCtx } from '../_generated/server';
import type { Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import { NO_AUTH_TOKEN } from './syncboard';

/**
 * Verify a SyncBoard session token inside an action via an internalQuery.
 * Throws ConvexError("UNAUTHORIZED") if the session is invalid or expired.
 */
export async function requireSyncboardAction(
  ctx: ActionCtx,
  sessionToken: string
): Promise<{ sessionId: Id<'syncSessions'>; expiresAt: number }> {
  if (!sessionToken || sessionToken === NO_AUTH_TOKEN) {
    throw new ConvexError('UNAUTHORIZED');
  }

  return await ctx.runQuery(internal.syncboardAuth.requireSessionInternal, {
    sessionToken,
  });
}
