import { query, internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Skill Invocation Logging
 *
 * Audit trail for all skill executions.
 * All public queries require a valid SyncBoard session.
 */

const invocationValidator = v.object({
  _id: v.id('skillInvocationLog'),
  _creationTime: v.number(),
  skillName: v.string(),
  skillType: v.string(),
  threadId: v.optional(v.string()),
  userId: v.optional(v.string()),
  channel: v.optional(v.string()),
  input: v.string(),
  output: v.optional(v.string()),
  success: v.boolean(),
  errorMessage: v.optional(v.string()),
  securityCheckResult: v.string(),
  durationMs: v.number(),
  timestamp: v.number(),
});

// Log a skill invocation (internal only)
export const log = internalMutation({
  args: {
    skillName: v.string(),
    skillType: v.string(),
    threadId: v.optional(v.string()),
    userId: v.optional(v.string()),
    channel: v.optional(v.string()),
    input: v.string(),
    output: v.optional(v.string()),
    success: v.boolean(),
    errorMessage: v.optional(v.string()),
    securityCheckResult: v.string(),
    durationMs: v.number(),
    timestamp: v.number(),
  },
  returns: v.id('skillInvocationLog'),
  handler: async (ctx, args) => {
    return await ctx.db.insert('skillInvocationLog', args);
  },
});

// Get recent invocations for a skill (SyncBoard admin only)
export const listBySkill = query({
  args: {
    sessionToken: v.string(),
    skillName: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(invocationValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 50, 1), 200);
    return await ctx.db
      .query('skillInvocationLog')
      .withIndex('by_skill', (q) => q.eq('skillName', args.skillName))
      .order('desc')
      .take(take);
  },
});

// Get recent invocations (all skills, SyncBoard admin only)
export const listRecent = query({
  args: {
    sessionToken: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(invocationValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 50, 1), 200);
    return await ctx.db
      .query('skillInvocationLog')
      .withIndex('by_timestamp')
      .order('desc')
      .take(take);
  },
});

// Get security failures (SyncBoard admin only)
export const listSecurityFailures = query({
  args: {
    sessionToken: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(invocationValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 50, 1), 200);
    return await ctx.db
      .query('skillInvocationLog')
      .withIndex('by_security_result')
      .filter((q) => q.neq(q.field('securityCheckResult'), 'passed'))
      .order('desc')
      .take(take);
  },
});

// Cleanup old logs (called by cron)
export const cleanup = internalMutation({
  args: {},
  returns: v.object({ deleted: v.number() }),
  handler: async (ctx) => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;

    const oldLogs = await ctx.db
      .query('skillInvocationLog')
      .withIndex('by_timestamp', (q) => q.lt('timestamp', cutoff))
      .take(1000);

    await Promise.all(oldLogs.map((log) => ctx.db.delete(log._id)));

    return { deleted: oldLogs.length };
  },
});
