import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import swaggerUi from 'swagger-ui-express';
import { Prisma } from '@prisma/client';
import { config } from './config.js';
import { HttpError } from './lib/http.js';
import { requireAuth } from './lib/auth.js';
import { authRouter } from './routes/auth.js';
import { customersRouter } from './routes/customers.js';
import { itemsRouter } from './routes/items.js';
import { adminRouter, lookupRouter } from './routes/admin.js';
import { meRouter } from './routes/me.js';
import { insightsRouter } from './routes/insights.js';
import { importRouter } from './routes/import.js';
import { buildOpenApi } from './openapi.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback, linklocal, uniquelocal'); // behind Nginx on the company server

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          connectSrc: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
      hsts: config.cookieSecure ? undefined : false,
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  // API docs: readable without sign-in is fine on the internal network, but keep them behind auth anyway.
  const spec = buildOpenApi();
  app.get('/api/openapi.json', requireAuth, (_req, res) => res.json(spec));
  app.use('/api/docs', requireAuth, swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'Tracker API' }));

  app.use('/api/auth', authRouter);
  app.use('/api', requireAuth);
  app.use('/api/customers', customersRouter);
  app.use('/api', itemsRouter);
  app.use('/api', insightsRouter);
  app.use('/api/lookups', lookupRouter);
  app.use('/api/me', meRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/import', importRouter);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Unknown API endpoint', 'NOT_FOUND')));

  // Serve the built web app (production). In development Vite serves it.
  if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
    }
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? `File is too large (max ${config.maxUploadMb} MB)` : err.message;
      return res.status(400).json({ error: msg, code: 'UPLOAD_ERROR' });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') return res.status(409).json({ error: 'That value is already used by another record', code: 'DUPLICATE' });
      if (err.code === 'P2025') return res.status(404).json({ error: 'Record not found', code: 'NOT_FOUND' });
    }
    if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON body', code: 'BAD_REQUEST' });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.', code: 'SERVER_ERROR' });
  });

  return app;
}
