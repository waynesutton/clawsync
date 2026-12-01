import { query, mutation, internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Channel Configuration
 *
 * Manages messaging channel integrations (Telegram, WhatsApp, Slack, Discord, Email).
 * Secrets are stored separately in channelSecrets table.
 * All public functions require a valid SyncBoard session.
 */

const channelConfigValidator = v.object({
  _id: v.id('channelConfig'),
  _creationTime: v.number(),
  channelType: v.string(),
  displayName: v.string(),
  enabled: v.boolean(),
  rateLimitPerMinute: v.number(),
  webhookUrl: v.optional(v.string()),
  metadata: v.optional(v.string()),
  updatedAt: v.number(),
});

const DEFAULT_CHANNELS = [
  { channelType: 'telegram', displayName: 'Telegram' },
  { channelType: 'whatsapp', displayName: 'WhatsApp' },
  { channelType: 'slack', displayName: 'Slack' },
  { channelType: 'discord', displayName: 'Discord' },
  { channelType: 'email', displayName: 'Email' },
];

// Get all channel configs
export const list = query({
  args: { sessionToken: v.string() },
  returns: v.array(channelConfigValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db.query('channelConfig').take(50);
  },
});

// Get channel config by type
export const getByType = query({
  args: {
    sessionToken: v.string(),
    channelType: v.string(),
  },
  returns: v.union(channelConfigValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return (
      (await ctx.db
        .query('channelConfig')
        .withIndex('by_type', (q) => q.eq('channelType', args.channelType))
        .first()) ?? null
    );
  },
});

// Get enabled channels
export const getEnabled = query({
  args: { sessionToken: v.string() },
  returns: v.array(channelConfigValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const all = await ctx.db.query('channelConfig').take(50);
    return all.filter((c) => c.enabled);
  },
});

// Create or update channel config
export const upsert = mutation({
  args: {
    sessionToken: v.string(),
    channelType: v.string(),
    displayName: v.string(),
    enabled: v.optional(v.boolean()),
    rateLimitPerMinute: v.optional(v.number()),
    webhookUrl: v.optional(v.string()),
    metadata: v.optional(v.string()),
  },
  returns: v.id('channelConfig'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const existing = await ctx.db
      .query('channelConfig')
      .withIndex('by_type', (q) => q.eq('channelType', args.channelType))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        displayName: args.displayName,
        enabled: args.enabled ?? existing.enabled,
        rateLimitPerMinute: args.rateLimitPerMinute ?? existing.rateLimitPerMinute,
        webhookUrl: args.webhookUrl ?? existing.webhookUrl,
        metadata: args.metadata ?? existing.metadata,
        updatedAt: Date.now(),
      });
      return existing._id;
    }

    return await ctx.db.insert('channelConfig', {
      channelType: args.channelType,
      displayName: args.displayName,
      enabled: args.enabled ?? false,
      rateLimitPerMinute: args.rateLimitPerMinute ?? 20,
      webhookUrl: args.webhookUrl,
      metadata: args.metadata,
      updatedAt: Date.now(),
    });
  },
});

// Toggle channel enabled status
export const toggle = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('channelConfig'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const channel = await ctx.db.get(args.id);
    if (!channel) throw new Error('Channel not found');

    await ctx.db.patch(args.id, {
      enabled: !channel.enabled,
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Delete channel config
export const remove = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('channelConfig'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const secrets = await ctx.db
      .query('channelSecrets')
      .withIndex('by_channel', (q) => q.eq('channelId', args.id))
      .collect();

    await Promise.all(secrets.map((secret) => ctx.db.delete(secret._id)));
    await ctx.db.delete(args.id);
    return null;
  },
});

// Initialize default channels from SyncBoard (requires admin session)
export const initializeDefaults = mutation({
  args: { sessionToken: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    for (const channel of DEFAULT_CHANNELS) {
      const existing = await ctx.db
        .query('channelConfig')
        .withIndex('by_type', (q) => q.eq('channelType', channel.channelType))
        .first();

      if (!existing) {
        await ctx.db.insert('channelConfig', {
          channelType: channel.channelType,
          displayName: channel.displayName,
          enabled: false,
          rateLimitPerMinute: 20,
          updatedAt: Date.now(),
        });
      }
    }
    return null;
  },
});

// Seed default channel configs (internal CLI only)
export const seed = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    for (const channel of DEFAULT_CHANNELS) {
      const existing = await ctx.db
        .query('channelConfig')
        .withIndex('by_type', (q) => q.eq('channelType', channel.channelType))
        .first();

      if (!existing) {
        await ctx.db.insert('channelConfig', {
          channelType: channel.channelType,
          displayName: channel.displayName,
          enabled: false,
          rateLimitPerMinute: 20,
          updatedAt: Date.now(),
        });
      }
    }
    return null;
  },
});
