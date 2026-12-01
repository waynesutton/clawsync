import { query, mutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * Skill Secrets
 *
 * Storage for skill-specific secrets (API keys, tokens).
 * All public functions require a valid SyncBoard session.
 */

// Get secrets for a skill (masked for SyncBoard display)
export const listMasked = query({
  args: {
    sessionToken: v.string(),
    skillId: v.id('skillRegistry'),
  },
  returns: v.array(
    v.object({
      _id: v.id('skillSecrets'),
      key: v.string(),
      maskedValue: v.string(),
      createdAt: v.number(),
    })
  ),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const secrets = await ctx.db
      .query('skillSecrets')
      .withIndex('by_skill', (q) => q.eq('skillId', args.skillId))
      .take(100);

    return secrets.map((s) => ({
      _id: s._id,
      key: s.key,
      maskedValue: '****' + s.encryptedValue.slice(-4),
      createdAt: s.createdAt,
    }));
  },
});

// Get secrets for a skill (internal, for skill execution)
export const getBySkill = internalQuery({
  args: { skillId: v.id('skillRegistry') },
  returns: v.array(
    v.object({
      _id: v.id('skillSecrets'),
      _creationTime: v.number(),
      skillId: v.id('skillRegistry'),
      key: v.string(),
      encryptedValue: v.string(),
      createdAt: v.number(),
    })
  ),
  handler: async (ctx, args) => {
    return await ctx.db
      .query('skillSecrets')
      .withIndex('by_skill', (q) => q.eq('skillId', args.skillId))
      .collect();
  },
});

// Add a secret for a skill
export const add = mutation({
  args: {
    sessionToken: v.string(),
    skillId: v.id('skillRegistry'),
    key: v.string(),
    value: v.string(),
  },
  returns: v.id('skillSecrets'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const existing = await ctx.db
      .query('skillSecrets')
      .withIndex('by_skill', (q) => q.eq('skillId', args.skillId))
      .filter((q) => q.eq(q.field('key'), args.key))
      .first();

    if (existing) {
      throw new Error(`Secret with key "${args.key}" already exists`);
    }

    return await ctx.db.insert('skillSecrets', {
      skillId: args.skillId,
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
    id: v.id('skillSecrets'),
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
    id: v.id('skillSecrets'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.delete(args.id);
    return null;
  },
});
