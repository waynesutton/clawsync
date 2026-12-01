import { useCallback, useEffect, useState } from 'react';
import { ConvexError } from 'convex/values';

const TOKEN_KEY = 'syncboard_token';
const EXPIRES_KEY = 'syncboard_token_expires';
const TOKEN_EVENT = 'syncboard:token-changed';
const NO_AUTH_TOKEN = 'no-auth-required';

function readStoredToken(): string | null {
  if (typeof window === 'undefined') return null;

  // Clean up any legacy localStorage tokens from older versions
  try {
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(EXPIRES_KEY);
  } catch {
    // Ignore storage access errors
  }

  const token = window.sessionStorage.getItem(TOKEN_KEY);
  const expiresRaw = window.sessionStorage.getItem(EXPIRES_KEY);

  if (!token || token === NO_AUTH_TOKEN) {
    window.sessionStorage.removeItem(TOKEN_KEY);
    window.sessionStorage.removeItem(EXPIRES_KEY);
    return null;
  }

  if (expiresRaw) {
    const expiresAt = Number.parseInt(expiresRaw, 10);
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
      window.sessionStorage.removeItem(TOKEN_KEY);
      window.sessionStorage.removeItem(EXPIRES_KEY);
      return null;
    }
  }

  return token;
}

export function setSyncboardToken(token: string, expiresAt?: number): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(TOKEN_KEY, token);
  if (typeof expiresAt === 'number') {
    window.sessionStorage.setItem(EXPIRES_KEY, String(expiresAt));
  } else {
    window.sessionStorage.removeItem(EXPIRES_KEY);
  }
  window.dispatchEvent(new Event(TOKEN_EVENT));
}

export function clearSyncboardToken(): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(TOKEN_KEY);
  window.sessionStorage.removeItem(EXPIRES_KEY);
  try {
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(EXPIRES_KEY);
  } catch {
    // Ignore storage access errors
  }
  window.dispatchEvent(new Event(TOKEN_EVENT));
}

export function isUnauthorizedError(error: unknown): boolean {
  if (error instanceof ConvexError) {
    return error.data === 'UNAUTHORIZED';
  }
  if (error instanceof Error) {
    return error.message.includes('UNAUTHORIZED');
  }
  return false;
}

/**
 * React hook for accessing and managing the SyncBoard session token.
 * Stores the token in sessionStorage and clears it (triggering login)
 * whenever the backend returns UNAUTHORIZED.
 */
export function useSyncboardToken() {
  const [token, setTokenState] = useState<string | null>(() => readStoredToken());

  useEffect(() => {
    const sync = () => setTokenState(readStoredToken());
    window.addEventListener(TOKEN_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(TOKEN_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const saveToken = useCallback((newToken: string, expiresAt?: number) => {
    setSyncboardToken(newToken, expiresAt);
    setTokenState(newToken);
  }, []);

  const clearToken = useCallback(() => {
    clearSyncboardToken();
    setTokenState(null);
  }, []);

  const handleAuthError = useCallback(
    (error: unknown): boolean => {
      if (isUnauthorizedError(error)) {
        clearToken();
        return true;
      }
      return false;
    },
    [clearToken]
  );

  return {
    token: token ?? '',
    hasToken: Boolean(token),
    saveToken,
    clearToken,
    handleAuthError,
  };
}
