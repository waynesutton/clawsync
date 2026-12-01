import { query, internalMutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { Id } from './_generated/dataModel';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * API Usage Tracking
 *
 * Tracks all API calls, token usage, and provides analytics.
 * All public queries require a valid SyncBoard session.
 */

const usageDocValidator = v.object({
  _id: v.id('apiUsage'),
  _creationTime: v.number(),
  apiKeyId: v.id('apiKeys'),
  endpoint: v.string(),
  method: v.string(),
  statusCode: v.number(),
  tokensUsed: v.optional(v.number()),
  inputTokens: v.optional(v.number()),
  outputTokens: v.optional(v.number()),
  durationMs: v.number(),
  requestSize: v.optional(v.number()),
  responseSize: v.optional(v.number()),
  userAgent: v.optional(v.string()),
  ipAddress: v.optional(v.string()),
  timestamp: v.number(),
});

const summaryValidator = v.object({
  totalRequests: v.number(),
  successfulRequests: v.number(),
  failedRequests: v.number(),
  totalTokens: v.number(),
  totalInputTokens: v.number(),
  totalOutputTokens: v.number(),
  avgDurationMs: v.number(),
  byEndpoint: v.record(v.string(), v.number()),
  byDay: v.record(
    v.string(),
    v.object({ requests: v.number(), tokens: v.number() })
  ),
  period: v.object({
    days: v.number(),
    from: v.number(),
    to: v.number(),
  }),
});

const dailySummaryValidator = v.object({
  _id: v.id('apiUsageSummary'),
  _creationTime: v.number(),
  apiKeyId: v.id('apiKeys'),
  date: v.string(),
  totalRequests: v.number(),
  successfulRequests: v.number(),
  failedRequests: v.number(),
  totalTokens: v.number(),
  totalInputTokens: v.number(),
  totalOutputTokens: v.number(),
  avgDurationMs: v.number(),
  updatedAt: v.number(),
});

// Log API usage (internal)
export const log = internalMutation({
  args: {
    apiKeyId: v.id('apiKeys'),
    endpoint: v.string(),
    method: v.string(),
    statusCode: v.number(),
    tokensUsed: v.optional(v.number()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    durationMs: v.number(),
    requestSize: v.optional(v.number()),
    responseSize: v.optional(v.number()),
    userAgent: v.optional(v.string()),
    ipAddress: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.insert('apiUsage', {
      ...args,
      timestamp: Date.now(),
    });
    return null;
  },
});

// Get usage for an API key (SyncBoard admin only)
export const listByKey = query({
  args: {
    sessionToken: v.string(),
    apiKeyId: v.id('apiKeys'),
    limit: v.optional(v.number()),
  },
  returns: v.array(usageDocValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 100, 1), 200);
    return await ctx.db
      .query('apiUsage')
      .withIndex('by_apiKey', (q) => q.eq('apiKeyId', args.apiKeyId))
      .order('desc')
      .take(take);
  },
});

// Get recent usage across all keys (SyncBoard admin only)
export const listRecent = query({
  args: {
    sessionToken: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(usageDocValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 100, 1), 200);
    return await ctx.db
      .query('apiUsage')
      .withIndex('by_timestamp')
      .order('desc')
      .take(take);
  },
});

// Get usage by endpoint (SyncBoard admin only)
export const listByEndpoint = query({
  args: {
    sessionToken: v.string(),
    endpoint: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(usageDocValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 100, 1), 200);
    return await ctx.db
      .query('apiUsage')
      .withIndex('by_endpoint', (q) => q.eq('endpoint', args.endpoint))
      .order('desc')
      .take(take);
  },
});

