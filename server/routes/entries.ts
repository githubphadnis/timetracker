import type { FastifyPluginAsync } from 'fastify/types/plugin.js';
import { z } from 'zod';
import {
  clockIn,
  clockOut,
  resolveOpen,
  createManualEntry,
  patchEntry,
  deleteEntry,
  getOpenEntry,
  getEntriesByDateRange,
} from '../services/entries.js';
import {
  clockInSchema,
  clockOutSchema,
  resolveOpenSchema,
  createEntrySchema,
  patchEntrySchema,
  dateRangeSchema,
} from '../../shared/schema.js';
import { requireAdmin, requireUser } from '../auth/guards.js';

const entryIdSchema = z.coerce.number().int().positive();

const entriesRoute: FastifyPluginAsync = async (fastify: any) => {
  // Service errors carry a spec code; the global error handler maps code -> status/envelope.
  fastify.post(
    '/entries/clock-in',
    { preHandler: requireUser as any },
    async (request: any, reply: any) => {
      const userId = request.user.userId;
      const { idempotencyKey } = clockInSchema.parse(request.body ?? {});
      const entry = clockIn(userId, idempotencyKey);
      return reply.status(201).send({ entry });
    },
  );

  fastify.post(
    '/entries/clock-out',
    { preHandler: requireUser as any },
    async (request: any, reply: any) => {
      const userId = request.user.userId;
      const { idempotencyKey } = clockOutSchema.parse(request.body ?? {});
      const entry = clockOut(userId, idempotencyKey);
      return reply.status(200).send({ entry });
    },
  );

  fastify.post(
    '/entries/resolve-open',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const userId = request.user.userId;
      const { endedAt, clockInNow } = resolveOpenSchema.parse(request.body ?? {});
      const { closed, entry } = resolveOpen(userId, endedAt, clockInNow);
      return reply.status(200).send({ closed, entry });
    },
  );

  fastify.get(
    '/entries',
    { preHandler: requireUser as any },
    async (request: any, reply: any) => {
      const userId = request.user.userId;
      const { from, to } = dateRangeSchema.parse(request.query ?? {});
      const { entries: rows, days } = getEntriesByDateRange(userId, from, to);
      return reply.status(200).send({ entries: rows, days });
    },
  );

  fastify.get(
    '/entries/open',
    { preHandler: requireUser as any },
    async (request: any, reply: any) => {
      const userId = request.user.userId;
      const open = getOpenEntry(userId);
      return reply.status(200).send({ openEntry: open ?? null });
    },
  );

  fastify.post(
    '/entries',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const userId = request.user.userId;
      const parsed = createEntrySchema.parse(request.body);
      const entry = createManualEntry(userId, parsed);
      return reply.status(201).send({ entry });
    },
  );

  fastify.patch(
    '/entries/:id',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const userId = request.user.userId;
      const entryId = entryIdSchema.parse(request.params.id);
      const parsed = patchEntrySchema.parse(request.body);
      const entry = patchEntry(entryId, userId, parsed);
      return reply.status(200).send({ entry });
    },
  );

  fastify.delete(
    '/entries/:id',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const userId = request.user.userId;
      const entryId = entryIdSchema.parse(request.params.id);
      deleteEntry(entryId, userId);
      return reply.status(204).send();
    },
  );
};

export default entriesRoute;
