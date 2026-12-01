import { ConvexError, v } from 'convex/values';
import {
  query,
  mutation,
  action,
  internalQuery,
  internalMutation,
} from './_generated/server';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { requireSyncboardSession } from './lib/syncboard';
import { requireSyncboardAction } from './lib/syncboardAction';
import { rateLimiter } from './rateLimits';

// AgentMail API base URL
const AGENTMAIL_API_URL = 'https://api.agentmail.to/v1';

const inboxValidator = v.object({
  _id: v.id('agentMailInboxes'),
  _creationTime: v.number(),
  inboxId: v.string(),
  email: v.string(),
  displayName: v.optional(v.string()),
  isDefault: v.boolean(),
  isActive: v.boolean(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

const messageValidator = v.object({
  _id: v.id('agentMailMessages'),
  _creationTime: v.number(),
  messageId: v.string(),
  inboxId: v.string(),
  direction: v.union(v.literal('inbound'), v.literal('outbound')),
  fromEmail: v.string(),
  toEmail: v.string(),
  subject: v.string(),
  bodyPreview: v.optional(v.string()),
  threadId: v.optional(v.string()),
  processedByAgent: v.boolean(),
  agentResponse: v.optional(v.string()),
  timestamp: v.number(),
});

const safeConfigValidator = v.object({
  _id: v.id('agentMailConfig'),
  _creationTime: v.number(),
  enabled: v.boolean(),
  defaultInboxId: v.optional(v.string()),
  autoReply: v.boolean(),
  forwardToAgent: v.boolean(),
  rateLimitPerHour: v.number(),
  updatedAt: v.number(),
});

// ============================================
// Internal Queries & Mutations (for actions)
// ============================================

export const getConfigInternal = internalQuery({
  args: {},
  returns: v.union(safeConfigValidator, v.null()),
  handler: async (ctx) => {
    const config = await ctx.db.query('agentMailConfig').first();
    if (!config) return null;
    return {
      _id: config._id,
      _creationTime: config._creationTime,
      enabled: config.enabled,
      defaultInboxId: config.defaultInboxId,
      autoReply: config.autoReply,
      forwardToAgent: config.forwardToAgent,
      rateLimitPerHour: config.rateLimitPerHour,
      updatedAt: config.updatedAt,
    };
  },
});

export const listInboxesInternal = internalQuery({
  args: {},
  returns: v.array(inboxValidator),
  handler: async (ctx) => {
    return await ctx.db.query('agentMailInboxes').take(100);
  },
});

export const addInboxInternal = internalMutation({
  args: {
    inboxId: v.string(),
    email: v.string(),
    displayName: v.optional(v.string()),
    isDefault: v.optional(v.boolean()),
  },
  returns: v.id('agentMailInboxes'),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('agentMailInboxes')
      .withIndex('by_inboxId', (q) => q.eq('inboxId', args.inboxId))
      .first();

    if (existing) {
      throw new Error('Inbox already exists');
    }

    const existingInboxes = await ctx.db.query('agentMailInboxes').take(1);
    const isDefault = args.isDefault ?? existingInboxes.length === 0;

    if (isDefault) {
      const currentDefault = await ctx.db
        .query('agentMailInboxes')
        .withIndex('by_default', (q) => q.eq('isDefault', true))
        .first();
      if (currentDefault) {
        await ctx.db.patch(currentDefault._id, { isDefault: false });
      }
    }

    return await ctx.db.insert('agentMailInboxes', {
      inboxId: args.inboxId,
      email: args.email,
      displayName: args.displayName,
      isDefault,
      isActive: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  },
});

export const removeInboxInternal = internalMutation({
  args: { id: v.id('agentMailInboxes') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.delete(args.id);
    return null;
  },
});

export const logMessageInternal = internalMutation({
  args: {
    messageId: v.string(),
    inboxId: v.string(),
    direction: v.union(v.literal('inbound'), v.literal('outbound')),
    fromEmail: v.string(),
    toEmail: v.string(),
    subject: v.string(),
    bodyPreview: v.optional(v.string()),
    threadId: v.optional(v.string()),
  },
  returns: v.id('agentMailMessages'),
  handler: async (ctx, args) => {
    return await ctx.db.insert('agentMailMessages', {
      messageId: args.messageId,
      inboxId: args.inboxId,
      direction: args.direction,
      fromEmail: args.fromEmail,
      toEmail: args.toEmail,
      subject: args.subject,
      bodyPreview: args.bodyPreview,
      threadId: args.threadId,
      processedByAgent: false,
      timestamp: Date.now(),
    });
  },
});

// ============================================
// Queries (SyncBoard Admin)
// ============================================

// Get AgentMail configuration (excludes webhookSecret)
export const getConfig = query({
  args: { sessionToken: v.string() },
  returns: v.union(safeConfigValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const config = await ctx.db.query('agentMailConfig').first();
    if (!config) return null;
    return {
      _id: config._id,
      _creationTime: config._creationTime,
      enabled: config.enabled,
      defaultInboxId: config.defaultInboxId,
      autoReply: config.autoReply,
      forwardToAgent: config.forwardToAgent,
      rateLimitPerHour: config.rateLimitPerHour,
      updatedAt: config.updatedAt,
    };
  },
});

// List all inboxes (capped at 100)
export const listInboxes = query({
  args: { sessionToken: v.string() },
  returns: v.array(inboxValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db.query('agentMailInboxes').take(100);
  },
});

// Get default inbox
export const getDefaultInbox = query({
  args: { sessionToken: v.string() },
  returns: v.union(inboxValidator, v.null()),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db
      .query('agentMailInboxes')
      .withIndex('by_default', (q) => q.eq('isDefault', true))
      .first();
  },
});

// List recent messages
export const listMessages = query({
  args: {
    sessionToken: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(messageValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const limit = Math.min(args.limit ?? 50, 100);
    return await ctx.db
      .query('agentMailMessages')
      .withIndex('by_timestamp')
      .order('desc')
      .take(limit);
  },
});

// Get messages by inbox
export const getMessagesByInbox = query({
  args: {
    sessionToken: v.string(),
    inboxId: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(messageValidator),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const limit = Math.min(args.limit ?? 50, 100);
    return await ctx.db
      .query('agentMailMessages')
      .withIndex('by_inboxId', (q) => q.eq('inboxId', args.inboxId))
      .order('desc')
      .take(limit);
  },
});

// ============================================
// Mutations (SyncBoard Admin)
// ============================================

// Initialize or update AgentMail config
export const updateConfig = mutation({
  args: {
    sessionToken: v.string(),
    enabled: v.boolean(),
    defaultInboxId: v.optional(v.string()),
    autoReply: v.boolean(),
    forwardToAgent: v.boolean(),
    rateLimitPerHour: v.number(),
  },
  returns: v.id('agentMailConfig'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const existing = await ctx.db.query('agentMailConfig').first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        enabled: args.enabled,
        defaultInboxId: args.defaultInboxId,
        autoReply: args.autoReply,
        forwardToAgent: args.forwardToAgent,
        rateLimitPerHour: args.rateLimitPerHour,
        updatedAt: Date.now(),
      });
      return existing._id;
    }

    return await ctx.db.insert('agentMailConfig', {
      enabled: args.enabled,
      defaultInboxId: args.defaultInboxId,
      autoReply: args.autoReply,
      forwardToAgent: args.forwardToAgent,
      rateLimitPerHour: args.rateLimitPerHour,
      updatedAt: Date.now(),
    });
  },
});

// Toggle AgentMail enabled state
export const toggleEnabled = mutation({
  args: { sessionToken: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    const config = await ctx.db.query('agentMailConfig').first();
    if (config) {
      await ctx.db.patch(config._id, {
        enabled: !config.enabled,
        updatedAt: Date.now(),
      });
      return !config.enabled;
    }
    await ctx.db.insert('agentMailConfig', {
      enabled: true,
      autoReply: false,
      forwardToAgent: true,
      rateLimitPerHour: 100,
      updatedAt: Date.now(),
    });
    return true;
  },
});

// Add inbox from AgentMail
export const addInbox = mutation({
  args: {
    sessionToken: v.string(),
    inboxId: v.string(),
    email: v.string(),
    displayName: v.optional(v.string()),
    isDefault: v.optional(v.boolean()),
  },
  returns: v.id('agentMailInboxes'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    const existing = await ctx.db
      .query('agentMailInboxes')
      .withIndex('by_inboxId', (q) => q.eq('inboxId', args.inboxId))
      .first();

    if (existing) {
      throw new Error('Inbox already exists');
    }

    const existingInboxes = await ctx.db.query('agentMailInboxes').take(1);
    const isDefault = args.isDefault ?? existingInboxes.length === 0;

    if (isDefault) {
      const currentDefault = await ctx.db
        .query('agentMailInboxes')
        .withIndex('by_default', (q) => q.eq('isDefault', true))
        .first();
      if (currentDefault) {
        await ctx.db.patch(currentDefault._id, { isDefault: false });
      }
    }

    return await ctx.db.insert('agentMailInboxes', {
      inboxId: args.inboxId,
      email: args.email,
      displayName: args.displayName,
      isDefault,
      isActive: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  },
});

// Remove inbox
export const removeInbox = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('agentMailInboxes'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.delete(args.id);
    return null;
  },
});

// Set default inbox
export const setDefaultInbox = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('agentMailInboxes'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);

    const currentDefault = await ctx.db
      .query('agentMailInboxes')
      .withIndex('by_default', (q) => q.eq('isDefault', true))
      .first();
    if (currentDefault) {
      await ctx.db.patch(currentDefault._id, { isDefault: false });
    }

    await ctx.db.patch(args.id, { isDefault: true, updatedAt: Date.now() });
    return null;
  },
});

