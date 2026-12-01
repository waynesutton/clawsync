import { query, mutation, internalQuery, internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Multi-Agent CRUD
 *
 * Manages individual agent configurations. Each agent has its own
 * model, soul, skills, MCP servers, and status/mode controls.
 */

const agentValidator = v.object({
  _id: v.id('agents'),
  _creationTime: v.number(),
  name: v.string(),
  description: v.optional(v.string()),
  soulId: v.optional(v.id('souls')),
  soulDocument: v.optional(v.string()),
  systemPrompt: v.optional(v.string()),
  model: v.string(),
  modelProvider: v.string(),
  fallbackModel: v.optional(v.string()),
  fallbackProvider: v.optional(v.string()),
  status: v.string(),
  mode: v.string(),
  avatar: v.optional(v.string()),
  isDefault: v.boolean(),
  order: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

const publicAgentValidator = v.object({
  _id: v.id('agents'),
  name: v.string(),
  description: v.optional(v.string()),
  modelProvider: v.string(),
  status: v.string(),
  mode: v.string(),
  avatar: v.optional(v.string()),
  isDefault: v.boolean(),
  order: v.number(),
});

// sec-check: public — trimmed public agent list for chat AgentSelector (omits soulDocument and systemPrompt)
export const listPublic = query({
  args: {},
  returns: v.array(publicAgentValidator),
  handler: async (ctx) => {
    const agents = await ctx.db.query('agents').withIndex('by_order').take(50);
    return agents.map((a) => ({
      _id: a._id,
      name: a.name,
      description: a.description,
      modelProvider: a.modelProvider,
      status: a.status,
      mode: a.mode,
      avatar: a.avatar,
      isDefault: a.isDefault,
      order: a.order,
    }));
  },
});

// List all agents ordered by display order (SyncBoard admin only)
export const list = query({
  args: { sessionToken: v.string() },
  returns: v.array(agentValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db.query('agents').withIndex('by_order').take(100);
  },
});

// Get a single agent by ID (SyncBoard admin only)
export const get = query({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
  },
  returns: v.union(agentValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return (await ctx.db.get(args.agentId)) ?? null;
  },
});

// Internal: get agent for backend use (actions)
export const getInternal = internalQuery({
  args: { agentId: v.id('agents') },
  returns: v.union(agentValidator, v.null()),
  handler: async (ctx, args) => {
    return (await ctx.db.get(args.agentId)) ?? null;
  },
});

// Internal: get the default agent (first with isDefault=true, or first by order)
export const getDefault = internalQuery({
  args: {},
  returns: v.union(agentValidator, v.null()),
  handler: async (ctx) => {
    const defaultAgent = await ctx.db
      .query('agents')
      .withIndex('by_default', (q) => q.eq('isDefault', true))
      .first();
    if (defaultAgent) return defaultAgent;

    const first = await ctx.db.query('agents').withIndex('by_order').first();
    return first ?? null;
  },
});

// Create a new agent (SyncBoard admin only)
export const create = mutation({
  args: {
    sessionToken: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    soulId: v.optional(v.id('souls')),
    soulDocument: v.optional(v.string()),
    systemPrompt: v.optional(v.string()),
    model: v.string(),
    modelProvider: v.string(),
    fallbackModel: v.optional(v.string()),
    fallbackProvider: v.optional(v.string()),
    avatar: v.optional(v.string()),
    isDefault: v.optional(v.boolean()),
  },
  returns: v.id('agents'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const now = Date.now();

    const existing = await ctx.db.query('agents').withIndex('by_order').take(100);
    const maxOrder = existing.length > 0 ? Math.max(...existing.map((a) => a.order)) : -1;

    const isDefault = args.isDefault ?? existing.length === 0;
    if (isDefault) {
      const currentDefaults = await ctx.db
        .query('agents')
        .withIndex('by_default', (q) => q.eq('isDefault', true))
        .collect();
      await Promise.all(
        currentDefaults.map((a) => ctx.db.patch(a._id, { isDefault: false }))
      );
    }

    return await ctx.db.insert('agents', {
      name: args.name,
      description: args.description,
      soulId: args.soulId,
      soulDocument: args.soulDocument,
      systemPrompt: args.systemPrompt,
      model: args.model,
      modelProvider: args.modelProvider,
      fallbackModel: args.fallbackModel,
      fallbackProvider: args.fallbackProvider,
      status: 'idle',
      mode: 'auto',
      avatar: args.avatar,
      isDefault,
      order: maxOrder + 1,
      createdAt: now,
      updatedAt: now,
    });
  },
});

// Update an agent's configuration (SyncBoard admin only)
export const update = mutation({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    soulId: v.optional(v.id('souls')),
    soulDocument: v.optional(v.string()),
    systemPrompt: v.optional(v.string()),
    model: v.optional(v.string()),
    modelProvider: v.optional(v.string()),
    fallbackModel: v.optional(v.string()),
    fallbackProvider: v.optional(v.string()),
    avatar: v.optional(v.string()),
    isDefault: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { sessionToken, agentId, ...fields } = args;
    await requireSyncboardSession(ctx, sessionToken);

    if (fields.isDefault === true) {
      const currentDefaults = await ctx.db
        .query('agents')
        .withIndex('by_default', (q) => q.eq('isDefault', true))
        .collect();
      await Promise.all(
        currentDefaults
          .filter((a) => a._id !== agentId)
          .map((a) => ctx.db.patch(a._id, { isDefault: false }))
      );
    }

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) {
        patch[key] = value;
      }
    }

    await ctx.db.patch(agentId, patch);
    return null;
  },
});

