import { internalQuery, internalMutation } from './_generated/server';
import { v } from 'convex/values';

/**
 * Channel Users (internal server-only)
 *
 * Tracks users from messaging channels (Telegram, WhatsApp, Slack, Discord).
 * Maps platform IDs to internal thread IDs.
 */

const channelUserValidator = v.object({
  _id: v.id('channelUsers'),
  _creationTime: v.number(),
  channelType: v.string(),
  platformId: v.string(),
  displayName: v.optional(v.string()),
  threadId: v.optional(v.string()),
  lastActiveAt: v.number(),
  createdAt: v.number(),
});

// Get channel user by platform ID
export const getByPlatformId = internalQuery({
  args: {
    channelType: v.string(),
    platformId: v.string(),
  },
  returns: v.union(channelUserValidator, v.null()),
  handler: async (ctx, args) => {
    return (
      (await ctx.db
        .query('channelUsers')
        .withIndex('by_platform', (q) =>
          q.eq('channelType', args.channelType).eq('platformId', args.platformId)
        )
        .first()) ?? null
    );
  },
});

// List recent channel users
export const listRecent = internalQuery({
  args: {
    channelType: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  returns: v.array(channelUserValidator),
  handler: async (ctx, args) => {
    const take = Math.min(Math.max(args.limit ?? 50, 1), 200);
    if (args.channelType) {
      return await ctx.db
        .query('channelUsers')
        .withIndex('by_platform', (q) => q.eq('channelType', args.channelType!))
        .order('desc')
        .take(take);
    }
    return await ctx.db.query('channelUsers').order('desc').take(take);
  },
});

// Create or update a channel user
export const upsert = internalMutation({
  args: {
    channelType: v.string(),
    platformId: v.string(),
    displayName: v.optional(v.string()),
    threadId: v.optional(v.string()),
  },
  returns: v.id('channelUsers'),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('channelUsers')
      .withIndex('by_platform', (q) =>
        q.eq('channelType', args.channelType).eq('platformId', args.platformId)
      )
      .first();

    const now = Date.now();

    if (existing) {
      await ctx.db.patch(existing._id, {
        displayName: args.displayName ?? existing.displayName,
        threadId: args.threadId ?? existing.threadId,
        lastActiveAt: now,
      });
      return existing._id;
    }

    return await ctx.db.insert('channelUsers', {
      channelType: args.channelType,
      platformId: args.platformId,
      displayName: args.displayName,
      threadId: args.threadId,
      lastActiveAt: now,
      createdAt: now,
    });
  },
});

// Update last active timestamp
export const touch = internalMutation({
  args: {
    channelType: v.string(),
    platformId: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query('channelUsers')
      .withIndex('by_platform', (q) =>
        q.eq('channelType', args.channelType).eq('platformId', args.platformId)
      )
      .first();

    if (user) {
      await ctx.db.patch(user._id, {
        lastActiveAt: Date.now(),
      });
    }
    return null;
  },
});
