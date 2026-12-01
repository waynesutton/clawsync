# Security

ClawSync is a single-owner personal AI agent platform. Every SyncBoard admin query, mutation, and action requires a verified server-side session token.

## Upgrading an existing deployment

If you deployed ClawSync before the SyncBoard server-side auth update:

1. Pull the latest code and redeploy your Convex backend (`npx convex deploy`).
2. Set `SYNCBOARD_PASSWORD_HASH` in Convex Dashboard > Settings > Environment Variables. Generate the SHA-256 hex digest of a strong password:

```bash
printf '%s' 'your-strong-password' | shasum -a 256 | awk '{print $1}'
```

3. Rotate every third-party credential previously stored in your deployment (Anthropic, OpenAI, xAI, OpenRouter, X/Twitter, AgentMail, Firecrawl, Browserbase, Supermemory, R2, and any ClawSync API keys or channel secrets).

## SyncBoard authentication model

- **Fail closed by default**: If `SYNCBOARD_PASSWORD_HASH` is unset or empty, SyncBoard login rejects every request and `requireSyncboardSession` / `requireSyncboardAction` throw `ConvexError("UNAUTHORIZED")`. The legacy `no-auth-required` fallback token is permanently rejected on both server and client.
- **Server-side session lookup**: Login verifies the submitted password hash with constant-time comparison (`constantTimeEqual`), rate-limits attempts (`syncboardLogin`), and creates a `syncSessions` row with a 24-hour `expiresAt` timestamp.
- **No public session minting**: All functions in `convex/syncSessions.ts` are `internalQuery` or `internalMutation`. No public endpoint returns a session token except authenticated `syncboardAuth:login`.
- **Single-owner admin scope**: ClawSync has one owner per deployment. Once `requireSyncboardSession` verifies the owner's `syncSessions` row, admin mutations can update records belonging to that deployment.
- **Client storage**: The React SyncBoard UI stores the active session token in `sessionStorage` (cleared when the browser tab closes) and removes any legacy token from `localStorage`. On `UNAUTHORIZED`, the client clears the token and redirects to `/syncboard/login`.
- **Seed and migration functions**: All database seeders and one-time migrations (`seed:all`, `agentConfig:seed`, `channelConfig:seed`, `modelProviders:seed`, `voiceProviders:seed`, `rateLimits:seed`, `skillTemplates:seed`, `setup:needsMigration`, `setup:migrateToMultiAgent`) are internal functions invoked via `npx convex run` or server-side internals only.

## Intentionally public surfaces

Every public Convex function without a SyncBoard session check is listed below and marked with `// sec-check: public` in source:

| Function | Purpose | Guardrails |
|---|---|---|
| `agentConfig:getPublicConfig` | Landing page and chat branding (`name`, `bio`, `avatarUrl`, `isPublic`, `uiConfig`) | Projected response only; omits `soulDocument`, `systemPrompt`, and `domainAllowlist` |
| `agents:listPublic` | Public chat agent selector | Active agents only; projected response omits `soulDocument`, `systemPrompt`, `soulId`, and fallback config |
| `activityLog:listPublic` | Landing page live activity feed | Filtered to `isPublic === true`, capped at 100 rows, trimmed projection |
| `xTwitter:getLandingTweets` | Landing page pinned tweets | Filtered to `showOnLanding === true`, capped at 20 rows, trimmed projection |
| `setup:isRequired` | First-run banner check | Returns a single boolean |
| `syncboardAuth:isEnabled` | Login page config check | Returns a single boolean |
| `syncboardAuth:login` | Authenticate SyncBoard owner | Rate-limited (`syncboardLogin`), constant-time hash comparison, fails closed when hash unset |
| `syncboardAuth:verifySession` | Check whether a stored token is still valid | Requires matching non-expired `syncSessions` row and configured hash |
| `syncboardAuth:logout` | Revoke an active SyncBoard session | Deletes matching session row |
| `syncboardAuth:setInitialPassword` | Generate SHA-256 hash instructions | Rate-limited (`syncboardSetup`), refuses once `SYNCBOARD_PASSWORD_HASH` is configured, never stores plaintext |
| `chat:send` | Public web chat endpoint | Rejects empty or oversized messages, checks `isPublic`, rate-limited (`chatMessages`, `agentCalls`, `chatGlobal`) |
| `messages:list` | Stream messages for a known public chat thread | Scoped to caller-supplied `threadId` |
| `staticHosting:getCurrentDeployment` | Self-hosted static bundle pointer | Read-only public deployment metadata |

## HTTP endpoints and webhook stubs

- `/api/v1/*`: Authenticated by `Authorization: Bearer <apiKey>` verified via SHA-256 hash lookup in `apiKeys` with per-key rate limiting and scope checks.
- `/api/webhook/telegram`, `/api/webhook/whatsapp`, `/api/webhook/slack`, `/api/webhook/discord`, `/api/webhook/email`: Currently no-op stubs that return `{ ok: true }` without invoking the agent or writing to the database. Before wiring any webhook handler to agent actions or database writes, add provider signature verification (Telegram `X-Telegram-Bot-Api-Secret-Token`, Slack HMAC-SHA256 `X-Slack-Signature`, Discord Ed25519 signature, Twilio/Meta HMAC for WhatsApp, or Svix/provider signature for email).

## Rate limits and upload controls

- **Login and setup**: `syncboardLogin` (5/min) and `syncboardSetup` (3/10min).
- **Public chat**: `chatMessages`, `agentCalls`, and `chatGlobal` buckets in `convex/rateLimits.ts`. Per-IP rate limiting in `chat:send` requires upgrading `convex` past `1.31.7` to access `ctx.meta.getRequestMetadata()`.
- **Paid external actions**: `adminPaidAction` bucket caps X/Twitter, AgentMail, Stagehand, Research, Analytics Report, Supermemory, and Skills Marketplace sync calls.
- **File uploads**: `media:generateUploadUrl`, `media:saveFile`, `r2Storage:generateUploadUrl`, and `r2Storage:syncMetadata` require SyncBoard auth, rate-limit via `uploads`, enforce a 10 MB maximum file size, and restrict content types to an explicit allowlist (blocking SVG/HTML/JS script uploads).
- **Skills Marketplace SSRF guard**: `skillsMarketplaceActions:syncSource` validates GitHub `owner/repo` format and rejects non-HTTPS URLs, localhost, and private IP ranges.

## Reporting a vulnerability

Open a private security advisory on GitHub at [waynesutton/clawsync/security/advisories](https://github.com/waynesutton/clawsync/security/advisories) or contact the maintainer directly rather than filing a public issue with exploit details.
