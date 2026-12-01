import { query, mutation, internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Voice Providers Management
 *
 * Manages voice provider configurations for TTS and STT.
 * Supports ElevenLabs and NVIDIA Personaplex.
 * All public functions require a valid SyncBoard session.
 */

const voiceProviderValidator = v.object({
  _id: v.id('voiceProviders'),
  _creationTime: v.number(),
  providerId: v.string(),
  displayName: v.string(),
  enabled: v.boolean(),
  isDefault: v.boolean(),
  config: v.string(),
  apiKeyEnvVar: v.string(),
  rateLimitPerMinute: v.number(),
  maxSessionDurationSecs: v.number(),
  supportsTTS: v.boolean(),
  supportsSTT: v.boolean(),
  supportsRealtime: v.boolean(),
  updatedAt: v.number(),
});

// List all voice providers
export const list = query({
  args: { sessionToken: v.string() },
  returns: v.array(voiceProviderValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db.query('voiceProviders').take(50);
  },
});

// Get a specific provider
export const get = query({
  args: {
    sessionToken: v.string(),
    providerId: v.string(),
  },
  returns: v.union(voiceProviderValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return (
      (await ctx.db
        .query('voiceProviders')
        .withIndex('by_provider', (q) => q.eq('providerId', args.providerId))
        .first()) ?? null
    );
  },
});

// Get the default provider
export const getDefault = query({
  args: { sessionToken: v.string() },
  returns: v.union(voiceProviderValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const providers = await ctx.db.query('voiceProviders').take(50);
    return (
      providers.find((p) => p.isDefault) ??
      providers.find((p) => p.enabled) ??
      null
    );
  },
});

// Create or update a voice provider
export const upsert = mutation({
  args: {
    sessionToken: v.string(),
    providerId: v.string(),
    displayName: v.string(),
    enabled: v.boolean(),
    isDefault: v.optional(v.boolean()),
    config: v.optional(v.string()),
    apiKeyEnvVar: v.string(),
    rateLimitPerMinute: v.optional(v.number()),
    maxSessionDurationSecs: v.optional(v.number()),
    supportsTTS: v.optional(v.boolean()),
    supportsSTT: v.optional(v.boolean()),
    supportsRealtime: v.optional(v.boolean()),
  },
  returns: v.id('voiceProviders'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const existing = await ctx.db
      .query('voiceProviders')
      .withIndex('by_provider', (q) => q.eq('providerId', args.providerId))
      .first();

    if (args.isDefault) {
      const allProviders = await ctx.db.query('voiceProviders').take(50);
      await Promise.all(
        allProviders
          .filter((p) => p.isDefault)
          .map((p) => ctx.db.patch(p._id, { isDefault: false }))
      );
    }

    if (existing) {
      await ctx.db.patch(existing._id, {
        displayName: args.displayName,
        enabled: args.enabled,
        isDefault: args.isDefault ?? existing.isDefault,
        config: args.config ?? existing.config,
        apiKeyEnvVar: args.apiKeyEnvVar,
        rateLimitPerMinute: args.rateLimitPerMinute ?? existing.rateLimitPerMinute,
        maxSessionDurationSecs:
          args.maxSessionDurationSecs ?? existing.maxSessionDurationSecs,
        supportsTTS: args.supportsTTS ?? existing.supportsTTS,
        supportsSTT: args.supportsSTT ?? existing.supportsSTT,
        supportsRealtime: args.supportsRealtime ?? existing.supportsRealtime,
        updatedAt: Date.now(),
      });
      return existing._id;
    }

    return await ctx.db.insert('voiceProviders', {
      providerId: args.providerId,
      displayName: args.displayName,
      enabled: args.enabled,
      isDefault: args.isDefault ?? false,
      config: args.config ?? '{}',
      apiKeyEnvVar: args.apiKeyEnvVar,
      rateLimitPerMinute: args.rateLimitPerMinute ?? 60,
      maxSessionDurationSecs: args.maxSessionDurationSecs ?? 600,
      supportsTTS: args.supportsTTS ?? true,
      supportsSTT: args.supportsSTT ?? false,
      supportsRealtime: args.supportsRealtime ?? false,
      updatedAt: Date.now(),
    });
  },
});

// Enable/disable a provider
export const setEnabled = mutation({
  args: {
    sessionToken: v.string(),
    providerId: v.string(),
    enabled: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const provider = await ctx.db
      .query('voiceProviders')
      .withIndex('by_provider', (q) => q.eq('providerId', args.providerId))
      .first();

    if (!provider) {
      throw new Error(`Provider not found: ${args.providerId}`);
    }

    await ctx.db.patch(provider._id, {
      enabled: args.enabled,
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Set default provider
export const setDefault = mutation({
  args: {
    sessionToken: v.string(),
    providerId: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const allProviders = await ctx.db.query('voiceProviders').take(50);
    await Promise.all(
      allProviders
        .filter((p) => p.isDefault)
        .map((p) => ctx.db.patch(p._id, { isDefault: false }))
    );

    const provider = await ctx.db
      .query('voiceProviders')
      .withIndex('by_provider', (q) => q.eq('providerId', args.providerId))
      .first();

    if (!provider) {
      throw new Error(`Provider not found: ${args.providerId}`);
    }

    await ctx.db.patch(provider._id, {
      isDefault: true,
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Delete a provider
export const remove = mutation({
  args: {
    sessionToken: v.string(),
    providerId: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const provider = await ctx.db
      .query('voiceProviders')
      .withIndex('by_provider', (q) => q.eq('providerId', args.providerId))
      .first();

    if (!provider) {
      throw new Error(`Provider not found: ${args.providerId}`);
    }

    await ctx.db.delete(provider._id);
    return null;
  },
});

// Seed default providers (internal CLI only)
export const seed = internalMutation({
  args: {},
  returns: v.object({ seeded: v.number() }),
  handler: async (ctx) => {
    const providers = [
      {
        providerId: 'elevenlabs',
        displayName: 'ElevenLabs',
        enabled: false,
        isDefault: true,
        config: JSON.stringify({
          defaultVoiceId: 'EXAVITQu4vr4xnSDxMaL',
          modelId: 'eleven_multilingual_v2',
          stability: 0.5,
          similarityBoost: 0.75,
        }),
        apiKeyEnvVar: 'ELEVENLABS_API_KEY',
        rateLimitPerMinute: 60,
        maxSessionDurationSecs: 600,
        supportsTTS: true,
        supportsSTT: false,
        supportsRealtime: false,
      },
      {
        providerId: 'personaplex',
        displayName: 'NVIDIA Personaplex',
        enabled: false,
        isDefault: false,
        config: JSON.stringify({
          baseUrl: 'https://api.nvidia.com/personaplex/v1',
          defaultVoiceId: 'default',
          sampleRate: 22050,
        }),
        apiKeyEnvVar: 'NVIDIA_API_KEY',
        rateLimitPerMinute: 60,
        maxSessionDurationSecs: 600,
        supportsTTS: true,
        supportsSTT: true,
        supportsRealtime: true,
      },
    ];

    for (const provider of providers) {
      const existing = await ctx.db
        .query('voiceProviders')
        .withIndex('by_provider', (q) => q.eq('providerId', provider.providerId))
        .first();

      if (!existing) {
        await ctx.db.insert('voiceProviders', {
          ...provider,
          updatedAt: Date.now(),
        });
      }
    }

    return { seeded: providers.length };
  },
});
