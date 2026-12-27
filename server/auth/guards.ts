import { verifySession, getSessionCookieName } from './session.js';

interface AuthenticatedSession {
  userId: number;
  user: { id: number; name: string; label: string | null; role: string; mustChangePin: boolean };
}

const PIN_CHANGE_ALLOWED_PATHS = new Set(['/api/me', '/api/auth/change-pin', '/api/auth/logout']);

function requestPath(request: any): string {
  return String(request.url ?? '').split('?')[0] ?? '';
}

function sendPinChangeRequired(reply: any): void {
  reply.status(403).send({
    error: { code: 'PIN_CHANGE_REQUIRED', message: 'Change your PIN first' },
  });
}

/**
 * Resolve the session cookie onto `request.user`. On failure it sends the
 * 401 envelope (and clears the cookie) and returns null.
 */
function authenticate(request: any, reply: any): AuthenticatedSession | null {
  const cookieName = getSessionCookieName();
  const token = request.cookies?.[cookieName];

  if (!token) {
    reply.status(401).send({ error: { code: 'UNAUTHORIZED', message: 'Not signed in' } });
    return null;
  }

  const session = verifySession(token);
  if (!session) {
    reply.clearCookie(cookieName, { path: '/' });
    reply.status(401).send({ error: { code: 'UNAUTHORIZED', message: 'Session expired' } });
    return null;
  }

  request.user = { userId: session.userId, user: session.user };
  return session;
}

// NOTE: Fastify hooks must either be `async` (return a promise) or call the
// `done` third argument. Keeping them async ensures the request continues
// after a successful check and never hangs.
export async function requireUser(request: any, reply: any): Promise<void> {
  const session = authenticate(request, reply);
  if (!session) return;
  if (session.user.mustChangePin && !PIN_CHANGE_ALLOWED_PATHS.has(requestPath(request))) {
    sendPinChangeRequired(reply);
  }
}

export async function requireAdmin(request: any, reply: any): Promise<void> {
  const session = authenticate(request, reply);
  if (!session) return;

  if (session.user.mustChangePin && !PIN_CHANGE_ALLOWED_PATHS.has(requestPath(request))) {
    sendPinChangeRequired(reply);
    return;
  }

  if (session.user.role !== 'admin') {
    reply.status(403).send({ error: { code: 'FORBIDDEN', message: 'Admin only' } });
  }
}
