import type { FastifyPluginAsync } from 'fastify/types/plugin.js';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { users } from '../db/schema.js';

/**
 * GET /api/users — the roster shown on the login screen.
 * Public (the login screen needs it), rate-limited by the login throttle elsewhere.
 * Never exposes pin_hash, failed_attempts, locked_until or session data.
 */
const usersRoute: FastifyPluginAsync = async (fastify: any) => {
  fastify.get('/users', async (_request: any, reply: any) => {
    const db = getDb();
    const rows = db
      .select({ id: users.id, name: users.name, label: users.label, role: users.role })
      .from(users)
      .where(eq(users.isActive, true))
      .orderBy(asc(users.name))
      .all();

    return reply.status(200).send(rows);
  });
};

export default usersRoute;
