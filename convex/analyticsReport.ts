import { query, mutation, internalMutation } from './_generated/server';
import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import { requireSyncboardSession } from './lib/syncboard';
import { rateLimiter } from './rateLimits';

/**
 * AI Analytics Report storage and retrieval.
 * The Node action for generating reports lives in analyticsReportAction.ts.
 * All public functions require a valid SyncBoard session.
 */

const reportValidator = v.object({
  _id: v.id('aiAnalyticsReports'),
  _creationTime: v.number(),
  reportType: v.union(v.literal('weekly'), v.literal('manual')),
  title: v.string(),
  summary: v.string(),
  sections: v.string(),
  anomalies: v.string(),
  recommendations: v.string(),
  dataSnapshot: v.string(),
  model: v.string(),
  generatedAt: v.number(),
});

// Internal: save report to database
export const saveReport = internalMutation({
  args: {
    reportType: v.union(v.literal('weekly'), v.literal('manual')),
    title: v.string(),
    summary: v.string(),
    sections: v.string(),
    anomalies: v.string(),
    recommendations: v.string(),
    dataSnapshot: v.string(),
    model: v.string(),
  },
  returns: v.id('aiAnalyticsReports'),
  handler: async (ctx, args) => {
    return await ctx.db.insert('aiAnalyticsReports', {
      ...args,
      generatedAt: Date.now(),
    });
  },
});

// List reports (newest first, SyncBoard admin only)
export const list = query({
  args: {
    sessionToken: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(reportValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 20, 1), 50);
    return await ctx.db
      .query('aiAnalyticsReports')
      .withIndex('by_generatedAt')
      .order('desc')
      .take(take);
  },
});

// Get latest report (SyncBoard admin only)
export const getLatest = query({
  args: { sessionToken: v.string() },
  returns: v.union(reportValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return (
      (await ctx.db
        .query('aiAnalyticsReports')
        .withIndex('by_generatedAt')
        .order('desc')
        .first()) ?? null
    );
  },
});

// Trigger manual report generation (SyncBoard admin only, rate limited)
export const triggerManual = mutation({
  args: { sessionToken: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const session = await requireSyncboardSession(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `analytics_${session._id}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    await ctx.scheduler.runAfter(0, internal.analyticsReportAction.generate, {
      reportType: 'manual' as const,
    });
    return null;
  },
});
