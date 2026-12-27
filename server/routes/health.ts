import type { FastifyPluginAsync } from 'fastify/types/plugin.js';

const health: FastifyPluginAsync = async (fastify: any) => {
  fastify.get('/health', async () => ({ status: 'ok', version: '0.1.0' }));
};

export default health;
