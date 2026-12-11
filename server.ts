import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { getDb } from './server/db.ts';
import { createAdminRouter } from './server/routes/admin.ts';
import { createAuthRouter } from './server/routes/auth.ts';
import { createCartRouter } from './server/routes/cart.ts';
import { createCatalogRouter } from './server/routes/catalog.ts';
import { createOrdersRouter } from './server/routes/orders.ts';
import {
  attachAuthSession,
  requireCsrfForCookieSessions,
} from './server/security.ts';
import { seedDatabase } from './server/seed.ts';

export async function createServer() {
  const db = getDb();
  seedDatabase(db);

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );
    next();
  });

  app.use(express.json({ limit: '4mb' }));
  app.use(attachAuthSession(db));
  app.use('/api', requireCsrfForCookieSessions);

  // Serve crisp monochrome SVG icon for direct /favicon.ico requests (prevents 404 console errors)
  app.get('/favicon.ico', (_req, res) => {
    res
      .type('image/svg+xml')
      .setHeader('Cache-Control', 'public, max-age=86400')
      .send(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#111111"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Georgia,serif" font-size="38" letter-spacing="2">N</text></svg>`,
      );
  });

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      runtime: 'express-sqlite-preview',
      flaskReferenceDir: 'flask_backend/',
    });
  });

  // Mount REST API routers
  app.use('/api/auth', createAuthRouter(db));
  app.use('/api', createCatalogRouter(db));
  app.use('/api', createCartRouter(db));
  app.use('/api', createOrdersRouter(db));
  app.use('/api/admin', createAdminRouter(db));

  // API 404 & safe error handling (never leak stack traces)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: Error,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (req.path.startsWith('/api')) {
        console.error('[NOVA API Error]', err.message);
        return res.status(500).json({
          error: 'An unexpected server error occurred. Please try again.',
        });
      }
      return next(err);
    },
  );

  // Mount Vite in development or serve built dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  return app;
}

import { fileURLToPath } from 'node:url';

const currentFile = fileURLToPath(import.meta.url);
const isDirectExecution =
  !process.env.NO_SERVER_LISTEN &&
  Boolean(
    process.argv[1] &&
      (path.resolve(process.argv[1]) === currentFile ||
        process.argv[1].endsWith('server.ts') ||
        process.argv[1].endsWith('server.js')),
  );

if (isDirectExecution) {
  const port = Number(process.env.PORT || 3000);
  createServer()
    .then((app) => {
      app.listen(port, '0.0.0.0', () => {
        console.log(`NOVA storefront & API listening on http://0.0.0.0:${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start NOVA server:', err);
      process.exit(1);
    });
}
