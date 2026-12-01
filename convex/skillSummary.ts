import { query, internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Skill Invocation Summary
 *
 * Cold table pattern: Dashboard reads come from here, not from
 * the hot skillInvocationLog table.
 * All public queries require a valid SyncBoard session.
 */

const summaryDocValidator = v.object({
  _id: v.id('skillInvocationSummary'),
  _creationTime: v.number(),
  skillName: v.string(),
  totalInvocations: v.number(),
  successCount: v.number(),
  failureCount: v.number(),
  avgDurationMs: v.number(),
  lastInvokedAt: v.number(),
  updatedAt: v.number(),
});

// Get summary for a specific skill (SyncBoard admin only)
export const getBySkill = query({
  args: {
    sessionToken: v.string(),
    skillName: v.string(),
  },
  returns: v.union(summaryDocValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return (
      (await ctx.db
        .query('skillInvocationSummary')
        .withIndex('by_skill', (q) => q.eq('skillName', args.skillName))
        .first()) ?? null
    );
  },
});

// Get all summaries (SyncBoard admin only)
export const list = query({
  args: { sessionToken: v.string() },
  returns: v.array(summaryDocValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db
      .query('skillInvocationSummary')
      .order('desc')
      .take(100);
  },
});

// Aggregate summaries from invocation log (called by cron)
export const aggregate = internalMutation({
  args: {},
  returns: v.object({ processed: v.number() }),
  handler: async (ctx) => {
    const recentLogs = await ctx.db
      .query('skillInvocationLog')
      .withIndex('by_timestamp')
      .order('desc')
      .take(1000);

    const skillStats: Record<
      string,
      {
        total: number;
        success: number;
        failure: number;
        totalDuration: number;
        lastInvokedAt: number;
      }
    > = {};

    for (const log of recentLogs) {
      if (!skillStats[log.skillName]) {
        skillStats[log.skillName] = {
          total: 0,
          success: 0,
          failure: 0,
          totalDuration: 0,
          lastInvokedAt: 0,
        };
      }

      const stats = skillStats[log.skillName];
      stats.total++;
      if (log.success) {
        stats.success++;
      } else {
        stats.failure++;
      }
      stats.totalDuration += log.durationMs;
      stats.lastInvokedAt = Math.max(stats.lastInvokedAt, log.timestamp);
    }

    for (const [skillName, stats] of Object.entries(skillStats)) {
      const existing = await ctx.db
        .query('skillInvocationSummary')
        .withIndex('by_skill', (q) => q.eq('skillName', skillName))
        .first();

      const avgDurationMs = stats.total > 0 ? stats.totalDuration / stats.total : 0;

      if (existing) {
        await ctx.db.patch(existing._id, {
          totalInvocations: existing.totalInvocations + stats.total,
          successCount: existing.successCount + stats.success,
          failureCount: existing.failureCount + stats.failure,
          avgDurationMs: Math.round(avgDurationMs),
          lastInvokedAt: Math.max(existing.lastInvokedAt, stats.lastInvokedAt),
          updatedAt: Date.now(),
        });
      } else {
        await ctx.db.insert('skillInvocationSummary', {
          skillName,
          totalInvocations: stats.total,
          successCount: stats.success,
          failureCount: stats.failure,
          avgDurationMs: Math.round(avgDurationMs),
          lastInvokedAt: stats.lastInvokedAt,
          updatedAt: Date.now(),
        });
      }
    }

    return { processed: Object.keys(skillStats).length };
  },
});
