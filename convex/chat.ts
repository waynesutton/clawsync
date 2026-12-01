'use node';

import { action, internalAction } from './_generated/server';
import { v } from 'convex/values';
import { internal } from './_generated/api';
import { clawsyncAgent, createDynamicAgent } from './agent/clawsync';
import { rateLimiter } from './rateLimits';
import { loadTools } from './agent/toolLoader';
import { requireSyncboardAction } from './lib/syncboardAction';

/**
 * Chat Functions
 *
 * Handles sending messages to the agent and receiving responses.
 * Public chat (`send`) is intentionally anonymous and rate limited per session
 * and globally. Admin thread history lookup (`getHistory`) requires a SyncBoard session.
 */

// sec-check: public — intentionally public agent chat, rate limited per session + global
export const send = action({
  args: {
    threadId: v.optional(v.string()),
    message: v.string(),
    sessionId: v.string(),
    agentId: v.optional(v.id('agents')),
  },
  returns: v.object({
    response: v.optional(v.string()),
    error: v.optional(v.string()),
    threadId: v.optional(v.string()),
    toolCalls: v.optional(
      v.array(v.object({ name: v.string(), args: v.string(), result: v.string() }))
    ),
  }),
  handler: async (
    ctx,
    args
  ): Promise<{
    response?: string;
    error?: string;
    threadId?: string;
    toolCalls?: Array<{ name: string; args: string; result: string }>;
  }> => {
    const trimmedMessage = args.message.trim();
    if (!trimmedMessage) {
      return {
        error: 'Message cannot be empty.',
        threadId: args.threadId,
      };
    }

    // Validate message length before consuming model quota
    const maxLength = 4000;
    if (trimmedMessage.length > maxLength) {
      return {
        error: `Message too long. Maximum ${maxLength} characters.`,
        threadId: args.threadId,
      };
    }

    // Per-session rate limit check (normalize key length to prevent key bloat)
    const sessionKey = args.sessionId.trim().slice(0, 128) || 'anonymous';
    const { ok } = await rateLimiter.limit(ctx, 'publicChat', {
      key: sessionKey,
    });

    if (!ok) {
      return {
        error: 'Rate limit exceeded. Please wait before sending another message.',
        threadId: args.threadId,
      };
    }

    // Global rate limit cap across all visitors
    const { ok: globalOk } = await rateLimiter.limit(ctx, 'globalMessages', {
      key: 'global',
    });

    if (!globalOk) {
      return {
        error: 'The agent is currently busy. Please try again in a moment.',
        threadId: args.threadId,
      };
    }

    try {
      // Check agent status/mode if agentId provided
      if (args.agentId) {
        const agentRecord: { name: string; status: string; mode: string } | null =
          await ctx.runQuery(internal.agents.getInternal, {
            agentId: args.agentId,
          });
        if (agentRecord) {
          if (agentRecord.status === 'paused' || agentRecord.mode === 'paused') {
            return {
              error: `Agent "${agentRecord.name}" is currently paused.`,
              threadId: args.threadId,
            };
          }
          if (agentRecord.status === 'error') {
            return {
              error: `Agent "${agentRecord.name}" is in an error state.`,
              threadId: args.threadId,
            };
          }
        }
      }

      const agent = await createDynamicAgent(ctx, args.agentId);

      let threadId = args.threadId;
      let thread;
      if (threadId) {
        ({ thread } = await agent.continueThread(ctx, { threadId }));
      } else {
        const created = await agent.createThread(ctx, {});
        threadId = created.threadId;
        thread = created.thread;
      }

      const config: {
        soulDocument?: string;
        systemPrompt?: string;
      } | null = await ctx.runQuery(internal.agentConfig.getConfig);

      let system: string | undefined = config
        ? `${config.soulDocument}\n\n${config.systemPrompt}`
        : undefined;

      try {
        const memoryContext: string = await ctx.runAction(
          internal.supermemoryActions.getMemoryContext,
          { query: trimmedMessage }
        );
        if (memoryContext) {
          system = system
            ? `${system}\n\n--- Memory Context ---\n${memoryContext}`
            : memoryContext;
        }
      } catch {
        // Supermemory not configured; continue without it
      }

      const tools = await loadTools(ctx);

      const hasTools = Object.keys(tools).length > 0;
      const result: { text: string; steps?: Array<unknown> } = await thread.generateText(
        {
          prompt: trimmedMessage,
          ...(system && { system }),
          ...(hasTools && { tools }),
          ...(hasTools && { maxSteps: 5 }),
        },
        {
          storageOptions: { saveMessages: 'all' },
        }
      );

      await ctx.runMutation(internal.activityLog.log, {
        actionType: 'chat_message',
        summary: `Responded to: "${trimmedMessage.slice(0, 50)}${trimmedMessage.length > 50 ? '...' : ''}"`,
        visibility: 'private',
        ...(args.agentId && { agentId: args.agentId }),
      });

      const toolCalls: Array<{ name: string; args: string; result: string }> = [];
      const steps = result.steps as
        | Array<{
            toolCalls?: Array<{
              toolCallId?: string;
              toolName?: string;
              name?: string;
              args?: unknown;
            }>;
            toolResults?: Array<{
              toolCallId?: string;
              result?: unknown;
            }>;
          }>
        | undefined;
      if (Array.isArray(steps)) {
        for (const step of steps) {
          if (Array.isArray(step.toolCalls)) {
            for (const tc of step.toolCalls) {
              const toolResult = step.toolResults?.find(
                (tr) => tr.toolCallId === tc.toolCallId
              )?.result;
              toolCalls.push({
                name: tc.toolName ?? tc.name ?? 'unknown',
                args: JSON.stringify(tc.args ?? {}, null, 2),
                result: toolResult
                  ? typeof toolResult === 'string'
                    ? toolResult.slice(0, 1000)
                    : JSON.stringify(toolResult, null, 2).slice(0, 1000)
                  : '',
              });
            }
          }
        }
      }

      try {
        await ctx.runAction(internal.supermemoryActions.storeConversation, {
          conversation: `User: ${trimmedMessage}\nAssistant: ${result.text}`,
        });
      } catch {
        // Supermemory not configured; skip
      }

      return {
        response: result.text,
        threadId,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      };
    } catch (error) {
      console.error('Chat error:', error);
      return {
        error: 'Failed to generate response. Please try again.',
        threadId: args.threadId,
      };
    }
  },
});