// Get usage summary for dashboard (SyncBoard admin only)
export const getSummary = query({
  args: {
    sessionToken: v.string(),
    apiKeyId: v.optional(v.id('apiKeys')),
    days: v.optional(v.number()),
  },
  returns: summaryValidator,
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const days = Math.min(Math.max(args.days ?? 7, 1), 90);
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;

    const usage = await ctx.db
      .query('apiUsage')
      .withIndex('by_timestamp', (q) => q.gte('timestamp', cutoff))
      .take(10000);

    const filtered = args.apiKeyId
      ? usage.filter((u) => u.apiKeyId === args.apiKeyId)
      : usage;

    const totalRequests = filtered.length;
    const successfulRequests = filtered.filter(
      (u) => u.statusCode >= 200 && u.statusCode < 300
    ).length;
    const failedRequests = totalRequests - successfulRequests;
    const totalTokens = filtered.reduce((sum, u) => sum + (u.tokensUsed ?? 0), 0);
    const totalInputTokens = filtered.reduce((sum, u) => sum + (u.inputTokens ?? 0), 0);
    const totalOutputTokens = filtered.reduce((sum, u) => sum + (u.outputTokens ?? 0), 0);
    const avgDurationMs =
      totalRequests > 0
        ? filtered.reduce((sum, u) => sum + u.durationMs, 0) / totalRequests
        : 0;

    const byEndpoint: Record<string, number> = {};
    for (const u of filtered) {
      byEndpoint[u.endpoint] = (byEndpoint[u.endpoint] ?? 0) + 1;
    }

    const byDay: Record<string, { requests: number; tokens: number }> = {};
    for (const u of filtered) {
      const day = new Date(u.timestamp).toISOString().split('T')[0];
      if (!byDay[day]) {
        byDay[day] = { requests: 0, tokens: 0 };
      }
      byDay[day].requests++;
      byDay[day].tokens += u.tokensUsed ?? 0;
    }

    return {
      totalRequests,
      successfulRequests,
      failedRequests,
      totalTokens,
      totalInputTokens,
      totalOutputTokens,
      avgDurationMs: Math.round(avgDurationMs),
      byEndpoint,
      byDay,
      period: { days, from: cutoff, to: Date.now() },
    };
  },
});

// Aggregate usage into summary table (called by cron)
export const aggregate = internalMutation({
  args: {},
  returns: v.object({ processed: v.number(), date: v.string() }),
  handler: async (ctx) => {
    const today = new Date().toISOString().split('T')[0];
    const dayStart = new Date(today).getTime();
    const dayEnd = dayStart + 24 * 60 * 60 * 1000;

    const usage = await ctx.db
      .query('apiUsage')
      .withIndex('by_timestamp', (q) =>
        q.gte('timestamp', dayStart).lt('timestamp', dayEnd)
      )
      .take(10000);

    const byKey: Record<
      string,
      {
        total: number;
        success: number;
        failed: number;
        tokens: number;
        inputTokens: number;
        outputTokens: number;
        totalDuration: number;
      }
    > = {};

    for (const u of usage) {
      const keyId = u.apiKeyId;
      if (!byKey[keyId]) {
        byKey[keyId] = {
          total: 0,
          success: 0,
          failed: 0,
          tokens: 0,
          inputTokens: 0,
          outputTokens: 0,
          totalDuration: 0,
        };
      }

      byKey[keyId].total++;
      if (u.statusCode >= 200 && u.statusCode < 300) {
        byKey[keyId].success++;
      } else {
        byKey[keyId].failed++;
      }
      byKey[keyId].tokens += u.tokensUsed ?? 0;
      byKey[keyId].inputTokens += u.inputTokens ?? 0;
      byKey[keyId].outputTokens += u.outputTokens ?? 0;
      byKey[keyId].totalDuration += u.durationMs;
    }

    for (const [keyId, stats] of Object.entries(byKey)) {
      const typedKeyId = keyId as Id<'apiKeys'>;
      const existing = await ctx.db
        .query('apiUsageSummary')
        .withIndex('by_apiKey_date', (q) =>
          q.eq('apiKeyId', typedKeyId).eq('date', today)
        )
        .first();

      const avgDurationMs = stats.total > 0 ? stats.totalDuration / stats.total : 0;

      if (existing) {
        await ctx.db.patch(existing._id, {
          totalRequests: stats.total,
          successfulRequests: stats.success,
          failedRequests: stats.failed,
          totalTokens: stats.tokens,
          totalInputTokens: stats.inputTokens,
          totalOutputTokens: stats.outputTokens,
          avgDurationMs: Math.round(avgDurationMs),
          updatedAt: Date.now(),
        });
      } else {
        await ctx.db.insert('apiUsageSummary', {
          apiKeyId: typedKeyId,
          date: today,
          totalRequests: stats.total,
          successfulRequests: stats.success,
          failedRequests: stats.failed,
          totalTokens: stats.tokens,
          totalInputTokens: stats.inputTokens,
          totalOutputTokens: stats.outputTokens,
          avgDurationMs: Math.round(avgDurationMs),
          updatedAt: Date.now(),
        });
      }
    }

    return { processed: Object.keys(byKey).length, date: today };
  },
});

