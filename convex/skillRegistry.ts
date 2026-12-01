import { query, mutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Skill Registry
 *
 * Manages all three types of skills: template, webhook, and code.
 * All public functions require a valid SyncBoard session.
 */

const skillDocValidator = v.object({
  _id: v.id('skillRegistry'),
  _creationTime: v.number(),
  name: v.string(),
  description: v.string(),
  skillType: v.union(
    v.literal('template'),
    v.literal('webhook'),
    v.literal('code')
  ),
  templateId: v.optional(v.string()),
  config: v.optional(v.string()),
  status: v.union(
    v.literal('active'),
    v.literal('inactive'),
    v.literal('pending')
  ),
  permissions: v.array(v.string()),
  rateLimitPerMinute: v.number(),
  timeoutMs: v.optional(v.number()),
  supportsImages: v.optional(v.boolean()),
  supportsStreaming: v.optional(v.boolean()),
  uiMeta: v.optional(v.string()),
  approved: v.boolean(),
  approvedAt: v.optional(v.number()),
  createdAt: v.number(),
  updatedAt: v.number(),
});

// Get all skills (SyncBoard admin only)
export const list = query({
  args: { sessionToken: v.string() },
  returns: v.array(skillDocValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db.query('skillRegistry').order('desc').take(100);
  },
});

// Get active and approved skills (internal, for tool loading)
export const getActiveApproved = internalQuery({
  args: {},
  returns: v.array(skillDocValidator),
  handler: async (ctx) => {
    const active = await ctx.db
      .query('skillRegistry')
      .withIndex('by_status', (q) => q.eq('status', 'active'))
      .take(100);
    return active.filter((s) => s.approved);
  },
});

// Get skill by name (SyncBoard admin only)
export const getByName = query({
  args: {
    sessionToken: v.string(),
    name: v.string(),
  },
  returns: v.union(skillDocValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return (
      (await ctx.db
        .query('skillRegistry')
        .withIndex('by_name', (q) => q.eq('name', args.name))
        .first()) ?? null
    );
  },
});

// Get skill by ID (SyncBoard admin only)
export const get = query({
  args: {
    sessionToken: v.string(),
    id: v.id('skillRegistry'),
  },
  returns: v.union(skillDocValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return (await ctx.db.get(args.id)) ?? null;
  },
});

// Create a new skill (SyncBoard admin only)
export const create = mutation({
  args: {
    sessionToken: v.string(),
    name: v.string(),
    description: v.string(),
    skillType: v.union(
      v.literal('template'),
      v.literal('webhook'),
      v.literal('code')
    ),
    templateId: v.optional(v.string()),
    config: v.optional(v.string()),
    permissions: v.optional(v.array(v.string())),
    rateLimitPerMinute: v.optional(v.number()),
    timeoutMs: v.optional(v.number()),
    supportsImages: v.optional(v.boolean()),
    supportsStreaming: v.optional(v.boolean()),
    uiMeta: v.optional(v.string()),
  },
  returns: v.id('skillRegistry'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const existing = await ctx.db
      .query('skillRegistry')
      .withIndex('by_name', (q) => q.eq('name', args.name))
      .first();

    if (existing) {
      throw new Error(`Skill with name "${args.name}" already exists`);
    }

    const now = Date.now();
    return await ctx.db.insert('skillRegistry', {
      name: args.name,
      description: args.description,
      skillType: args.skillType,
      templateId: args.templateId,
      config: args.config,
      status: 'pending',
      permissions: args.permissions ?? [],
      rateLimitPerMinute: args.rateLimitPerMinute ?? 30,
      timeoutMs: args.timeoutMs ?? 30000,
      supportsImages: args.supportsImages ?? false,
      supportsStreaming: args.supportsStreaming ?? false,
      uiMeta: args.uiMeta,
      approved: false,
      createdAt: now,
      updatedAt: now,
    });
  },
});

// Update a skill (SyncBoard admin only)
export const update = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('skillRegistry'),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    config: v.optional(v.string()),
    status: v.optional(
      v.union(
        v.literal('active'),
        v.literal('inactive'),
        v.literal('pending')
      )
    ),
    permissions: v.optional(v.array(v.string())),
    rateLimitPerMinute: v.optional(v.number()),
    timeoutMs: v.optional(v.number()),
    supportsImages: v.optional(v.boolean()),
    supportsStreaming: v.optional(v.boolean()),
    uiMeta: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { sessionToken, id, ...updates } = args;
    await requireSyncboardSession(ctx, sessionToken);
    await ctx.db.patch(id, {
      ...updates,
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Approve a skill (SyncBoard admin only)
export const approve = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('skillRegistry'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.patch(args.id, {
      approved: true,
      approvedAt: Date.now(),
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Reject/unapprove a skill (SyncBoard admin only)
export const reject = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('skillRegistry'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.patch(args.id, {
      approved: false,
      status: 'inactive',
      updatedAt: Date.now(),
    });
    return null;
  },
});

// Delete a skill (SyncBoard admin only)
export const remove = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('skillRegistry'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const secrets = await ctx.db
      .query('skillSecrets')
      .withIndex('by_skill', (q) => q.eq('skillId', args.id))
      .collect();

    await Promise.all(secrets.map((secret) => ctx.db.delete(secret._id)));
    await ctx.db.delete(args.id);
    return null;
  },
});
