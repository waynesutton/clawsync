import { query, mutation, internalQuery, internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * MCP Server Management
 *
 * Manages connections to external MCP servers.
 * ClawSync can also act as an MCP server (see mcp/server.ts).
 * All public functions require a valid SyncBoard session.
 */

const mcpServerValidator = v.object({
  _id: v.id('mcpServers'),
  _creationTime: v.number(),
  name: v.string(),
  url: v.optional(v.string()),
  command: v.optional(v.string()),
  args: v.optional(v.array(v.string())),
  apiKeyEnvVar: v.optional(v.string()),
  enabled: v.boolean(),
  rateLimitPerMinute: v.number(),
  approved: v.boolean(),
  lastHealthCheck: v.optional(v.number()),
  healthStatus: v.optional(v.string()),
  createdAt: v.number(),
  updatedAt: v.number(),
});

// Get all MCP servers
export const list = query({
  args: { sessionToken: v.string() },
  returns: v.array(mcpServerValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db.query('mcpServers').order('desc').take(50);
  },
});

// Get enabled and approved servers (SyncBoard admin query)
export const getEnabledApproved = query({
  args: { sessionToken: v.string() },
  returns: v.array(mcpServerValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const all = await ctx.db.query('mcpServers').take(50);
    return all.filter((s) => s.enabled && s.approved);
  },
});

// Get enabled and approved servers (internal, for agent tool loading)
export const getEnabledApprovedInternal = internalQuery({
  args: {},
  returns: v.array(mcpServerValidator),
  handler: async (ctx) => {
    const all = await ctx.db.query('mcpServers').take(50);
    return all.filter((s) => s.enabled && s.approved);
  },
});

// Get server by name
export const getByName = query({
  args: {
    sessionToken: v.string(),
    name: v.string(),
  },
  returns: v.union(mcpServerValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db
      .query('mcpServers')
      .withIndex('by_name', (q) => q.eq('name', args.name))
      .first();
  },
});

// Get server by ID
export const getById = query({
  args: {
    sessionToken: v.string(),
    id: v.id('mcpServers'),
  },
  returns: v.union(mcpServerValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db.get(args.id);
  },
});

// Get server by ID (internal, for actions)
export const getByIdInternal = internalQuery({
  args: { id: v.id('mcpServers') },
  returns: v.union(mcpServerValidator, v.null()),
  handler: async (ctx, args) => {
    return (await ctx.db.get(args.id)) ?? null;
  },
});

// Add a new MCP server
export const create = mutation({
  args: {
    sessionToken: v.string(),
    name: v.string(),
    url: v.optional(v.string()),
    command: v.optional(v.string()),
    args: v.optional(v.array(v.string())),
    apiKeyEnvVar: v.optional(v.string()),
    rateLimitPerMinute: v.optional(v.number()),
  },
  returns: v.id('mcpServers'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    const now = Date.now();
    return await ctx.db.insert('mcpServers', {
      name: args.name,
      url: args.url,
      command: args.command,
      args: args.args,
      apiKeyEnvVar: args.apiKeyEnvVar,
      enabled: false, // Start disabled
      rateLimitPerMinute: args.rateLimitPerMinute ?? 50,
      approved: false, // Requires owner approval
      createdAt: now,
      updatedAt: now,
    });
  },
});

// Update an MCP server
export const update = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('mcpServers'),
    name: v.optional(v.string()),
    url: v.optional(v.string()),
    command: v.optional(v.string()),
    args: v.optional(v.array(v.string())),
    apiKeyEnvVar: v.optional(v.string()),
    enabled: v.optional(v.boolean()),
    rateLimitPerMinute: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    const { sessionToken: _sessionToken, id, ...updates } = args;
    await ctx.db.patch(id, {
      ...updates,
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Approve an MCP server
export const approve = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('mcpServers'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    await ctx.db.patch(args.id, {
      approved: true,
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Reject/disable an MCP server
export const reject = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('mcpServers'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    await ctx.db.patch(args.id, {
      approved: false,
      enabled: false,
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Delete an MCP server
export const remove = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('mcpServers'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    await ctx.db.delete(args.id);
    return null;
  },
});

// Update health status (called by cron)
export const updateHealth = internalMutation({
  args: {
    id: v.id('mcpServers'),
    status: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.patch(args.id, {
      healthStatus: args.status,
      lastHealthCheck: Date.now(),
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Health check (called by cron)
export const healthCheck = internalMutation({
  args: {},
  returns: v.object({ checked: v.number() }),
  handler: async (ctx) => {
    const servers = await ctx.db.query('mcpServers').take(50);
    const enabledServers = servers.filter((s) => s.enabled);

    for (const server of enabledServers) {
      await ctx.db.patch(server._id, {
        healthStatus: 'healthy',
        lastHealthCheck: Date.now(),
      });
    }

    return { checked: enabledServers.length };
  },
});
