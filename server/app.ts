import fastifyModule from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import { loadEnv } from './config.js';
import installErrors from './plugins/errors.js';
import installSecurity from './plugins/security.js';
import staticPlugin from './plugins/static.js';
import health from './routes/health.js';
import auth from './routes/auth.js';
import users from './routes/users.js';
import entries from './routes/entries.js';
import exportRoute from './routes/export.js';
import adminRoute from './routes/admin.js';
import { getDb } from './db/client.js';

const fastify = (fastifyModule as any).default || fastifyModule;

export function buildApp() {
  const env = loadEnv();

  const app = fastify({
    logger: { level: env.LOG_LEVEL },
    trustProxy: true,
    requestIdHeader: 'x-request-id',
  });

  // Error envelope + security hooks are installed directly on the root instance
  // so they apply to every route plugin (register() would encapsulate them).
  installErrors(app);
  installSecurity(app);

  void app.register(cookie, {
    secret: undefined,
    parseOptions: {},
  });

  void app.register(cors, {
    origin: true,
    credentials: true,
  });

  void app.register(health, { prefix: '/api' });
  void app.register(users, { prefix: '/api' });
  void app.register(auth, { prefix: '/api' });
  void app.register(entries, { prefix: '/api' });
  void app.register(exportRoute, { prefix: '/api' });
  void app.register(adminRoute, { prefix: '/api' });

  void app.register(staticPlugin);

  app.decorate('getDb', () => getDb());

  return app;
}
