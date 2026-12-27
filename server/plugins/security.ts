const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function originMatchesHost(origin: string, host: string): boolean {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Cheap CSRF defence for state-changing requests: the browser-supplied Origin
 * must match the Host it was sent to (works behind Cloudflare Tunnel, where
 * Host is the public hostname). Applied directly on the root instance so it
 * covers every route plugin.
 */
export function installSecurity(fastify: any): void {
  fastify.addHook('onRequest', async (request: any, reply: any) => {
    if (!STATE_CHANGING_METHODS.has(request.method)) return;

    const origin = request.headers.origin;
    const host = request.headers.host;
    if (!origin || !host || typeof origin !== 'string' || !originMatchesHost(origin, host)) {
      return reply.status(403).send({
        error: { code: 'FORBIDDEN', message: 'Origin header required' },
        requestId: request.id,
      });
    }
  });

  // Security headers must be set before the payload is sent (onSend, not onResponse).
  fastify.addHook('onSend', async (_request: any, reply: any, payload: unknown) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    return payload;
  });
}

export default installSecurity;
