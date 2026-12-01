import { internalQuery, mutation, query } from './_generated/server';
import { ConvexError, v } from 'convex/values';
import { rateLimiter } from './rateLimits';
import {
  constantTimeEqual,
  NO_AUTH_TOKEN,
  requireSyncboardSession,
  SYNCBOARD_SESSION_TTL_MS,
} from './lib/syncboard';

/**
 * SyncBoard Authentication
 *
 * Server-enforced password authentication for the SyncBoard admin dashboard.
 * Password hash is stored in the SYNCBOARD_PASSWORD_HASH environment variable.
 * Fails closed whenever SYNCBOARD_PASSWORD_HASH is unset.
 *
 * To generate a password hash, use:
 *   node -e "console.log(require('crypto').createHash('sha256').update('your-password').digest('hex'))"
 *
 * Then set SYNCBOARD_PASSWORD_HASH in your Convex environment variables.
 */

// Hash a password using SHA-256
async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Generate a random session token
function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Internal query used by actions via requireSyncboardAction
export const requireSessionInternal = internalQuery({
  args: {
    sessionToken: v.string(),
  },
  returns: v.object({
    sessionId: v.id('syncSessions'),
    expiresAt: v.number(),
  }),
  handler: async (ctx, args) => {
    const session = await requireSyncboardSession(ctx, args.sessionToken);
    return {
      sessionId: session._id,
      expiresAt: session.expiresAt!,
    };
  },
});

// Check if SyncBoard auth is configured (SYNCBOARD_PASSWORD_HASH is set)
// sec-check: public
export const isEnabled = query({
  args: {},
  returns: v.boolean(),
  handler: async () => {
    const passwordHash = process.env.SYNCBOARD_PASSWORD_HASH;
    return !!passwordHash && passwordHash.length > 0;
  },
});

// Verify password and create session (fails closed if SYNCBOARD_PASSWORD_HASH is unset)
// sec-check: public
export const login = mutation({
  args: {
    password: v.string(),
  },
  returns: v.object({
    success: v.boolean(),
    token: v.optional(v.string()),
    reason: v.optional(v.literal('SETUP_REQUIRED')),
    error: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
  }),
  handler: async (ctx, args) => {
    const { ok } = await rateLimiter.limit(ctx, 'syncboardLogin', {
      key: 'syncboard-login',
    });
    if (!ok) {
      return {
        success: false,
        error: 'Too many login attempts. Please wait a few minutes and try again.',
      };
    }

    const storedHash = process.env.SYNCBOARD_PASSWORD_HASH;

    // Fail closed: never grant access or issue a no-auth token when unset
    if (!storedHash || storedHash.length === 0) {
      return {
        success: false,
        reason: 'SETUP_REQUIRED' as const,
        error:
          'SYNCBOARD_PASSWORD_HASH is not configured. Set it in your Convex environment variables before signing in.',
      };
    }

    // Hash the provided password and compare in constant time
    const providedHash = await hashPassword(args.password);

    if (!constantTimeEqual(providedHash, storedHash.toLowerCase())) {
      await ctx.db.insert('activityLog', {
        actionType: 'syncboard_login_failed',
        summary: 'Failed SyncBoard login attempt',
        visibility: 'private',
        timestamp: Date.now(),
      });

      return { success: false, error: 'Invalid password' };
    }

    const now = Date.now();
    const token = generateSessionToken();
    const expiresAt = now + SYNCBOARD_SESSION_TTL_MS;

    await ctx.db.insert('syncSessions', {
      sessionToken: token,
      threadId: 'syncboard-auth',
      expiresAt,
      lastActiveAt: now,
      createdAt: now,
    });

    await ctx.db.insert('activityLog', {
      actionType: 'syncboard_login',
      summary: 'Successful SyncBoard login',
      visibility: 'private',
      timestamp: now,
    });

    return { success: true, token, expiresAt };
  },
});

// Verify a session token (rejects no-auth-required and missing expiresAt)
// sec-check: public
export const verifySession = query({
  args: {
    token: v.string(),
  },
  returns: v.object({
    valid: v.boolean(),
    expired: v.optional(v.boolean()),
    setupRequired: v.optional(v.boolean()),
  }),
  handler: async (ctx, args) => {
    const storedHash = process.env.SYNCBOARD_PASSWORD_HASH;
    if (!storedHash || storedHash.length === 0) {
      return { valid: false, setupRequired: true };
    }

    if (!args.token || args.token === NO_AUTH_TOKEN) {
      return { valid: false };
    }

    const session = await ctx.db
      .query('syncSessions')
      .withIndex('by_token', (q) => q.eq('sessionToken', args.token))
      .first();

    if (!session) {
      return { valid: false };
    }

    if (typeof session.expiresAt !== 'number' || Date.now() > session.expiresAt) {
      return { valid: false, expired: true };
    }

    return { valid: true };
  },
});

// Logout - invalidate the provided session token
// sec-check: public
export const logout = mutation({
  args: {
    token: v.string(),
  },
  returns: v.object({ success: v.boolean() }),
  handler: async (ctx, args) => {
    if (!args.token || args.token === NO_AUTH_TOKEN) {
      return { success: true };
    }

    const session = await ctx.db
      .query('syncSessions')
      .withIndex('by_token', (q) => q.eq('sessionToken', args.token))
      .first();

    if (session) {
      await ctx.db.delete(session._id);
    }

    return { success: true };
  },
});

// Set initial password helper (one-time setup guard + rate limit; only works while unset)
// sec-check: public
export const setInitialPassword = mutation({
  args: {
    password: v.string(),
  },
  returns: v.object({
    success: v.boolean(),
    hash: v.string(),
    instructions: v.string(),
  }),
  handler: async (ctx, args) => {
    const { ok } = await rateLimiter.limit(ctx, 'syncboardSetup', {
      key: 'syncboard-setup',
    });
    if (!ok) {
      throw new ConvexError('RATE_LIMITED');
    }

    const storedHash = process.env.SYNCBOARD_PASSWORD_HASH;

    // One-time setup guard: refuse if a password hash is already configured
    if (storedHash && storedHash.length > 0) {
      throw new ConvexError(
        'Password already set. Change it in Convex environment variables.'
      );
    }

    if (args.password.length < 8) {
      throw new ConvexError('Password must be at least 8 characters');
    }

    const hash = await hashPassword(args.password);

    await ctx.db.insert('activityLog', {
      actionType: 'syncboard_password_generated',
      summary: 'SyncBoard password hash generated - set SYNCBOARD_PASSWORD_HASH in Convex',
      visibility: 'private',
      timestamp: Date.now(),
    });

    return {
      success: true,
      hash,
      instructions: `Set this in Convex Dashboard > Settings > Environment Variables:\n\nSYNCBOARD_PASSWORD_HASH=${hash}`,
    };
  },
});
