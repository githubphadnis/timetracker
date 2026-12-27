import fastifyStatic from '@fastify/static';
import type { FastifyPluginAsync } from 'fastify/types/plugin.js';
import path from 'node:path';
import fs from 'node:fs';

const staticPlugin: FastifyPluginAsync = async (fastify) => {
  const distDir = path.join(process.cwd(), 'dist', 'web');
  const indexPath = path.join(distDir, 'index.html');

  // Serve real built assets (JS/CSS/icons). `wildcard: false` registers per-file
  // routes so it never shadows the /api routes or the SPA history fallback below.
  if (fs.existsSync(distDir)) {
    await fastify.register(fastifyStatic, {
      root: distDir,
      prefix: '/',
      wildcard: false,
      index: false,
    });
  }

  const serveApp = async (request: any, reply: any) => {
    if (request.url === '/api' || request.url.startsWith('/api/')) {
      return reply
        .status(404)
        .send({ error: { code: 'NOT_FOUND', message: 'API route not found' } });
    }
    if (!fs.existsSync(indexPath)) {
      return reply
        .status(200)
        .type('text/plain; charset=utf-8')
        .send('Timetracker API. Build the frontend (npm run build) and restart.');
    }
    return reply
      .header('Cache-Control', 'no-cache')
      .status(200)
      .type('text/html; charset=utf-8')
      .send(fs.readFileSync(indexPath));
  };

  // Client-side routes (/, /week, /export, /login, ...) all serve the SPA shell.
  fastify.get('/', serveApp);
  fastify.get('/*', serveApp);
};

export default staticPlugin;
