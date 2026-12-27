import type { FastifyPluginAsync } from 'fastify/types/plugin.js';
import { z } from 'zod';
import { requireAdmin } from '../auth/guards.js';
import { loadEnv } from '../config.js';
import {
  adminCreateUserSchema,
  adminPatchUserSchema,
  adminPayMonthQuerySchema,
  adminPutPayTermsSchema,
  adminPutSettingsSchema,
  createEntrySchema,
  dateRangeSchema,
  patchEntrySchema,
  workDateSchema,
} from '../../shared/schema.js';
import { getSettings, setTimeZone } from '../services/settings.js';
import { rescheduleDailyBackup } from '../services/backup.js';
import {
  createAdminUser,
  deleteAdminUser,
  getAdminUserById,
  listAdminUsers,
  resetUserPin,
  savePayTermsForUser,
  updateAdminUser,
} from '../services/admin-users.js';
import {
  ServiceError,
  createManualEntry,
  deleteEntry,
  getEntriesByDateRange,
  patchEntry,
} from '../services/entries.js';
import {
  generateAdminPaySummaryRows,
  paySummaryToCsv,
} from '../services/pay.js';
import { listAbsences, markAbsence, unmarkAbsence } from '../services/absences.js';

const userIdSchema = z.coerce.number().int().positive();
const entryIdSchema = z.coerce.number().int().positive();

function requireTargetUser(userId: number): void {
  if (!getAdminUserById(userId)) {
    throw new ServiceError('NOT_FOUND', 'User not found');
  }
}

const adminRoute: FastifyPluginAsync = async (fastify: any) => {
  fastify.get(
    '/admin/users',
    { preHandler: requireAdmin as any },
    async (_request: any, reply: any) => {
      const body = {
        currency: loadEnv().CURRENCY,
        users: listAdminUsers(),
      };
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send(body);
    },
  );

  fastify.post(
    '/admin/users',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const input = adminCreateUserSchema.parse(request.body ?? {});
      const created = createAdminUser(input);
      reply.header('Cache-Control', 'no-store');
      return reply.status(201).send(created);
    },
  );

  fastify.patch(
    '/admin/users/:id',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.id);
      const input = adminPatchUserSchema.parse(request.body ?? {});
      const user = updateAdminUser(request.user.userId, targetId, input);
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send(user);
    },
  );

  fastify.delete(
    '/admin/users/:id',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.id);
      deleteAdminUser(request.user.userId, targetId);
      return reply.status(204).send();
    },
  );

  fastify.get(
    '/admin/users/:userId/entries',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.userId);
      const { from, to } = dateRangeSchema.parse(request.query ?? {});
      requireTargetUser(targetId);
      const { entries: rows, days } = getEntriesByDateRange(targetId, from, to);
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send({ entries: rows, days });
    },
  );

  fastify.post(
    '/admin/users/:userId/entries',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.userId);
      const parsed = createEntrySchema.parse(request.body);
      requireTargetUser(targetId);
      const entry = createManualEntry(targetId, parsed);
      reply.header('Cache-Control', 'no-store');
      return reply.status(201).send({ entry });
    },
  );

  fastify.patch(
    '/admin/users/:userId/entries/:entryId',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.userId);
      const entryId = entryIdSchema.parse(request.params.entryId);
      const parsed = patchEntrySchema.parse(request.body);
      requireTargetUser(targetId);
      const entry = patchEntry(entryId, targetId, parsed);
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send({ entry });
    },
  );

  fastify.delete(
    '/admin/users/:userId/entries/:entryId',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.userId);
      const entryId = entryIdSchema.parse(request.params.entryId);
      requireTargetUser(targetId);
      deleteEntry(entryId, targetId);
      return reply.status(204).send();
    },
  );

  fastify.get(
    '/admin/users/:userId/absences',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.userId);
      const { from, to } = dateRangeSchema.parse(request.query ?? {});
      requireTargetUser(targetId);
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send({ absences: listAbsences(targetId, from, to) });
    },
  );

  fastify.put(
    '/admin/users/:userId/absences/:workDate',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.userId);
      const workDate = workDateSchema.parse(request.params.workDate);
      requireTargetUser(targetId);
      const absence = markAbsence(targetId, workDate);
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send({ absence });
    },
  );

  fastify.delete(
    '/admin/users/:userId/absences/:workDate',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.userId);
      const workDate = workDateSchema.parse(request.params.workDate);
      requireTargetUser(targetId);
      unmarkAbsence(targetId, workDate);
      return reply.status(204).send();
    },
  );

  fastify.post(
    '/admin/users/:id/reset-pin',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.id);
      const result = resetUserPin(request.user.userId, targetId);
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send(result);
    },
  );

  fastify.put(
    '/admin/users/:id/pay-terms',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const targetId = userIdSchema.parse(request.params.id);
      const input = adminPutPayTermsSchema.parse(request.body ?? {});
      const terms = savePayTermsForUser(targetId, input);
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send(terms);
    },
  );

  fastify.get(
    '/admin/settings',
    { preHandler: requireAdmin as any },
    async (_request: any, reply: any) => {
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send(getSettings());
    },
  );

  fastify.put(
    '/admin/settings',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const input = adminPutSettingsSchema.parse(request.body ?? {});
      const settings = setTimeZone(input.timeZone);
      rescheduleDailyBackup();
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send(settings);
    },
  );

  fastify.get(
    '/admin/pay-summary',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const { month } = adminPayMonthQuerySchema.parse(request.query ?? {});
      const rows = generateAdminPaySummaryRows(month);
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send({ month, currency: loadEnv().CURRENCY, rows });
    },
  );

  fastify.get(
    '/admin/pay-export.csv',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const { month } = adminPayMonthQuerySchema.parse(request.query ?? {});
      const rows = generateAdminPaySummaryRows(month);
      const csv = paySummaryToCsv(rows);
      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename="pay-summary-${month}.csv"`);
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send(csv);
    },
  );
};

export default adminRoute;