// Log incoming message
export const logMessage = mutation({
  args: {
    sessionToken: v.string(),
    messageId: v.string(),
    inboxId: v.string(),
    direction: v.union(v.literal('inbound'), v.literal('outbound')),
    fromEmail: v.string(),
    toEmail: v.string(),
    subject: v.string(),
    bodyPreview: v.optional(v.string()),
    threadId: v.optional(v.string()),
  },
  returns: v.id('agentMailMessages'),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    return await ctx.db.insert('agentMailMessages', {
      messageId: args.messageId,
      inboxId: args.inboxId,
      direction: args.direction,
      fromEmail: args.fromEmail,
      toEmail: args.toEmail,
      subject: args.subject,
      bodyPreview: args.bodyPreview,
      threadId: args.threadId,
      processedByAgent: false,
      timestamp: Date.now(),
    });
  },
});

// Mark message as processed by agent
export const markProcessed = mutation({
  args: {
    sessionToken: v.string(),
    id: v.id('agentMailMessages'),
    agentResponse: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSyncboardSession(ctx, args.sessionToken);
    await ctx.db.patch(args.id, {
      processedByAgent: true,
      agentResponse: args.agentResponse,
    });
    return null;
  },
});

// ============================================
// Actions (API calls to AgentMail)
// ============================================

