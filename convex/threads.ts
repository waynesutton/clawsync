import { query, internalQuery, internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { components } from './_generated/api';
import { listMessages } from '@convex-dev/agent';
import { paginationOptsValidator } from 'convex/server';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Thread Management
 *
 * Manages conversation threads using @convex-dev/agent component API.
 * All public queries require a valid SyncBoard session.
 */

// List threads by user (internal, for API)
export const list = internalQuery({
  args: {
    userId: v.optional(v.string()),
    paginationOpts: v.optional(paginationOptsValidator),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    try {
      if (args.userId) {
        const result = await ctx.runQuery(
          components.agent.threads.listThreadsByUserId,
          {
            userId: args.userId,
            paginationOpts: args.paginationOpts ?? { cursor: null, numItems: 20 },
          }
        );
        return result.page.map((t: Record<string, unknown>) => ({
          threadId: t._id,
          createdAt: t._creationTime,
          metadata: t.metadata,
        }));
      }
      return [];
    } catch {
      return [];
    }
  },
});

// Get messages for a thread (internal, for API)
export const getMessages = internalQuery({
  args: {
    threadId: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    try {
      const result = await listMessages(ctx, components.agent, {
        threadId: args.threadId,
        paginationOpts: { cursor: null, numItems: args.limit ?? 100 },
        excludeToolMessages: true,
      });

      return result.page.map((m: Record<string, unknown>) => ({
        id: m._id,
        role: m.role,
        content: m.text ?? m.content,
        createdAt: m._creationTime,
      }));
    } catch {
      return [];
    }
  },
});

// List threads for a user (SyncBoard admin only)
export const listPublic = query({
  args: {
    sessionToken: v.string(),
    userId: v.optional(v.string()),
    paginationOpts: v.optional(paginationOptsValidator),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    try {
      if (args.userId) {
        const result = await ctx.runQuery(
          components.agent.threads.listThreadsByUserId,
          {
            userId: args.userId,
            paginationOpts: args.paginationOpts ?? { cursor: null, numItems: 20 },
          }
        );
        return result.page.map((t: Record<string, unknown>) => ({
          threadId: t._id,
          createdAt: t._creationTime,
          metadata: t.metadata,
        }));
      }
      return [];
    } catch {
      return [];
    }
  },
});

// Get thread messages (SyncBoard admin only)
export const getThreadMessages = query({
  args: {
    sessionToken: v.string(),
    threadId: v.string(),
    paginationOpts: v.optional(paginationOptsValidator),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    try {
      const result = await listMessages(ctx, components.agent, {
        threadId: args.threadId,
        paginationOpts: args.paginationOpts ?? { cursor: null, numItems: 100 },
        excludeToolMessages: true,
      });

      return result.page.map((m: Record<string, unknown>) => ({
        id: m._id,
        role: m.role,
        content: m.text ?? m.content,
        createdAt: m._creationTime,
      }));
    } catch {
      return [];
    }
  },
});

// Create a new thread (internal, for HTTP API)
export const create = internalMutation({
  args: {
    title: v.optional(v.string()),
  },
  returns: v.object({
    threadId: v.string(),
  }),
  handler: async (ctx, args) => {
    const thread = await ctx.runMutation(
      components.agent.threads.createThread,
      {
        userId: 'api',
        ...(args.title ? { title: args.title } : {}),
      }
    );
    return { threadId: thread._id };
  },
});
