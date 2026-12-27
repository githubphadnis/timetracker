import type { FastifyPluginAsync } from 'fastify/types/plugin.js';
import {
  generateExport,
  generateExportSummary,
  generateCalendar,
  exportToCsv,
} from '../services/export.js';
import { exportRangeSchema, summaryRangeSchema } from '../../shared/schema.js';
import { requireAdmin } from '../auth/guards.js';

const exportRoute: FastifyPluginAsync = async (fastify: any) => {
  fastify.get(
    '/admin/export.csv',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const { from, to, userId } = exportRangeSchema.parse(request.query ?? {});
      const { rows, filename } = generateExport(from, to, userId);
      const csv = exportToCsv(rows);
      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header(
        'Content-Disposition',
        `attachment; filename="${filename.replace(/["\\\r\n]/g, '')}"`,
      );
      return reply.status(200).send(csv);
    },
  );

  fastify.get(
    '/admin/export-summary',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const { from, to } = summaryRangeSchema.parse(request.query ?? {});
      const summary = generateExportSummary(from, to);
      return reply.status(200).send(summary);
    },
  );

  fastify.get(
    '/admin/calendar',
    { preHandler: requireAdmin as any },
    async (request: any, reply: any) => {
      const { from, to } = summaryRangeSchema.parse(request.query ?? {});
      const days = generateCalendar(from, to);
      return reply.status(200).send(days);
    },
  );
};

export default exportRoute;