// Update agent status (SyncBoard admin only)
export const updateStatus = mutation({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
    status: v.union(
      v.literal('running'),
      v.literal('paused'),
      v.literal('idle'),
      v.literal('error')
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.patch(args.agentId, {
      status: args.status,
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Update agent mode (SyncBoard admin only)
export const updateMode = mutation({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
    mode: v.union(
      v.literal('auto'),
      v.literal('paused'),
      v.literal('single_task'),
      v.literal('think_to_continue')
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const statusPatch = args.mode === 'paused' ? { status: 'paused' as const } : {};
    await ctx.db.patch(args.agentId, {
      mode: args.mode,
      ...statusPatch,
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Delete an agent and its assignments (SyncBoard admin only)
export const remove = mutation({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    const skillAssignments = await ctx.db
      .query('agentSkillAssignments')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .collect();
    await Promise.all(skillAssignments.map((a) => ctx.db.delete(a._id)));

    const mcpAssignments = await ctx.db
      .query('agentMcpAssignments')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .collect();
    await Promise.all(mcpAssignments.map((a) => ctx.db.delete(a._id)));

    await ctx.db.delete(args.agentId);
    return null;
  },
});

// Reorder agents (SyncBoard admin only)
export const reorder = mutation({
  args: {
    sessionToken: v.string(),
    agentIds: v.array(v.id('agents')),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await Promise.all(
      args.agentIds.map((id, index) =>
        ctx.db.patch(id, { order: index, updatedAt: Date.now() })
      )
    );
    return null;
  },
});

// Internal: list all agents (for HTTP API and toolLoader)
export const listAll = internalQuery({
  args: {},
  returns: v.array(agentValidator),
  handler: async (ctx) => {
    return await ctx.db.query('agents').withIndex('by_order').take(100);
  },
});

// Internal: migrate from agentConfig to agents table (one-time)
export const migrateFromConfig = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const existing = await ctx.db.query('agents').first();
    if (existing) return null;

    const config = await ctx.db.query('agentConfig').first();
    if (!config) return null;

    const now = Date.now();

    const soulId = await ctx.db.insert('souls', {
      name: 'Default Soul',
      document: config.soulDocument,
      systemPrompt: config.systemPrompt,
      createdAt: now,
      updatedAt: now,
    });

    const agentId = await ctx.db.insert('agents', {
      name: config.name,
      soulId,
      model: config.model,
      modelProvider: config.modelProvider,
      fallbackModel: config.fallbackModel,
      fallbackProvider: config.fallbackProvider,
      status: 'idle',
      mode: 'auto',
      isDefault: true,
      order: 0,
      createdAt: now,
      updatedAt: now,
    });

    const skills = await ctx.db
      .query('skillRegistry')
      .withIndex('by_status', (q) => q.eq('status', 'active'))
      .collect();
    await Promise.all(
      skills
        .filter((s) => s.approved)
        .map((s) =>
          ctx.db.insert('agentSkillAssignments', {
            agentId,
            skillId: s._id,
            enabled: true,
          })
        )
    );

    const mcpServers = await ctx.db.query('mcpServers').collect();
    await Promise.all(
      mcpServers
        .filter((m) => m.enabled && m.approved)
        .map((m) =>
          ctx.db.insert('agentMcpAssignments', {
            agentId,
            mcpServerId: m._id,
            enabled: true,
          })
        )
    );

    return null;
  },
});
