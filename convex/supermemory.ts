import { query, mutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Supermemory configuration queries/mutations.
 * Actions live in supermemoryActions.ts (Node.js runtime).
 * All public functions require a valid SyncBoard session.
 */

const supermemoryConfigValidator = v.object({
  _id: v.id('supermemoryConfig'),
  _creationTime: v.number(),
  enabled: v.boolean(),
  containerPrefix: v.optional(v.string()),
  relevanceThreshold: v.optional(v.number()),
  autoStoreConversations: v.boolean(),
  autoInjectContext: v.boolean(),
  maxMemoriesPerQuery: v.optional(v.number()),
  updatedAt: v.number(),
});

// Get config (SyncBoard admin only)
export const getConfig = query({
  args: { sessionToken: v.string() },
  returns: v.union(supermemoryConfigValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return (await ctx.db.query('supermemoryConfig').first()) ?? null;
  },
});

// Get config (internal, used by actions)
export const getConfigInternal = internalQuery({
  args: {},
  returns: v.union(supermemoryConfigValidator, v.null()),
  handler: async (ctx) => {
    return (await ctx.db.query('supermemoryConfig').first()) ?? null;
  },
});

// Update or create config (SyncBoard admin only)
export const updateConfig = mutation({
  args: {
    sessionToken: v.string(),
    enabled: v.optional(v.boolean()),
    containerPrefix: v.optional(v.string()),
    relevanceThreshold: v.optional(v.number()),
    autoStoreConversations: v.optional(v.boolean()),
    autoInjectContext: v.optional(v.boolean()),
    maxMemoriesPerQuery: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { sessionToken, ...fields } = args;
    await requireSyncboardSession(ctx, sessionToken);
    const existing = await ctx.db.query('supermemoryConfig').first();
    const updates: Record<string, unknown> = {};

    for (const [key, val] of Object.entries(fields)) {
      if (val !== undefined) updates[key] = val;
    }
    updates.updatedAt = Date.now();

    if (existing) {
      await ctx.db.patch(existing._id, updates);
    } else {
      await ctx.db.insert('supermemoryConfig', {
        enabled: fields.enabled ?? false,
        containerPrefix: fields.containerPrefix ?? 'clawsync',
        relevanceThreshold: fields.relevanceThreshold ?? 0.5,
        autoStoreConversations: fields.autoStoreConversations ?? true,
        autoInjectContext: fields.autoInjectContext ?? true,
        maxMemoriesPerQuery: fields.maxMemoriesPerQuery ?? 5,
        updatedAt: Date.now(),
      });
    }

    return null;
  },
});