// Create a new inbox via AgentMail API
export const createInbox = action({
  args: {
    sessionToken: v.string(),
    username: v.optional(v.string()),
    displayName: v.optional(v.string()),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const session = await requireSyncboardAction(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `agentmail_${session.sessionId}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    const apiKey = process.env.AGENTMAIL_API_KEY;
    if (!apiKey) {
      throw new Error('AGENTMAIL_API_KEY environment variable not set');
    }

    const response = await fetch(`${AGENTMAIL_API_URL}/inboxes`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        username: args.username,
        display_name: args.displayName,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to create inbox: ${error}`);
    }

    const data = await response.json();

    await ctx.runMutation(internal.agentMail.addInboxInternal, {
      inboxId: data.id,
      email: data.email,
      displayName: args.displayName,
    });

    await ctx.runMutation(internal.activityLog.log, {
      actionType: 'agentmail_inbox_created',
      summary: `Created AgentMail inbox: ${data.email}`,
      visibility: 'private',
    });

    return data;
  },
});

// List inboxes from AgentMail API
export const fetchInboxes = action({
  args: { sessionToken: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const session = await requireSyncboardAction(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `agentmail_${session.sessionId}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    const apiKey = process.env.AGENTMAIL_API_KEY;
    if (!apiKey) {
      throw new Error('AGENTMAIL_API_KEY environment variable not set');
    }

    const response = await fetch(`${AGENTMAIL_API_URL}/inboxes`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to fetch inboxes: ${error}`);
    }

    return await response.json();
  },
});

