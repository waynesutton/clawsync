import { query, mutation } from './_generated/server';
import { ConvexError, v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';
import { rateLimiter } from './rateLimits';

/**
 * Media / File Storage (Convex Native)
 *
 * Handles file uploads using Convex's built-in storage.
 * R2 uploads are handled separately in r2Storage.ts.
 * All public functions require a valid SyncBoard session.
 */

const ALLOWED_MEDIA_TYPES = new Set([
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
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

// Generate a Convex upload URL for the client
export const generateUploadUrl = mutation({
  args: { sessionToken: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const session = await requireSyncboardSession(ctx, args.sessionToken);
    await rateLimiter.limit(ctx, 'uploads', {
      key: `convex_${session._id}`,
      throws: true,
    });
    return await ctx.storage.generateUploadUrl();
  },
});

// Save file metadata after upload completes, verifying server storage metadata
export const saveFile = mutation({
  args: {
    sessionToken: v.string(),
    storageId: v.id('_storage'),
    filename: v.string(),
    contentType: v.string(),
    size: v.number(),
  },
  returns: v.id('mediaFiles'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    // Verify stored file type and size against Convex _storage metadata
    const meta = await ctx.db.system.get(args.storageId);
    const verifiedType = meta?.contentType ?? '';
    if (
      !meta ||
      !ALLOWED_MEDIA_TYPES.has(verifiedType) ||
      meta.size <= 0 ||
      meta.size > MAX_UPLOAD_BYTES
    ) {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError('INVALID_FILE');
    }

    const url = await ctx.storage.getUrl(args.storageId);
    return await ctx.db.insert('mediaFiles', {
      filename: args.filename,
      contentType: verifiedType,
      size: meta.size,
      storageBackend: 'convex',
      storageId: args.storageId,
      url: url ?? undefined,
      createdAt: Date.now(),
    });
  },
});

// List media files with optional backend filter
export const list = query({
  args: {
    sessionToken: v.string(),
    backend: v.optional(v.union(v.literal('convex'), v.literal('r2'))),
    limit: v.optional(v.number()),
  },
  returns: v.array(
    v.object({
      _id: v.id('mediaFiles'),
      _creationTime: v.number(),
      filename: v.string(),
      contentType: v.string(),
      size: v.number(),
      storageBackend: v.union(v.literal('convex'), v.literal('r2')),
      storageId: v.optional(v.id('_storage')),
      r2Key: v.optional(v.string()),
      url: v.optional(v.string()),
      uploadedBy: v.optional(v.string()),
      createdAt: v.number(),
    })
  ),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    const take = Math.min(args.limit ?? 50, 200);
    if (args.backend) {
      return await ctx.db
        .query('mediaFiles')
        .withIndex('by_backend', (q) => q.eq('storageBackend', args.backend!))
        .order('desc')
        .take(take);
    }
    return await ctx.db
      .query('mediaFiles')
      .withIndex('by_createdAt')
      .order('desc')
      .take(take);
  },
});

// Delete a media file
export const deleteFile = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('mediaFiles'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    const file = await ctx.db.get(args.id);
    if (!file) return null;

    if (file.storageBackend === 'convex' && file.storageId) {
      await ctx.storage.delete(file.storageId);
    }

    await ctx.db.delete(args.id);
    return null;
  },
});

// Get total storage stats
export const getStats = query({
  args: { sessionToken: v.string() },
  returns: v.object({
    totalFiles: v.number(),
    convexFiles: v.number(),
    r2Files: v.number(),
    totalSize: v.number(),
  }),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    const all = await ctx.db.query('mediaFiles').take(1000);
    const convexFiles = all.filter((f) => f.storageBackend === 'convex');
    const r2Files = all.filter((f) => f.storageBackend === 'r2');
    const totalSize = all.reduce((acc, f) => acc + f.size, 0);

    return {
      totalFiles: all.length,
      convexFiles: convexFiles.length,
      r2Files: r2Files.length,
      totalSize,
    };
  },
});
