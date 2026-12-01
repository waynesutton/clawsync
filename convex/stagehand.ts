import { internalMutation, internalQuery, query } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Stagehand job storage (queries/mutations).
 * Actions live in stagehandActions.ts (Node.js runtime).
 */

const jobValidator = v.object({
  _id: v.id('stagehandJobs'),
  _creationTime: v.number(),
  jobType: v.union(
    v.literal('extract'),
    v.literal('act'),
    v.literal('observe'),
    v.literal('agent')
  ),
  url: v.string(),
  instruction: v.string(),
  status: v.union(
    v.literal('pending'),
    v.literal('running'),
    v.literal('completed'),
    v.literal('failed')
  ),
  result: v.optional(v.string()),
  errorMessage: v.optional(v.string()),
  durationMs: v.optional(v.number()),
  createdAt: v.number(),
  completedAt: v.optional(v.number()),
});

// Internal: create a job record
export const createJob = internalMutation({
  args: {
    jobType: v.union(
      v.literal('extract'),
      v.literal('act'),
      v.literal('observe'),
      v.literal('agent')
    ),
    url: v.string(),
    instruction: v.string(),
  },
  returns: v.id('stagehandJobs'),
  handler: async (ctx, args) => {
    return await ctx.db.insert('stagehandJobs', {
      jobType: args.jobType,
      url: args.url,
      instruction: args.instruction,
      status: 'running',
      createdAt: Date.now(),
    });
  },
});

// Internal: mark job completed
export const completeJob = internalMutation({
  args: {
    jobId: v.id('stagehandJobs'),
    result: v.string(),
    durationMs: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.patch(args.jobId, {
      status: 'completed',
      result: args.result,
      durationMs: args.durationMs,
      completedAt: Date.now(),
    });
    return null;
  },
});

// Internal: mark job failed
export const failJob = internalMutation({
  args: {
    jobId: v.id('stagehandJobs'),
    errorMessage: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.patch(args.jobId, {
      status: 'failed',
      errorMessage: args.errorMessage,
      completedAt: Date.now(),
    });
    return null;
  },
});

// Internal query for listing jobs
export const listJobsQuery = internalQuery({
  args: { limit: v.optional(v.number()) },
  returns: v.array(jobValidator),
  handler: async (ctx, args) => {
    const take = Math.min(Math.max(args.limit ?? 20, 1), 100);
    return await ctx.db
      .query('stagehandJobs')
      .withIndex('by_createdAt')
      .order('desc')
      .take(take);
  },
});

// Public query for listing jobs (SyncBoard admin only)
export const listJobs = query({
  args: {
    sessionToken: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(jobValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 20, 1), 100);
    return await ctx.db
      .query('stagehandJobs')
      .withIndex('by_createdAt')
      .order('desc')
      .take(take);
  },
});