// Send email via AgentMail API
export const sendEmail = action({
  args: {
    sessionToken: v.string(),
    inboxId: v.string(),
    to: v.string(),
    subject: v.string(),
    body: v.string(),
    replyToMessageId: v.optional(v.string()),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const session = await requireSyncboardAction(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `agentmail_${session.sessionId}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    const apiKey = process.env.AGENTMAIL_API_KEY;
    if (!apiKey) {
      throw new Error('AGENTMAIL_API_KEY environment variable not set');
    }

    const config: { enabled: boolean } | null = await ctx.runQuery(
      internal.agentMail.getConfigInternal
    );
    if (!config?.enabled) {
      throw new Error('AgentMail is not enabled');
    }

    const response = await fetch(`${AGENTMAIL_API_URL}/inboxes/${args.inboxId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: args.to,
        subject: args.subject,
        body: args.body,
        reply_to_message_id: args.replyToMessageId,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to send email: ${error}`);
    }

    const data = await response.json();

    await ctx.runMutation(internal.agentMail.logMessageInternal, {
      messageId: data.id,
      inboxId: args.inboxId,
      direction: 'outbound',
      fromEmail: data.from || 'agent',
      toEmail: args.to,
      subject: args.subject,
      bodyPreview: args.body.substring(0, 200),
    });

    await ctx.runMutation(internal.activityLog.log, {
      actionType: 'agentmail_sent',
      summary: `Sent email to ${args.to}: ${args.subject}`,
      visibility: 'private',
    });

    return data;
  },
});

// Fetch messages from AgentMail API
export const fetchMessages = action({
  args: {
    sessionToken: v.string(),
    inboxId: v.string(),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const session = await requireSyncboardAction(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `agentmail_${session.sessionId}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    const apiKey = process.env.AGENTMAIL_API_KEY;
    if (!apiKey) {
      throw new Error('AGENTMAIL_API_KEY environment variable not set');
    }

    const response = await fetch(`${AGENTMAIL_API_URL}/inboxes/${args.inboxId}/messages`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to fetch messages: ${error}`);
    }

    return await response.json();
  },
});

// Delete inbox via AgentMail API
export const deleteInbox = action({
  args: {
    sessionToken: v.string(),
    inboxId: v.string(),
  },
  returns: v.object({ success: v.boolean() }),
  handler: async (ctx, args) => {
    const session = await requireSyncboardAction(ctx, args.sessionToken);
    const { ok } = await rateLimiter.limit(ctx, 'adminPaidAction', {
      key: `agentmail_${session.sessionId}`,
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    const apiKey = process.env.AGENTMAIL_API_KEY;
    if (!apiKey) {
      throw new Error('AGENTMAIL_API_KEY environment variable not set');
    }

    const response = await fetch(`${AGENTMAIL_API_URL}/inboxes/${args.inboxId}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to delete inbox: ${error}`);
    }

    const inbox: Array<{ _id: Id<'agentMailInboxes'>; inboxId: string }> =
      await ctx.runQuery(internal.agentMail.listInboxesInternal);
    const found = inbox.find((i: { inboxId: string }) => i.inboxId === args.inboxId);
    if (found) {
      await ctx.runMutation(internal.agentMail.removeInboxInternal, { id: found._id });
    }

    await ctx.runMutation(internal.activityLog.log, {
      actionType: 'agentmail_inbox_deleted',
      summary: `Deleted AgentMail inbox: ${args.inboxId}`,
      visibility: 'private',
    });

    return { success: true };
  },
});