// Get daily summaries for an API key (SyncBoard admin only)
export const getDailySummaries = query({
  args: {
    sessionToken: v.string(),
    apiKeyId: v.id('apiKeys'),
    days: v.optional(v.number()),
  },
  returns: v.array(dailySummaryValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const limit = Math.min(Math.max(args.days ?? 30, 1), 90);

    return await ctx.db
      .query('apiUsageSummary')
      .withIndex('by_apiKey_date', (q) => q.eq('apiKeyId', args.apiKeyId))
      .order('desc')
      .take(limit);
  },
});

// Get usage summary for a specific API key (internal - for API)
export const getSummaryForKey = internalQuery({
  args: {
    apiKeyId: v.id('apiKeys'),
    days: v.optional(v.number()),
  },
  returns: summaryValidator,
  handler: async (ctx, args) => {
    const days = Math.min(Math.max(args.days ?? 7, 1), 90);
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;

    const usage = await ctx.db
      .query('apiUsage')
      .withIndex('by_apiKey', (q) => q.eq('apiKeyId', args.apiKeyId))
      .filter((q) => q.gte(q.field('timestamp'), cutoff))
      .take(10000);

    const totalRequests = usage.length;
    const successfulRequests = usage.filter(
      (u) => u.statusCode >= 200 && u.statusCode < 300
    ).length;
    const failedRequests = totalRequests - successfulRequests;
    const totalTokens = usage.reduce((sum, u) => sum + (u.tokensUsed ?? 0), 0);
    const totalInputTokens = usage.reduce((sum, u) => sum + (u.inputTokens ?? 0), 0);
    const totalOutputTokens = usage.reduce((sum, u) => sum + (u.outputTokens ?? 0), 0);
    const avgDurationMs =
      totalRequests > 0
        ? usage.reduce((sum, u) => sum + u.durationMs, 0) / totalRequests
        : 0;

    const byEndpoint: Record<string, number> = {};
    for (const u of usage) {
      byEndpoint[u.endpoint] = (byEndpoint[u.endpoint] ?? 0) + 1;
    }

    const byDay: Record<string, { requests: number; tokens: number }> = {};
    for (const u of usage) {
      const day = new Date(u.timestamp).toISOString().split('T')[0];
      if (!byDay[day]) {
        byDay[day] = { requests: 0, tokens: 0 };
      }
      byDay[day].requests++;
      byDay[day].tokens += u.tokensUsed ?? 0;
    }

    return {
      totalRequests,
      successfulRequests,
      failedRequests,
      totalTokens,
      totalInputTokens,
      totalOutputTokens,
      avgDurationMs: Math.round(avgDurationMs),
      byEndpoint,
      byDay,
      period: { days, from: cutoff, to: Date.now() },
    };
  },
});

// Cleanup old usage logs (called by cron)
export const cleanup = internalMutation({
  args: {},
  returns: v.object({ deleted: v.number() }),
  handler: async (ctx) => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;

    const oldLogs = await ctx.db
      .query('apiUsage')
      .withIndex('by_timestamp', (q) => q.lt('timestamp', cutoff))
      .take(1000);

    await Promise.all(oldLogs.map((log) => ctx.db.delete(log._id)));

    return { deleted: oldLogs.length };
  },
});