// Stream a response (internal)
export const stream = internalAction({
  args: {
    threadId: v.optional(v.string()),
    message: v.string(),
    sessionId: v.string(),
    agentId: v.optional(v.id('agents')),
  },
  returns: v.object({
    response: v.string(),
    threadId: v.string(),
  }),
  handler: async (ctx, args) => {
    const { ok } = await rateLimiter.limit(ctx, 'publicChat', {
      key: args.sessionId,
    });

    if (!ok) {
      throw new Error('Rate limit exceeded');
    }

    const agent = await createDynamicAgent(ctx, args.agentId);

    let threadId = args.threadId;
    let thread;
    if (threadId) {
      ({ thread } = await agent.continueThread(ctx, { threadId }));
    } else {
      const created = await agent.createThread(ctx, {});
      threadId = created.threadId;
      thread = created.thread;
    }

    const result = await thread.generateText({
      prompt: args.message,
    });

    return {
      response: result.text,
      threadId,
    };
  },
});

// Get thread history (SyncBoard admin only)
export const getHistory = action({
  args: {
    sessionToken: v.string(),
    threadId: v.string(),
  },
  returns: v.object({
    messages: v.any(),
  }),
  handler: async (ctx, args) => {
    await requireSyncboardAction(ctx, args.sessionToken);
    try {
      const result = await clawsyncAgent.listMessages(ctx, {
        threadId: args.threadId,
        paginationOpts: { numItems: 100, cursor: null },
      });

      return { messages: result.page };
    } catch {
      return { messages: [] };
    }
  },
});

// API Send - Internal action for HTTP API
export const apiSend = internalAction({
  args: {
    message: v.string(),
    threadId: v.optional(v.string()),
    sessionId: v.string(),
    apiKeyId: v.optional(v.id('apiKeys')),
    agentId: v.optional(v.id('agents')),
  },
  returns: v.object({
    response: v.optional(v.string()),
    error: v.optional(v.string()),
    threadId: v.optional(v.string()),
    tokensUsed: v.optional(v.number()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
  }),
  handler: async (ctx, args) => {
    const maxLength = 4000;
    if (args.message.length > maxLength) {
      return {
        error: `Message too long. Maximum ${maxLength} characters.`,
        threadId: args.threadId,
      };
    }

    try {
      const agent = await createDynamicAgent(ctx, args.agentId);

      let threadId = args.threadId;
      let thread;
      if (threadId) {
        ({ thread } = await agent.continueThread(ctx, { threadId }));
      } else {
        const created = await agent.createThread(ctx, {});
        threadId = created.threadId;
        thread = created.thread;
      }

      const result = await thread.generateText({
        prompt: args.message,
      });

      await ctx.runMutation(internal.activityLog.log, {
        actionType: 'api_chat',
        summary: `API: "${args.message.slice(0, 50)}${args.message.length > 50 ? '...' : ''}"`,
        visibility: 'private',
        channel: 'api',
        ...(args.agentId && { agentId: args.agentId }),
      });

      const usage = (result as unknown as Record<string, unknown>).usage as
        | { promptTokens?: number; completionTokens?: number }
        | undefined;

      return {
        response: result.text,
        threadId,
        tokensUsed: (usage?.promptTokens ?? 0) + (usage?.completionTokens ?? 0),
        inputTokens: usage?.promptTokens ?? 0,
        outputTokens: usage?.completionTokens ?? 0,
      };
    } catch (error) {
      console.error('API Chat error:', error);
      return {
        error: 'Failed to generate response. Please try again.',
        threadId: args.threadId,
      };
    }
  },
});
