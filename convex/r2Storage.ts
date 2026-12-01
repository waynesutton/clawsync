import { mutation, query } from './_generated/server';
import { ConvexError, v } from 'convex/values';
import { R2 } from '@convex-dev/r2';
import { components } from './_generated/api';
import { requireSyncboardSession } from './lib/syncboard';
import { rateLimiter } from './rateLimits';

/**
 * R2 Storage (Cloudflare R2 via @convex-dev/r2)
 *
 * Optional backend: only works when R2_* env vars are configured.
 * Convex native storage is the default and always available.
 * All public functions require a valid SyncBoard session.
 */

const r2 = new R2(components.r2);

const ALLOWED_R2_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'application/json',
  'audio/mpeg',
  'audio/wav',
  'audio/webm',
  'video/mp4',
  'video/webm',
]);
const MAX_R2_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

// Generate a presigned upload URL for R2
export const generateUploadUrl = mutation({
  args: { sessionToken: v.string() },
  returns: v.object({ key: v.string(), url: v.string() }),
  handler: async (ctx, args) => {
    const session = await requireSyncboardSession(ctx, args.sessionToken);
    await rateLimiter.limit(ctx, 'uploads', {
      key: `r2_${session._id}`,
      throws: true,
    });
    const key = `uploads/${Date.now()}-${crypto.randomUUID()}`;
    return await r2.generateUploadUrl(key);
  },
});

// Save R2 file metadata after upload
export const saveFile = mutation({
  args: {
    sessionToken: v.string(),
    r2Key: v.string(),
    filename: v.string(),
    contentType: v.string(),
    size: v.number(),
  },
  returns: v.id('mediaFiles'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    if (
      !args.r2Key.startsWith('uploads/') ||
      args.r2Key.includes('..') ||
      !ALLOWED_R2_TYPES.has(args.contentType) ||
      !Number.isFinite(args.size) ||
      args.size <= 0 ||
      args.size > MAX_R2_UPLOAD_BYTES
    ) {
      throw new ConvexError('INVALID_FILE');
    }

    const url = await r2.getUrl(args.r2Key);
    return await ctx.db.insert('mediaFiles', {
      filename: args.filename,
      contentType: args.contentType,
      size: args.size,
      storageBackend: 'r2',
      r2Key: args.r2Key,
      url: url ?? undefined,
      createdAt: Date.now(),
    });
  },
});

// Get a fresh URL for an R2 file
export const getUrl = query({
  args: {
    sessionToken: v.string(),
    r2Key: v.string(),
  },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await r2.getUrl(args.r2Key);
  },
});

// Check if R2 is configured (frontend uses this to show/hide R2 option)
export const isConfigured = query({
  args: { sessionToken: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    // R2 component is registered but may not have env vars set.
    // The component will throw at runtime if env vars are missing.
    // We return true here; actual errors surface on upload attempt.
    return true;
  },
});
