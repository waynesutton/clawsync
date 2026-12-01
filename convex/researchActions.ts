'use node';

import { action } from './_generated/server';
import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import { requireSyncboardAction } from './lib/syncboardAction';
import { rateLimiter } from './rateLimits';

/**
 * Research Execution Actions (Node.js runtime)
 *
 * Orchestrates Stagehand, Firecrawl, X API, and external APIs
 * to gather and synthesize research findings.
 * All public actions require a valid SyncBoard session.
 */

// Run competitive research
export const runCompetitiveResearch = action({
  args: {
    sessionToken: v.string(),
    projectId: v.id('researchProjects'),
    targets: v.array(v.string()), // URLs or company names
  },
  returns: v.object({
    findingsCount: v.number(),
    error: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    const session = await requireSyncboardAction(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `research_${session.sessionId}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    await ctx.runMutation(internal.research.setProjectStatus, {
      id: args.projectId,
      status: 'running',
    });

    let findingsCount = 0;

    try {
      for (const target of args.targets.slice(0, 20)) {
        try {
          const { jobId }: { jobId: string } = await ctx.runMutation(
            internal.firecrawl.scrapeInternal,
            { url: target, options: { formats: ['markdown', 'links'] } }
          );

          await new Promise((resolve) => setTimeout(resolve, 5000));

          const content: {
            markdown?: string;
            metadata?: { title?: string };
          } | null = await ctx.runQuery(internal.firecrawl.getContentInternal, {
            id: jobId,
          });

          if (content?.markdown) {
            await ctx.runMutation(internal.research.addFinding, {
              projectId: args.projectId,
              source: target,
              sourceType: 'scrape',
              title: content.metadata?.title ?? target,
              content: content.markdown.slice(0, 10000),
              metadata: JSON.stringify(content.metadata ?? {}),
            });
            findingsCount++;
          }
        } catch (err) {
          console.warn(`Failed to scrape ${target}:`, err);
        }
      }

      await ctx.runMutation(internal.research.setProjectStatus, {
        id: args.projectId,
        status: 'completed',
      });
    } catch (error) {
      await ctx.runMutation(internal.research.setProjectStatus, {
        id: args.projectId,
        status: 'failed',
      });
      return {
        findingsCount,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }

    return { findingsCount };
  },
});

// Run topic research (web scraping + AI)
export const runTopicResearch = action({
  args: {
    sessionToken: v.string(),
    projectId: v.id('researchProjects'),
    keywords: v.array(v.string()),
    urls: v.optional(v.array(v.string())),
  },
  returns: v.object({
    findingsCount: v.number(),
    error: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    const session = await requireSyncboardAction(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `research_${session.sessionId}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    await ctx.runMutation(internal.research.setProjectStatus, {
      id: args.projectId,
      status: 'running',
    });

    let findingsCount = 0;

    try {
      const urls = (args.urls ?? []).slice(0, 20);

      for (const url of urls) {
        try {
          const { jobId }: { jobId: string } = await ctx.runMutation(
            internal.firecrawl.scrapeInternal,
            { url, options: { formats: ['markdown'] } }
          );

          await new Promise((resolve) => setTimeout(resolve, 5000));

          const content: {
            markdown?: string;
            metadata?: { title?: string };
          } | null = await ctx.runQuery(internal.firecrawl.getContentInternal, {
            id: jobId,
          });

          if (content?.markdown) {
            await ctx.runMutation(internal.research.addFinding, {
              projectId: args.projectId,
              source: url,
              sourceType: 'web',
              title: content.metadata?.title ?? url,
              content: content.markdown.slice(0, 10000),
            });
            findingsCount++;
          }
        } catch (err) {
          console.warn(`Failed to scrape ${url}:`, err);
        }
      }

      await ctx.runMutation(internal.research.setProjectStatus, {
        id: args.projectId,
        status: 'completed',
      });
    } catch (error) {
      await ctx.runMutation(internal.research.setProjectStatus, {
        id: args.projectId,
        status: 'failed',
      });
      return {
        findingsCount,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }

    return { findingsCount };
  },
});

// Run real-time research from X/Twitter
export const runRealtimeResearch = action({
  args: {
    sessionToken: v.string(),
    projectId: v.id('researchProjects'),
    query: v.string(),
    maxResults: v.optional(v.number()),
  },
  returns: v.object({
    findingsCount: v.number(),
    error: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    const session = await requireSyncboardAction(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `research_${session.sessionId}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    await ctx.runMutation(internal.research.setProjectStatus, {
      id: args.projectId,
      status: 'running',
    });

    let findingsCount = 0;

    try {
      const searchResult: {
        data?: Array<{
          id: string;
          text: string;
          author_id?: string;
          public_metrics?: unknown;
        }>;
      } = await ctx.runAction(internal.xTwitterActions.searchRecentTweetsInternal, {
        query: args.query,
        maxResults: args.maxResults ?? 20,
      });

      if (searchResult?.data) {
        for (const tweet of searchResult.data) {
          await ctx.runMutation(internal.research.addFinding, {
            projectId: args.projectId,
            source: `https://x.com/i/status/${tweet.id}`,
            sourceType: 'twitter',
            content: tweet.text,
            metadata: JSON.stringify({
              tweetId: tweet.id,
              authorId: tweet.author_id,
              metrics: tweet.public_metrics,
            }),
          });
          findingsCount++;
        }
      }

      await ctx.runMutation(internal.research.setProjectStatus, {
        id: args.projectId,
        status: 'completed',
      });
    } catch (error) {
      await ctx.runMutation(internal.research.setProjectStatus, {
        id: args.projectId,
        status: 'failed',
      });
      return {
        findingsCount,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }

    return { findingsCount };
  },
});

// Run API-based research from external sources
export const runApiResearch = action({
  args: {
    sessionToken: v.string(),
    projectId: v.id('researchProjects'),
    sourceConfigs: v.array(
      v.object({
        name: v.string(),
        url: v.string(),
        headers: v.optional(v.string()), // JSON headers
      })
    ),
  },
  returns: v.object({
    findingsCount: v.number(),
    error: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    const session = await requireSyncboardAction(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `research_${session.sessionId}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    await ctx.runMutation(internal.research.setProjectStatus, {
      id: args.projectId,
      status: 'running',
    });

    let findingsCount = 0;

    try {
      for (const source of args.sourceConfigs.slice(0, 20)) {
        try {
          const headers: Record<string, string> = source.headers
            ? JSON.parse(source.headers)
            : {};

          const response = await fetch(source.url, { headers });
          if (!response.ok) continue;

          const data = await response.text();
          await ctx.runMutation(internal.research.addFinding, {
            projectId: args.projectId,
            source: source.name,
            sourceType: 'api',
            title: `API: ${source.name}`,
            content: data.slice(0, 20000),
            metadata: JSON.stringify({ url: source.url }),
          });
          findingsCount++;
        } catch (err) {
          console.warn(`Failed to fetch from ${source.name}:`, err);
        }
      }

      await ctx.runMutation(internal.research.setProjectStatus, {
        id: args.projectId,
        status: 'completed',
      });
    } catch (error) {
      await ctx.runMutation(internal.research.setProjectStatus, {
        id: args.projectId,
        status: 'failed',
      });
      return {
        findingsCount,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }

    return { findingsCount };
  },
});
