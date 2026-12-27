import { apiClient, isApiError } from './api.ts';
import type { MeResponse, OpenEntry } from './api.ts';

let statusTimer: ReturnType<typeof setInterval> | null = null;

function stopStatusTicker(): void {
  if (statusTimer !== null) {
    clearInterval(statusTimer);
    statusTimer = null;
  }
}

function redirectToLogin(): void {
  if (window.location.pathname !== '/login') {
    window.location.assign('/login');
  }
}

async function load(): Promise<MeResponse | null> {
  try {
    return await apiClient.me();
  } catch (error) {
    if (isApiError(error) && error.status === 401) return null;
    throw error;
  }
}

async function logout(): Promise<void> {
  stopStatusTicker();
  try {
    await apiClient.logout();
  } catch {
    // A failed server call must not trap the user on a 401 loop; sign out locally.
  }
  redirectToLogin();
}

function startStatusTicker(onTick: (openEntry: OpenEntry | null) => void): () => void {
  stopStatusTicker();
  let inFlight = false;

  statusTimer = setInterval(async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const me = await apiClient.me();
      onTick(me.openEntry);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        stopStatusTicker();
        redirectToLogin();
      }
      // Network blips are ignored: the next tick retries.
    } finally {
      inFlight = false;
    }
  }, 30_000);

  return stopStatusTicker;
}

const session = { load, logout, startStatusTicker };

/** Stable API surface — identities never change between renders. */
export function useSession() {
  return session;
}
