import { query, mutation, internalMutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Activity Log
 *
 * Real-time log of agent actions. Owner controls visibility per entry.
 * Defaults to private.
 */

const activityDocValidator = v.object({
  _id: v.id('activityLog'),
  _creationTime: v.number(),
  actionType: v.string(),
  summary: v.string(),
  channel: v.optional(v.string()),
  agentId: v.optional(v.id('agents')),
  visibility: v.union(v.literal('public'), v.literal('private')),
  metadata: v.optional(v.string()),
  timestamp: v.number(),
});

// sec-check: public — intentionally public activity feed (only returns visibility='public' entries)
export const listPublic = query({
  args: {
    limit: v.optional(v.number()),
  },
  returns: v.array(
    v.object({
      _id: v.id('activityLog'),
      _creationTime: v.number(),
      actionType: v.string(),
      summary: v.string(),
      channel: v.optional(v.string()),
      visibility: v.union(v.literal('public'), v.literal('private')),
      metadata: v.optional(v.string()),
      timestamp: v.number(),
    })
  ),
  handler: async (ctx, args) => {
    const take = Math.min(Math.max(args.limit ?? 50, 1), 100);
    const rows = await ctx.db
      .query('activityLog')
      .withIndex('by_visibility_timestamp', (q) => q.eq('visibility', 'public'))
      .order('desc')
      .take(take);
    return rows.map((row) => ({
      _id: row._id,
      _creationTime: row._creationTime,
      actionType: row.actionType,
      summary: row.summary,
      channel: row.channel,
      visibility: row.visibility,
      metadata: row.metadata,
      timestamp: row.timestamp,
    }));
  },
});

// Get all activity entries (SyncBoard admin only)
export const list = query({
  args: {
    sessionToken: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(activityDocValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 100, 1), 200);
    return await ctx.db.query('activityLog').order('desc').take(take);
  },
});

// Get activity by channel (SyncBoard admin only)
export const listByChannel = query({
  args: {
    sessionToken: v.string(),
    channel: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(activityDocValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 50, 1), 200);
    return await ctx.db
      .query('activityLog')
      .withIndex('by_channel', (q) => q.eq('channel', args.channel))
      .order('desc')
      .take(take);
  },
});

// Log an activity (internal, supports optional agentId for multi-agent)
export const log = internalMutation({
  args: {
    actionType: v.string(),
    summary: v.string(),
    channel: v.optional(v.string()),
    agentId: v.optional(v.id('agents')),
    visibility: v.optional(v.union(v.literal('public'), v.literal('private'))),
    metadata: v.optional(v.string()),
  },
  returns: v.id('activityLog'),
  handler: async (ctx, args) => {
    return await ctx.db.insert('activityLog', {
      actionType: args.actionType,
      summary: args.summary,
      channel: args.channel,
      agentId: args.agentId,
      visibility: args.visibility ?? 'private',
      metadata: args.metadata,
      timestamp: Date.now(),
    });
  },
});

// Update visibility of an activity entry (SyncBoard admin only)
export const updateVisibility = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('activityLog'),
    visibility: v.union(v.literal('public'), v.literal('private')),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.patch(args.id, {
      visibility: args.visibility,
    });
    return null;
  },
});

// Delete an activity entry (SyncBoard admin only)
export const remove = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('activityLog'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.delete(args.id);
    return null;
  },
});

// List activity entries for a specific agent (SyncBoard admin only)
export const listByAgent = query({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
    limit: v.optional(v.number()),
  },
  returns: v.array(activityDocValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 100, 1), 200);
    return await ctx.db
      .query('activityLog')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .order('desc')
      .take(take);
  },
});

// Internal: List all activity (for authenticated API access)
export const listAll = internalQuery({
  args: {
    limit: v.optional(v.number()),
  },
  returns: v.array(activityDocValidator),
  handler: async (ctx, args) => {
    const take = Math.min(Math.max(args.limit ?? 50, 1), 200);
    return await ctx.db.query('activityLog').order('desc').take(take);
  },
});

// Internal: List public activity only (for unauthenticated API access)
export const listPublicOnly = internalQuery({
  args: {
    limit: v.optional(v.number()),
  },
  returns: v.array(activityDocValidator),
  handler: async (ctx, args) => {
    const take = Math.min(Math.max(args.limit ?? 50, 1), 200);
    return await ctx.db
      .query('activityLog')
      .withIndex('by_visibility_timestamp', (q) => q.eq('visibility', 'public'))
      .order('desc')
      .take(take);
  },
});
