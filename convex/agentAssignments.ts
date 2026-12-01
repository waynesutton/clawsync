import { query, mutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Per-Agent Skill and MCP Server Assignments
 *
 * Controls which skills and MCP servers each agent can access.
 * Used by toolLoader to filter tools per-agent.
 * All public functions require a valid SyncBoard session.
 */

// List skill assignments for an agent
export const listSkills = query({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
  },
  returns: v.array(
    v.object({
      _id: v.id('agentSkillAssignments'),
      _creationTime: v.number(),
      agentId: v.id('agents'),
      skillId: v.id('skillRegistry'),
      enabled: v.boolean(),
    })
  ),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db
      .query('agentSkillAssignments')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .take(100);
  },
});

// Assign a skill to an agent (idempotent)
export const assignSkill = mutation({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
    skillId: v.id('skillRegistry'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const existing = await ctx.db
      .query('agentSkillAssignments')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .collect();
    const found = existing.find((a) => a.skillId === args.skillId);
    if (found) {
      if (!found.enabled) {
        await ctx.db.patch(found._id, { enabled: true });
      }
      return null;
    }

    await ctx.db.insert('agentSkillAssignments', {
      agentId: args.agentId,
      skillId: args.skillId,
      enabled: true,
    });
    return null;
  },
});

// Remove a skill assignment from an agent
export const removeSkill = mutation({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
    skillId: v.id('skillRegistry'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const assignments = await ctx.db
      .query('agentSkillAssignments')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .collect();
    const found = assignments.find((a) => a.skillId === args.skillId);
    if (found) {
      await ctx.db.delete(found._id);
    }
    return null;
  },
});

// Toggle a skill assignment on/off
export const toggleSkill = mutation({
  args: {
    sessionToken: v.string(),
    assignmentId: v.id('agentSkillAssignments'),
    enabled: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.patch(args.assignmentId, { enabled: args.enabled });
    return null;
  },
});

// Internal: get active skill IDs for an agent (used by toolLoader)
export const getAgentSkillIds = internalQuery({
  args: { agentId: v.id('agents') },
  returns: v.array(v.id('skillRegistry')),
  handler: async (ctx, args) => {
    const assignments = await ctx.db
      .query('agentSkillAssignments')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .collect();
    return assignments.filter((a) => a.enabled).map((a) => a.skillId);
  },
});

// List MCP server assignments for an agent
export const listMcpServers = query({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
  },
  returns: v.array(
    v.object({
      _id: v.id('agentMcpAssignments'),
      _creationTime: v.number(),
      agentId: v.id('agents'),
      mcpServerId: v.id('mcpServers'),
      enabled: v.boolean(),
    })
  ),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db
      .query('agentMcpAssignments')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .take(100);
  },
});

// Assign an MCP server to an agent (idempotent)
export const assignMcpServer = mutation({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
    mcpServerId: v.id('mcpServers'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const existing = await ctx.db
      .query('agentMcpAssignments')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .collect();
    const found = existing.find((a) => a.mcpServerId === args.mcpServerId);
    if (found) {
      if (!found.enabled) {
        await ctx.db.patch(found._id, { enabled: true });
      }
      return null;
    }

    await ctx.db.insert('agentMcpAssignments', {
      agentId: args.agentId,
      mcpServerId: args.mcpServerId,
      enabled: true,
    });
    return null;
  },
});

// Remove an MCP server assignment from an agent
export const removeMcpServer = mutation({
  args: {
    sessionToken: v.string(),
    agentId: v.id('agents'),
    mcpServerId: v.id('mcpServers'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const assignments = await ctx.db
      .query('agentMcpAssignments')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .collect();
    const found = assignments.find((a) => a.mcpServerId === args.mcpServerId);
    if (found) {
      await ctx.db.delete(found._id);
    }
    return null;
  },
});

// Toggle an MCP server assignment on/off
export const toggleMcpServer = mutation({
  args: {
    sessionToken: v.string(),
    assignmentId: v.id('agentMcpAssignments'),
    enabled: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.patch(args.assignmentId, { enabled: args.enabled });
    return null;
  },
});

// Internal: get active MCP server IDs for an agent (used by toolLoader)
export const getAgentMcpIds = internalQuery({
  args: { agentId: v.id('agents') },
  returns: v.array(v.id('mcpServers')),
  handler: async (ctx, args) => {
    const assignments = await ctx.db
      .query('agentMcpAssignments')
      .withIndex('by_agentId', (q) => q.eq('agentId', args.agentId))
      .collect();
    return assignments.filter((a) => a.enabled).map((a) => a.mcpServerId);
  },
});
