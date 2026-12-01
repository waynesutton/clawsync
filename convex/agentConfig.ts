import { query, mutation, internalQuery, internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Agent Configuration
 *
 * Stores the agent's identity, model settings, and UI config.
 * SyncBoard edits these values; the agent reads them at runtime.
 */

const agentConfigDocValidator = v.object({
  _id: v.id('agentConfig'),
  _creationTime: v.number(),
  name: v.string(),
  soulDocument: v.string(),
  systemPrompt: v.string(),
  model: v.string(),
  modelProvider: v.string(),
  fallbackModel: v.optional(v.string()),
  fallbackProvider: v.optional(v.string()),
  voiceEnabled: v.boolean(),
  voiceId: v.optional(v.string()),
  domainAllowlist: v.array(v.string()),
  uiConfig: v.string(),
  updatedAt: v.number(),
});

const publicAgentConfigValidator = v.object({
  name: v.string(),
  model: v.string(),
  modelProvider: v.string(),
  voiceEnabled: v.boolean(),
  uiConfig: v.string(),
});

// sec-check: public — trimmed public agent identity and UI settings (no soulDocument, systemPrompt, or domainAllowlist)
export const getPublicConfig = query({
  args: {},
  returns: v.union(publicAgentConfigValidator, v.null()),
  handler: async (ctx) => {
    const config = await ctx.db.query('agentConfig').first();
    if (!config) return null;
    return {
      name: config.name,
      model: config.model,
      modelProvider: config.modelProvider,
      voiceEnabled: config.voiceEnabled,
      uiConfig: config.uiConfig,
    };
  },
});

// Get the full current agent config (SyncBoard admin only)
export const get = query({
  args: { sessionToken: v.string() },
  returns: v.union(agentConfigDocValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return (await ctx.db.query('agentConfig').first()) ?? null;
  },
});

// Internal query for agent to load config
export const getConfig = internalQuery({
  args: {},
  returns: v.union(agentConfigDocValidator, v.null()),
  handler: async (ctx) => {
    return (await ctx.db.query('agentConfig').first()) ?? null;
  },
});

// Internal query for API to get public config (no secrets)
export const getPublic = internalQuery({
  args: {},
  returns: v.union(
    v.object({
      name: v.string(),
      model: v.string(),
      modelProvider: v.string(),
      voiceEnabled: v.boolean(),
      domainAllowlist: v.array(v.string()),
      uiConfig: v.string(),
    }),
    v.null()
  ),
  handler: async (ctx) => {
    const config = await ctx.db.query('agentConfig').first();
    if (!config) return null;

    return {
      name: config.name,
      model: config.model,
      modelProvider: config.modelProvider,
      voiceEnabled: config.voiceEnabled,
      domainAllowlist: config.domainAllowlist,
      uiConfig: config.uiConfig,
    };
  },
});

// Update agent config (SyncBoard admin only)
export const update = mutation({
  args: {
    sessionToken: v.string(),
    name: v.optional(v.string()),
    soulDocument: v.optional(v.string()),
    systemPrompt: v.optional(v.string()),
    model: v.optional(v.string()),
    modelProvider: v.optional(v.string()),
    fallbackModel: v.optional(v.string()),
    fallbackProvider: v.optional(v.string()),
    voiceEnabled: v.optional(v.boolean()),
    voiceId: v.optional(v.string()),
    domainAllowlist: v.optional(v.array(v.string())),
    uiConfig: v.optional(v.string()),
  },
  returns: v.id('agentConfig'),
  handler: async (ctx, args) => {
    const { sessionToken, ...updates } = args;
    await requireSyncboardSession(ctx, sessionToken);
    const existing = await ctx.db.query('agentConfig').first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...updates,
        updatedAt: Date.now(),
      });
      return existing._id;
    }

    // Create new config if none exists
    return await ctx.db.insert('agentConfig', {
      name: updates.name ?? 'ClawSync Agent',
      soulDocument: updates.soulDocument ?? '',
      systemPrompt: updates.systemPrompt ?? '',
      model: updates.model ?? 'claude-sonnet-4-20250514',
      modelProvider: updates.modelProvider ?? 'anthropic',
      fallbackModel: updates.fallbackModel,
      fallbackProvider: updates.fallbackProvider,
      voiceEnabled: updates.voiceEnabled ?? false,
      voiceId: updates.voiceId,
      domainAllowlist: updates.domainAllowlist ?? [],
      uiConfig:
        updates.uiConfig ??
        JSON.stringify({
          showActivityFeed: true,
          showVoiceToggle: false,
          showModelBadge: true,
          showSkillIndicators: true,
          showTypingIndicator: true,
          chatPlaceholder: 'Ask me anything...',
          maxMessageLength: 4000,
        }),
      updatedAt: Date.now(),
    });
  },
});

// Seed default config (internal CLI only)
export const seed = internalMutation({
  args: {
    soulDocument: v.string(),
  },
  returns: v.id('agentConfig'),
  handler: async (ctx, args) => {
    const existing = await ctx.db.query('agentConfig').first();
    if (existing) {
      return existing._id;
    }

    return await ctx.db.insert('agentConfig', {
      name: 'ClawSync Agent',
      soulDocument: args.soulDocument,
      systemPrompt: 'You are a helpful AI assistant.',
      model: 'claude-sonnet-4-20250514',
      modelProvider: 'anthropic',
      voiceEnabled: false,
      domainAllowlist: [],
      uiConfig: JSON.stringify({
        showActivityFeed: true,
        showVoiceToggle: false,
        showModelBadge: true,
        showSkillIndicators: true,
        showTypingIndicator: true,
        chatPlaceholder: 'Ask me anything...',
        maxMessageLength: 4000,
      }),
      updatedAt: Date.now(),
    });
  },
});
