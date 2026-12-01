import { query, mutation, internalMutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { requireSyncboardSession } from './lib/syncboard';

/**
 * X/Twitter Integration
 *
 * Manages X/Twitter configuration and cached tweets.
 * Public landing tweets are served via getLandingTweets only when showOnLanding is enabled.
 * All admin functions require a valid SyncBoard session.
 */

const xConfigValidator = v.object({
  _id: v.id('xConfig'),
  _creationTime: v.number(),
  enabled: v.boolean(),
  username: v.optional(v.string()),
  showOnLanding: v.boolean(),
  autoReply: v.boolean(),
  postFromAgent: v.boolean(),
  rateLimitPerHour: v.number(),
  lastMentionId: v.optional(v.string()),
  updatedAt: v.number(),
});

const xTweetValidator = v.object({
  _id: v.id('xTweets'),
  _creationTime: v.number(),
  tweetId: v.string(),
  text: v.string(),
  authorUsername: v.string(),
  authorDisplayName: v.optional(v.string()),
  authorProfileImageUrl: v.optional(v.string()),
  isAgentTweet: v.boolean(),
  isReply: v.boolean(),
  replyToTweetId: v.optional(v.string()),
  likeCount: v.optional(v.number()),
  retweetCount: v.optional(v.number()),
  replyCount: v.optional(v.number()),
  showOnLanding: v.boolean(),
  postedAt: v.number(),
  fetchedAt: v.number(),
});

const publicLandingTweetValidator = v.object({
  _id: v.id('xTweets'),
  tweetId: v.string(),
  text: v.string(),
  authorUsername: v.string(),
  authorDisplayName: v.optional(v.string()),
  authorProfileImageUrl: v.optional(v.string()),
  likeCount: v.optional(v.number()),
  retweetCount: v.optional(v.number()),
  replyCount: v.optional(v.number()),
  postedAt: v.number(),
});

// Get X configuration (SyncBoard admin only)
export const getConfig = query({
  args: { sessionToken: v.string() },
  returns: v.union(xConfigValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return (await ctx.db.query('xConfig').first()) ?? null;
  },
});

// Update X configuration (SyncBoard admin only)
export const updateConfig = mutation({
  args: {
    sessionToken: v.string(),
    enabled: v.boolean(),
    username: v.optional(v.string()),
    showOnLanding: v.boolean(),
    autoReply: v.boolean(),
    postFromAgent: v.boolean(),
    rateLimitPerHour: v.number(),
  },
  returns: v.id('xConfig'),
  handler: async (ctx, args) => {
    const { sessionToken, ...fields } = args;
    await requireSyncboardSession(ctx, sessionToken);
    const existing = await ctx.db.query('xConfig').first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...fields,
        updatedAt: Date.now(),
      });
      return existing._id;
    }

    return await ctx.db.insert('xConfig', {
      ...fields,
      updatedAt: Date.now(),
    });
  },
});

// sec-check: public — intentionally public landing-page tweets (only returned when config.showOnLanding is enabled)
export const getLandingTweets = query({
  args: {
    limit: v.optional(v.number()),
  },
  returns: v.array(publicLandingTweetValidator),
  handler: async (ctx, args) => {
    const config = await ctx.db.query('xConfig').first();
    if (!config?.showOnLanding) {
      return [];
    }

    const take = Math.min(Math.max(args.limit ?? 5, 1), 20);
    const tweets = await ctx.db
      .query('xTweets')
      .withIndex('by_showOnLanding', (q) => q.eq('showOnLanding', true))
      .order('desc')
      .take(take);

    return tweets.map((t) => ({
      _id: t._id,
      tweetId: t.tweetId,
      text: t.text,
      authorUsername: t.authorUsername,
      authorDisplayName: t.authorDisplayName,
      authorProfileImageUrl: t.authorProfileImageUrl,
      likeCount: t.likeCount,
      retweetCount: t.retweetCount,
      replyCount: t.replyCount,
      postedAt: t.postedAt,
    }));
  },
});

// Get all cached tweets (SyncBoard admin only)
export const listTweets = query({
  args: {
    sessionToken: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(xTweetValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const take = Math.min(Math.max(args.limit ?? 50, 1), 100);
    return await ctx.db
      .query('xTweets')
      .withIndex('by_postedAt')
      .order('desc')
      .take(take);
  },
});

// Toggle tweet visibility on landing page (SyncBoard admin only)
export const toggleTweetLandingVisibility = mutation({
  args: {
    sessionToken: v.string(),
    tweetId: v.string(),
    showOnLanding: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const tweet = await ctx.db
      .query('xTweets')
      .withIndex('by_tweetId', (q) => q.eq('tweetId', args.tweetId))
      .first();

    if (tweet) {
      await ctx.db.patch(tweet._id, { showOnLanding: args.showOnLanding });
    }
    return null;
  },
});

// Internal query for actions to read X config
export const getConfigInternal = internalQuery({
  args: {},
  returns: v.union(xConfigValidator, v.null()),
  handler: async (ctx) => {
    return (await ctx.db.query('xConfig').first()) ?? null;
  },
});

export const cacheTweet = internalMutation({
  args: {
    tweetId: v.string(),
    text: v.string(),
    authorUsername: v.string(),
    authorDisplayName: v.optional(v.string()),
    authorProfileImageUrl: v.optional(v.string()),
    isAgentTweet: v.boolean(),
    isReply: v.boolean(),
    replyToTweetId: v.optional(v.string()),
    likeCount: v.optional(v.number()),
    retweetCount: v.optional(v.number()),
    replyCount: v.optional(v.number()),
    showOnLanding: v.boolean(),
    postedAt: v.optional(v.number()),
  },
  returns: v.id('xTweets'),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('xTweets')
      .withIndex('by_tweetId', (q) => q.eq('tweetId', args.tweetId))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...args,
        fetchedAt: Date.now(),
      });
      return existing._id;
    }

    return await ctx.db.insert('xTweets', {
      ...args,
      postedAt: args.postedAt ?? Date.now(),
      fetchedAt: Date.now(),
    });
  },
});

export const logTweetActivity = internalMutation({
  args: {
    actionType: v.string(),
    summary: v.string(),
    visibility: v.union(v.literal('public'), v.literal('private')),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.insert('activityLog', {
      actionType: args.actionType,
      summary: args.summary,
      channel: 'x',
      visibility: args.visibility,
      timestamp: Date.now(),
    });
    return null;
  },
});
