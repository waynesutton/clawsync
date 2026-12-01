import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  requireSyncboardSession,
  constantTimeEqual,
  NO_AUTH_TOKEN,
  SYNCBOARD_SESSION_TTL_MS,
} from '../convex/lib/syncboard';
import type { QueryCtx } from '../convex/_generated/server';
import type { Doc } from '../convex/_generated/dataModel';

type MockSession = Partial<Doc<'syncSessions'>> | null;

function createMockCtx(session: MockSession): QueryCtx {
  return {
    db: {
      query: () => ({
        withIndex: () => ({
          first: async () => session,
        }),
      }),
    },
  } as unknown as QueryCtx;
}

describe('constantTimeEqual', () => {
  it('returns true for identical hex digests', () => {
    const hash = 'a'.repeat(64);
    expect(constantTimeEqual(hash, hash)).toBe(true);
  });

  it('returns false when lengths differ', () => {
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);
  });

  it('returns false when a single character differs', () => {
    expect(constantTimeEqual('a'.repeat(64), `${'a'.repeat(63)}b`)).toBe(false);
  });
});

describe('requireSyncboardSession', () => {
  const originalHash = process.env.SYNCBOARD_PASSWORD_HASH;

  beforeEach(() => {
    process.env.SYNCBOARD_PASSWORD_HASH = 'f'.repeat(64);
  });

  afterEach(() => {
    if (originalHash === undefined) {
      delete process.env.SYNCBOARD_PASSWORD_HASH;
    } else {
      process.env.SYNCBOARD_PASSWORD_HASH = originalHash;
    }
  });

  it('fails closed when SYNCBOARD_PASSWORD_HASH is unset', async () => {
    delete process.env.SYNCBOARD_PASSWORD_HASH;
    const ctx = createMockCtx({
      sessionToken: 'valid-token',
      expiresAt: Date.now() + SYNCBOARD_SESSION_TTL_MS,
    });
    await expect(requireSyncboardSession(ctx, 'valid-token')).rejects.toThrow('UNAUTHORIZED');
  });

  it('rejects empty token', async () => {
    const ctx = createMockCtx({
      sessionToken: '',
      expiresAt: Date.now() + SYNCBOARD_SESSION_TTL_MS,
    });
    await expect(requireSyncboardSession(ctx, '')).rejects.toThrow('UNAUTHORIZED');
  });

  it('rejects legacy no-auth-required token even if present in db', async () => {
    const ctx = createMockCtx({
      sessionToken: NO_AUTH_TOKEN,
      expiresAt: Date.now() + SYNCBOARD_SESSION_TTL_MS,
    });
    await expect(requireSyncboardSession(ctx, NO_AUTH_TOKEN)).rejects.toThrow('UNAUTHORIZED');
  });

  it('rejects unknown token', async () => {
    const ctx = createMockCtx(null);
    await expect(requireSyncboardSession(ctx, 'unknown-token')).rejects.toThrow('UNAUTHORIZED');
  });

  it('rejects legacy session missing expiresAt', async () => {
    const ctx = createMockCtx({
      sessionToken: 'legacy-token',
      createdAt: Date.now(),
    });
    await expect(requireSyncboardSession(ctx, 'legacy-token')).rejects.toThrow('UNAUTHORIZED');
  });

  it('rejects expired session', async () => {
    const ctx = createMockCtx({
      sessionToken: 'expired-token',
      expiresAt: Date.now() - 1000,
    });
    await expect(requireSyncboardSession(ctx, 'expired-token')).rejects.toThrow('UNAUTHORIZED');
  });

  it('accepts valid unexpired session when password hash is configured', async () => {
    const validSession = {
      sessionToken: 'valid-token',
      createdAt: Date.now(),
      expiresAt: Date.now() + SYNCBOARD_SESSION_TTL_MS,
    };
    const ctx = createMockCtx(validSession);
    const result = await requireSyncboardSession(ctx, 'valid-token');
    expect(result).toEqual(validSession);
  });
});

describe('Convex public function auth invariant', () => {
  const INTENTIONALLY_PUBLIC = new Set([
    'activityLog.ts:listPublic',
    'agentConfig.ts:getPublicConfig',
    'agents.ts:listPublic',
    'chat.ts:send',
    'messages.ts:list',
    'setup.ts:isRequired',
    'syncboardAuth.ts:isEnabled',
    'syncboardAuth.ts:login',
    'syncboardAuth.ts:verifySession',
    'syncboardAuth.ts:logout',
    'syncboardAuth.ts:setInitialPassword',
    'xTwitter.ts:getLandingTweets',
  ]);

  it('every exported public query, mutation, or action enforces SyncBoard auth or is allowlisted', () => {
    const convexDir = join(process.cwd(), 'convex');
    const files = readdirSync(convexDir).filter(
      (f) => f.endsWith('.ts') && !f.endsWith('.d.ts') && f !== 'schema.ts' && f !== 'http.ts' && f !== 'crons.ts'
    );

    const violations: Array<string> = [];
    const fnRegex = /export const (\w+)\s*=\s*(query|mutation|action)\(\{([\s\S]*?)\n\}\);/g;

    for (const file of files) {
      const content = readFileSync(join(convexDir, file), 'utf8');
      let match: RegExpExecArray | null;
      while ((match = fnRegex.exec(content)) !== null) {
        const [, name, , body] = match;
        const key = `${file}:${name}`;
        if (INTENTIONALLY_PUBLIC.has(key)) continue;
        const hasAuth =
          body.includes('requireSyncboardSession(') || body.includes('requireSyncboardAction(');
        if (!hasAuth) {
          violations.push(key);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('syncSessions.ts exports no public queries or mutations', () => {
    const content = readFileSync(join(process.cwd(), 'convex/syncSessions.ts'), 'utf8');
    expect(content).not.toMatch(/export const \w+\s*=\s*(query|mutation|action)\(/);
  });

  it('syncboardAuth.ts never returns no-auth-required', () => {
    const content = readFileSync(join(process.cwd(), 'convex/syncboardAuth.ts'), 'utf8');
    expect(content).not.toContain('token: NO_AUTH_TOKEN');
    expect(content).not.toContain("'no-auth-required'");
  });
});
