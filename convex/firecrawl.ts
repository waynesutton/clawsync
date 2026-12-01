import { FirecrawlScrape, type ScrapeFormat } from 'convex-firecrawl-scrape';
import type { GenericDataModel, GenericMutationCtx, GenericQueryCtx } from 'convex/server';
import { ConvexError, v } from 'convex/values';
import { internalMutation, internalQuery, mutation, query } from './_generated/server';
import { components } from './_generated/api';
import { requireSyncboardSession } from './lib/syncboard';
import { rateLimiter } from './rateLimits';

/**
 * Firecrawl (Web Scraping via convex-firecrawl-scrape)
 *
 * Optional feature: requires FIRECRAWL_API_KEY environment variable.
 * All public functions verify a SyncBoard session server-side.
 */

const formatValidator = v.union(
  v.literal('markdown'),
  v.literal('html'),
  v.literal('rawHtml'),
  v.literal('links'),
  v.literal('images'),
  v.literal('summary'),
  v.literal('screenshot')
);

const scrapeOptionsValidator = v.optional(
  v.object({
    formats: v.optional(v.array(formatValidator)),
    force: v.optional(v.boolean()),
    onlyMainContent: v.optional(v.boolean()),
    includeTags: v.optional(v.array(v.string())),
    excludeTags: v.optional(v.array(v.string())),
    waitFor: v.optional(v.number()),
    mobile: v.optional(v.boolean()),
    proxy: v.optional(v.union(v.literal('basic'), v.literal('stealth'), v.literal('auto'))),
    storeScreenshot: v.optional(v.boolean()),
    ttlMs: v.optional(v.number()),
  })
);

function getClient(requireKey: boolean): FirecrawlScrape {
  const key = process.env.FIRECRAWL_API_KEY;
  if (requireKey && !key) {
    throw new Error(
      'FIRECRAWL_API_KEY not configured. Add it to your Convex environment variables.'
    );
  }
  return new FirecrawlScrape(components.firecrawlScrape, {
    FIRECRAWL_API_KEY: key,
  });
}

// Start a scrape job (SyncBoard admin)
export const scrape = mutation({
  args: {
    sessionToken: v.string(),
    url: v.string(),
    options: scrapeOptionsValidator,
  },
  returns: v.object({ jobId: v.string() }),
  handler: async (ctx, args) => {
    const session = await requireSyncboardSession(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `firecrawl_${session._id}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    const client = getClient(true);
    return await client.scrape(
      ctx as unknown as GenericMutationCtx<GenericDataModel>,
      args.url,
      args.options
    );
  },
});

// Start a scrape job (internal, called by researchActions)
export const scrapeInternal = internalMutation({
  args: {
    url: v.string(),
    options: scrapeOptionsValidator,
  },
  returns: v.object({ jobId: v.string() }),
  handler: async (ctx, args) => {
    const client = getClient(true);
    return await client.scrape(
      ctx as unknown as GenericMutationCtx<GenericDataModel>,
      args.url,
      args.options
    );
  },
});

// Get cached scrape result (SyncBoard admin)
export const getCached = query({
  args: {
    sessionToken: v.string(),
    url: v.string(),
    formats: v.optional(v.array(formatValidator)),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const client = getClient(false);
    return await client.getCached(
      ctx as unknown as GenericQueryCtx<GenericDataModel>,
      args.url,
      args.formats as Array<ScrapeFormat> | undefined
    );
  },
});

// Get scrape job status (SyncBoard admin)
export const getStatus = query({
  args: {
    sessionToken: v.string(),
    id: v.string(),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const client = getClient(false);
    return await client.getStatus(
      ctx as unknown as GenericQueryCtx<GenericDataModel>,
      args.id
    );
  },
});

// Get full scrape content (SyncBoard admin)
export const getContent = query({
  args: {
    sessionToken: v.string(),
    id: v.string(),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const client = getClient(false);
    return await client.getContent(
      ctx as unknown as GenericQueryCtx<GenericDataModel>,
      args.id
    );
  },
});

// Get full scrape content (internal, called by researchActions)
export const getContentInternal = internalQuery({
  args: {
    id: v.string(),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const client = getClient(false);
    return await client.getContent(
      ctx as unknown as GenericQueryCtx<GenericDataModel>,
      args.id
    );
  },
});

// Invalidate cached scrape for a URL (SyncBoard admin)
export const invalidate = mutation({
  args: {
    sessionToken: v.string(),
    url: v.string(),
  },
  returns: v.object({
    success: v.boolean(),
    invalidatedCount: v.number(),
  }),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const client = getClient(false);
    return await client.invalidate(
      ctx as unknown as GenericMutationCtx<GenericDataModel>,
      args.url
    );
  },
});
