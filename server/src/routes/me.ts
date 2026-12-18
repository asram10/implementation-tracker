// Things that belong to the signed-in user: notifications and saved filters.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { idParam, notFound, parse, qStr } from '../lib/http.js';

export const meRouter = Router();

meRouter.get('/notifications', async (req, res) => {
  const unreadOnly = qStr(req.query.unread) === 'true';
  const [unread, rows] = await Promise.all([
    prisma.notification.count({ where: { userId: req.user!.id, readAt: null } }),
    prisma.notification.findMany({
      where: { userId: req.user!.id, ...(unreadOnly ? { readAt: null } : {}) },
      orderBy: { id: 'desc' },
      take: 50,
    }),
  ]);
  res.json({ unread, items: rows });
});

meRouter.get('/notifications/unread-count', async (req, res) => {
  res.json({ unread: await prisma.notification.count({ where: { userId: req.user!.id, readAt: null } }) });
});

meRouter.post('/notifications/:id/read', async (req, res) => {
  const id = idParam(req);
  const r = await prisma.notification.updateMany({ where: { id, userId: req.user!.id, readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true, updated: r.count });
});

meRouter.post('/notifications/read-all', async (req, res) => {
  const r = await prisma.notification.updateMany({ where: { userId: req.user!.id, readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true, updated: r.count });
});

meRouter.get('/saved-filters', async (req, res) => {
  res.json(await prisma.savedFilter.findMany({ where: { userId: req.user!.id }, orderBy: { name: 'asc' } }));
});

meRouter.post('/saved-filters', async (req, res) => {
  const body = parse(
    z.object({
      name: z.string().trim().min(1).max(80),
      query: z.object({ filters: z.record(z.string(), z.unknown()), sort: z.string().optional(), dir: z.string().optional(), columns: z.array(z.string()).optional() }),
    }),
    req.body,
  );
  const existing = await prisma.savedFilter.findFirst({ where: { userId: req.user!.id, name: body.name } });
  const row = existing
    ? await prisma.savedFilter.update({ where: { id: existing.id }, data: { query: body.query as object } })
    : await prisma.savedFilter.create({ data: { userId: req.user!.id, name: body.name, query: body.query as object } });
  res.status(existing ? 200 : 201).json(row);
});

meRouter.delete('/saved-filters/:id', async (req, res) => {
  const id = idParam(req);
  const r = await prisma.savedFilter.deleteMany({ where: { id, userId: req.user!.id } });
  if (!r.count) throw notFound('Saved filter');
  res.json({ ok: true });
});
