import { internalQuery, internalMutation } from './_generated/server';
import { v } from 'convex/values';

/**
 * OpenSync Session Management (Internal Only)
 *
 * All session queries and mutations are internal so no public function can
 * read, list, mint, or hijack SyncBoard or OpenSync session tokens.
 */

const sessionDocValidator = v.object({
  _id: v.id('syncSessions'),
  _creationTime: v.number(),
  sessionToken: v.string(),
  userId: v.optional(v.string()),
  threadId: v.string(),
  deviceInfo: v.optional(v.string()),
  expiresAt: v.optional(v.number()),
  lastActiveAt: v.number(),
  createdAt: v.number(),
});

// Get session by token (internal)
export const getByToken = internalQuery({
  args: { sessionToken: v.string() },
  returns: v.union(sessionDocValidator, v.null()),
  handler: async (ctx, args) => {
    return await ctx.db
      .query('syncSessions')
      .withIndex('by_token', (q) => q.eq('sessionToken', args.sessionToken))
      .first();
  },
});

// Get sessions by user (internal)
export const listByUser = internalQuery({
  args: { userId: v.string() },
  returns: v.array(sessionDocValidator),
  handler: async (ctx, args) => {
    return await ctx.db
      .query('syncSessions')
      .withIndex('by_user', (q) => q.eq('userId', args.userId))
      .order('desc')
      .take(10);
  },
});

// Create or update a session (internal)
export const upsert = internalMutation({
  args: {
    sessionToken: v.string(),
    userId: v.optional(v.string()),
    threadId: v.string(),
    deviceInfo: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
  },
  returns: v.id('syncSessions'),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('syncSessions')
      .withIndex('by_token', (q) => q.eq('sessionToken', args.sessionToken))
      .first();

    const now = Date.now();

    if (existing) {
      await ctx.db.patch(existing._id, {
        userId: args.userId ?? existing.userId,
        threadId: args.threadId,
        deviceInfo: args.deviceInfo ?? existing.deviceInfo,
        expiresAt: args.expiresAt ?? existing.expiresAt,
        lastActiveAt: now,
      });
      return existing._id;
    }

    return await ctx.db.insert('syncSessions', {
      sessionToken: args.sessionToken,
      userId: args.userId,
      threadId: args.threadId,
      deviceInfo: args.deviceInfo,
      expiresAt: args.expiresAt,
      lastActiveAt: now,
      createdAt: now,
    });
  },
});

// Update last active timestamp (internal)
export const touch = internalMutation({
  args: { sessionToken: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query('syncSessions')
      .withIndex('by_token', (q) => q.eq('sessionToken', args.sessionToken))
      .first();

    if (session) {
      await ctx.db.patch(session._id, {
        lastActiveAt: Date.now(),
      });
    }
    return null;
  },
});

// Delete a session (internal)
export const remove = internalMutation({
  args: { sessionToken: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query('syncSessions')
      .withIndex('by_token', (q) => q.eq('sessionToken', args.sessionToken))
      .first();

    if (session) {
      await ctx.db.delete(session._id);
    }
    return null;
  },
});
