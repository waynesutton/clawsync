import { query, mutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Channel Secrets
 *
 * Storage for channel-specific secrets (bot tokens, signing secrets).
 * All public functions require a valid SyncBoard session.
 */

// Get secrets for a channel (masked for SyncBoard display)
export const listMasked = query({
  args: {
    sessionToken: v.string(),
    channelId: v.id('channelConfig'),
  },
  returns: v.array(
    v.object({
      _id: v.id('channelSecrets'),
      key: v.string(),
      maskedValue: v.string(),
      createdAt: v.number(),
    })
  ),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const secrets = await ctx.db
      .query('channelSecrets')
      .withIndex('by_channel', (q) => q.eq('channelId', args.channelId))
      .take(100);

    return secrets.map((s) => ({
      _id: s._id,
      key: s.key,
      maskedValue: '****' + s.encryptedValue.slice(-4),
      createdAt: s.createdAt,
    }));
  },
});

// Get secrets for a channel (internal, for webhook handlers)
export const getByChannel = internalQuery({
  args: { channelId: v.id('channelConfig') },
  returns: v.array(
    v.object({
      _id: v.id('channelSecrets'),
      _creationTime: v.number(),
      channelId: v.id('channelConfig'),
      key: v.string(),
      encryptedValue: v.string(),
      createdAt: v.number(),
    })
  ),
  handler: async (ctx, args) => {
    return await ctx.db
      .query('channelSecrets')
      .withIndex('by_channel', (q) => q.eq('channelId', args.channelId))
      .collect();
  },
});

// Add a secret for a channel
export const add = mutation({
  args: {
    sessionToken: v.string(),
    channelId: v.id('channelConfig'),
    key: v.string(),
    value: v.string(),
  },
  returns: v.id('channelSecrets'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const existing = await ctx.db
      .query('channelSecrets')
      .withIndex('by_channel', (q) => q.eq('channelId', args.channelId))
      .filter((q) => q.eq(q.field('key'), args.key))
      .first();

    if (existing) {
      throw new Error(`Secret with key "${args.key}" already exists`);
    }

    return await ctx.db.insert('channelSecrets', {
      channelId: args.channelId,
      key: args.key,
      encryptedValue: args.value,
      createdAt: Date.now(),
    });
  },
});

// Update a secret value
export const update = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('channelSecrets'),
    value: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.patch(args.id, {
      encryptedValue: args.value,
    });
    return null;
  },
});

// Delete a secret
export const remove = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('channelSecrets'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.delete(args.id);
    return null;
  },
});
