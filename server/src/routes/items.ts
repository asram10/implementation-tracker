// Per-customer child records: tasks & milestones, issues/blockers/risks, weekly status updates, documents, comments.
import { Router, type Request } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { assertCanEditCustomer, requireEditor } from '../lib/auth.js';
import { audit, auditDiff } from '../lib/audit.js';
import { badRequest, forbidden, idParam, notFound, parse, zDate, zDateOpt, zIdOpt, zTextOpt } from '../lib/http.js';
import { fromDateStr, toDateStr, todayIST } from '../lib/dates.js';
import { notifyMentions } from '../services/notifications.js';

export const itemsRouter = Router();

const userSel = { select: { id: true, name: true, username: true } } as const;

function datesOut<T extends Record<string, unknown>>(row: T, fields: string[]): T {
  const out: Record<string, unknown> = { ...row };
  for (const f of fields) out[f] = toDateStr(row[f] as Date | null);
  return out as T;
}

function datesIn(body: Record<string, unknown>, fields: string[]) {
  const out: Record<string, unknown> = { ...body };
  for (const f of fields) if (body[f] !== undefined) out[f] = fromDateStr(body[f] as string | null);
  return out;
}

async function customerExists(req: Request, id: number) {
  const c = await prisma.customer.findUnique({ where: { id }, select: { id: true, name: true, deletedAt: true } });
  if (!c || (c.deletedAt && req.user!.role !== 'ADMIN')) throw notFound('Customer');
  return c;
}

// ================================================================ tasks & milestones

const TASK_DATES = ['startDate', 'dueDate'];
const taskSchema = z.object({
  title: z.string().trim().min(1).max(300),
  description: zTextOpt(5000),
  phase: zTextOpt(120),
  isMilestone: z.boolean().optional(),
  ownerId: zIdOpt,
  startDate: zDateOpt,
  dueDate: zDateOpt,
  status: z.enum(['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED', 'DONE']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  dependsOnId: zIdOpt,
});

function checkTaskDates(b: { startDate?: string | null; dueDate?: string | null }) {
  if (b.startDate && b.dueDate && b.dueDate < b.startDate) throw badRequest('Due date cannot be before the start date');
}

itemsRouter.get('/customers/:id/tasks', async (req, res) => {
  const id = idParam(req);
  await customerExists(req, id);
  const rows = await prisma.task.findMany({
    where: { customerId: id, deletedAt: null },
    orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
    include: { owner: userSel, dependsOn: { select: { id: true, title: true, status: true } } },
  });
  res.json(rows.map((r) => datesOut(r, TASK_DATES)));
});

itemsRouter.post('/customers/:id/tasks', requireEditor, async (req, res) => {
  const id = idParam(req);
  await assertCanEditCustomer(req, id);
  const body = parse(taskSchema, req.body);
  checkTaskDates(body);
  if (body.dependsOnId && !(await prisma.task.findFirst({ where: { id: body.dependsOnId, customerId: id, deletedAt: null } }))) {
    throw badRequest('Dependency must be a task of the same customer');
  }
  const row = await prisma.$transaction(async (tx) => {
    const t = await tx.task.create({ data: { ...(datesIn(body, TASK_DATES) as typeof body & { startDate?: Date; dueDate?: Date }), customerId: id } as never });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Task', entityId: t.id, customerId: id, action: 'CREATE', newValue: t.title });
    return t;
  });
  res.status(201).json(datesOut(row, TASK_DATES));
});

itemsRouter.patch('/tasks/:taskId', requireEditor, async (req, res) => {
  const taskId = idParam(req, 'taskId');
  const before = await prisma.task.findFirst({ where: { id: taskId, deletedAt: null } });
  if (!before) throw notFound('Task');
  await assertCanEditCustomer(req, before.customerId);
  const body = parse(taskSchema.partial(), req.body);
  checkTaskDates({
    startDate: body.startDate !== undefined ? body.startDate : toDateStr(before.startDate),
    dueDate: body.dueDate !== undefined ? body.dueDate : toDateStr(before.dueDate),
  });
  if (body.dependsOnId === taskId) throw badRequest('A task cannot depend on itself');
  if (body.dependsOnId && !(await prisma.task.findFirst({ where: { id: body.dependsOnId, customerId: before.customerId, deletedAt: null } }))) {
    throw badRequest('Dependency must be a task of the same customer');
  }
  const row = await prisma.$transaction(async (tx) => {
    const data = datesIn(body, TASK_DATES);
    const after = await tx.task.update({ where: { id: taskId }, data });
    await auditDiff(tx, { userId: req.user!.id }, 'Task', taskId, before.customerId, before, after, Object.keys(data));
    return after;
  });
  res.json(datesOut(row, TASK_DATES));
});

itemsRouter.delete('/tasks/:taskId', requireEditor, async (req, res) => {
  const taskId = idParam(req, 'taskId');
  const before = await prisma.task.findFirst({ where: { id: taskId, deletedAt: null } });
  if (!before) throw notFound('Task');
  await assertCanEditCustomer(req, before.customerId);
  await prisma.$transaction(async (tx) => {
    await tx.task.update({ where: { id: taskId }, data: { deletedAt: new Date() } });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Task', entityId: taskId, customerId: before.customerId, action: 'DELETE', oldValue: before.title });
  });
  res.json({ ok: true });
});

// ================================================================ issues / blockers / risks

const issueSchema = z.object({
  type: z.enum(['ISSUE', 'BLOCKER', 'RISK']).optional(),
  title: z.string().trim().min(1).max(300),
  description: zTextOpt(5000),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  ownerId: zIdOpt,
  dueDate: zDateOpt,
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(),
  resolutionNotes: zTextOpt(5000),
});

itemsRouter.get('/customers/:id/issues', async (req, res) => {
  const id = idParam(req);
  await customerExists(req, id);
  const rows = await prisma.issue.findMany({
    where: { customerId: id, deletedAt: null },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    include: { owner: userSel, raisedBy: userSel },
  });
  res.json(rows.map((r) => datesOut(r, ['dueDate'])));
});

itemsRouter.post('/customers/:id/issues', requireEditor, async (req, res) => {
  const id = idParam(req);
  await assertCanEditCustomer(req, id);
  const body = parse(issueSchema, req.body);
  const row = await prisma.$transaction(async (tx) => {
    const i = await tx.issue.create({ data: { ...(datesIn(body, ['dueDate']) as object), customerId: id, raisedById: req.user!.id } as never });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Issue', entityId: i.id, customerId: id, action: 'CREATE', newValue: `${i.type}: ${i.title}` });
    return i;
  });
  res.status(201).json(datesOut(row, ['dueDate']));
});

itemsRouter.patch('/issues/:issueId', requireEditor, async (req, res) => {
  const issueId = idParam(req, 'issueId');
  const before = await prisma.issue.findFirst({ where: { id: issueId, deletedAt: null } });
  if (!before) throw notFound('Issue');
  await assertCanEditCustomer(req, before.customerId);
  const body = parse(issueSchema.partial(), req.body);
  const row = await prisma.$transaction(async (tx) => {
    const data = datesIn(body, ['dueDate']);
    const after = await tx.issue.update({ where: { id: issueId }, data });
    await auditDiff(tx, { userId: req.user!.id }, 'Issue', issueId, before.customerId, before, after, Object.keys(data));
    return after;
  });
  res.json(datesOut(row, ['dueDate']));
});

itemsRouter.delete('/issues/:issueId', requireEditor, async (req, res) => {
  const issueId = idParam(req, 'issueId');
  const before = await prisma.issue.findFirst({ where: { id: issueId, deletedAt: null } });
  if (!before) throw notFound('Issue');
  await assertCanEditCustomer(req, before.customerId);
  await prisma.$transaction(async (tx) => {
    await tx.issue.update({ where: { id: issueId }, data: { deletedAt: new Date() } });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Issue', entityId: issueId, customerId: before.customerId, action: 'DELETE', oldValue: before.title });
  });
  res.json({ ok: true });
});

// ================================================================ weekly status updates

const updateSchema = z.object({
  updateDate: zDate.optional(),
  summary: z.string().trim().min(1).max(10000),
  rag: z.enum(['GREEN', 'AMBER', 'RED']),
  nextSteps: zTextOpt(5000),
});

itemsRouter.get('/customers/:id/updates', async (req, res) => {
  const id = idParam(req);
  await customerExists(req, id);
  const rows = await prisma.statusUpdate.findMany({
    where: { customerId: id, deletedAt: null },
    orderBy: [{ updateDate: 'desc' }, { id: 'desc' }],
    include: { author: userSel },
  });
  res.json(rows.map((r) => datesOut(r, ['updateDate'])));
});

itemsRouter.post('/customers/:id/updates', requireEditor, async (req, res) => {
  const id = idParam(req);
  await assertCanEditCustomer(req, id);
  const body = parse(updateSchema, req.body);
  const date = body.updateDate ?? todayIST();
  if (date > todayIST()) throw badRequest('Update date cannot be in the future');
  const row = await prisma.$transaction(async (tx) => {
    const u = await tx.statusUpdate.create({
      data: { customerId: id, updateDate: fromDateStr(date)!, summary: body.summary, rag: body.rag, nextSteps: body.nextSteps ?? null, authorId: req.user!.id },
      include: { author: userSel },
    });
    await audit(tx, { userId: req.user!.id }, { entityType: 'StatusUpdate', entityId: u.id, customerId: id, action: 'CREATE', newValue: `${u.rag}: ${u.summary.slice(0, 200)}` });
    return u;
  });
  res.status(201).json(datesOut(row, ['updateDate']));
});

itemsRouter.delete('/updates/:updateId', requireEditor, async (req, res) => {
  const updateId = idParam(req, 'updateId');
  const before = await prisma.statusUpdate.findFirst({ where: { id: updateId, deletedAt: null } });
  if (!before) throw notFound('Status update');
  await assertCanEditCustomer(req, before.customerId);
  if (req.user!.role !== 'ADMIN' && before.authorId !== req.user!.id) throw forbidden('Only the author or an Admin can delete an update');
  await prisma.$transaction(async (tx) => {
    await tx.statusUpdate.update({ where: { id: updateId }, data: { deletedAt: new Date() } });
    await audit(tx, { userId: req.user!.id }, { entityType: 'StatusUpdate', entityId: updateId, customerId: before.customerId, action: 'DELETE', oldValue: before.summary.slice(0, 200) });
  });
  res.json({ ok: true });
});

// ================================================================ documents & links

export const DOC_CATEGORIES = ['BRD', 'Implementation Plan', 'MOM', 'Sign-off', 'Deployment Architecture', 'Other'];
const DOC_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

const docUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const dir = path.join(config.uploadDir, 'customers', String(Number(req.params.id)));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() in DOC_TYPES) cb(null, true);
    else cb(badRequest('Only PDF, Word, Excel and image files can be uploaded'));
  },
});

itemsRouter.get('/customers/:id/documents', async (req, res) => {
  const id = idParam(req);
  await customerExists(req, id);
  const rows = await prisma.document.findMany({ where: { customerId: id, deletedAt: null }, orderBy: { createdAt: 'desc' }, include: { uploadedBy: userSel } });
  res.json(rows.map(({ filePath: _fp, ...r }) => r));
});

const docMetaSchema = z.object({
  category: z.enum(DOC_CATEGORIES as [string, ...string[]]),
  title: z.string().trim().min(1).max(200),
  url: z.string().trim().url().max(2000).optional(),
});

// Editor check runs before multer writes anything to disk.
itemsRouter.post(
  '/customers/:id/documents',
  requireEditor,
  async (req, _res, next) => {
    await assertCanEditCustomer(req, idParam(req));
    next();
  },
  docUpload.single('file'),
  async (req, res) => {
    const id = idParam(req);
    const cleanup = () => req.file && fs.rmSync(req.file.path, { force: true });
    let body: z.infer<typeof docMetaSchema>;
    try {
      body = parse(docMetaSchema, { ...req.body, title: req.body?.title || req.file?.originalname });
      if (!req.file && !body.url) throw badRequest('Attach a file or paste a link');
      if (req.file && body.url) throw badRequest('Attach a file or paste a link, not both');
      if (body.url && !/^https?:\/\//i.test(body.url)) throw badRequest('Links must start with http:// or https://');
    } catch (e) {
      cleanup();
      throw e;
    }
    const row = await prisma.$transaction(async (tx) => {
      const d = await tx.document.create({
        data: req.file
          ? {
              customerId: id,
              kind: 'FILE',
              category: body.category,
              title: body.title,
              filePath: path.relative(config.uploadDir, req.file.path),
              originalName: req.file.originalname,
              mimeType: DOC_TYPES[path.extname(req.file.originalname).toLowerCase()],
              sizeBytes: req.file.size,
              uploadedById: req.user!.id,
            }
          : { customerId: id, kind: 'LINK', category: body.category, title: body.title, url: body.url!, uploadedById: req.user!.id },
      });
      await audit(tx, { userId: req.user!.id }, { entityType: 'Document', entityId: d.id, customerId: id, action: 'CREATE', newValue: `${d.category}: ${d.title}` });
      return d;
    });
    const { filePath: _fp, ...out } = row;
    res.status(201).json(out);
  },
);

itemsRouter.get('/documents/:docId/download', async (req, res) => {
  const docId = idParam(req, 'docId');
  const d = await prisma.document.findFirst({ where: { id: docId, deletedAt: null }, include: { customer: { select: { deletedAt: true } } } });
  if (!d || d.kind !== 'FILE' || !d.filePath || (d.customer.deletedAt && req.user!.role !== 'ADMIN')) throw notFound('Document');
  const abs = path.resolve(config.uploadDir, d.filePath);
  if (!abs.startsWith(config.uploadDir + path.sep) || !fs.existsSync(abs)) throw notFound('File');
  res.setHeader('Content-Type', d.mimeType ?? 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(d.originalName ?? 'document')}`);
  fs.createReadStream(abs).pipe(res);
});

itemsRouter.delete('/documents/:docId', requireEditor, async (req, res) => {
  const docId = idParam(req, 'docId');
  const d = await prisma.document.findFirst({ where: { id: docId, deletedAt: null } });
  if (!d) throw notFound('Document');
  await assertCanEditCustomer(req, d.customerId);
  // Soft delete keeps the file so an Admin can restore the record.
  await prisma.$transaction(async (tx) => {
    await tx.document.update({ where: { id: docId }, data: { deletedAt: new Date() } });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Document', entityId: docId, customerId: d.customerId, action: 'DELETE', oldValue: d.title });
  });
  res.json({ ok: true });
});

// ================================================================ comments (threaded, @mentions)
// Viewers are strictly read-only, so commenting needs Editor or Admin. Editors may comment on any
// customer (a comment does not change the customer's data).

itemsRouter.get('/customers/:id/comments', async (req, res) => {
  const id = idParam(req);
  await customerExists(req, id);
  const rows = await prisma.comment.findMany({
    where: { customerId: id },
    orderBy: { createdAt: 'asc' },
    include: { author: userSel },
  });
  res.json(rows.map((r) => (r.deletedAt ? { ...r, body: '' } : r)));
});

itemsRouter.post('/customers/:id/comments', requireEditor, async (req, res) => {
  const id = idParam(req);
  const c = await customerExists(req, id);
  if (c.deletedAt) throw forbidden('This customer is deleted');
  const body = parse(z.object({ body: z.string().trim().min(1).max(5000), parentId: zIdOpt }), req.body);
  if (body.parentId) {
    const parent = await prisma.comment.findFirst({ where: { id: body.parentId, customerId: id } });
    if (!parent) throw badRequest('The comment you replied to no longer exists');
    if (parent.parentId) body.parentId = parent.parentId; // keep threads one level deep
  }
  const user = req.user!;
  const row = await prisma.$transaction(async (tx) => {
    const cm = await tx.comment.create({ data: { customerId: id, parentId: body.parentId ?? null, authorId: user.id, body: body.body }, include: { author: userSel } });
    await audit(tx, { userId: user.id }, { entityType: 'Comment', entityId: cm.id, customerId: id, action: 'CREATE', newValue: cm.body.slice(0, 200) });
    await notifyMentions(tx, cm.body, id, c.name, user.id, user.name);
    return cm;
  });
  res.status(201).json(row);
});

itemsRouter.delete('/comments/:commentId', requireEditor, async (req, res) => {
  const commentId = idParam(req, 'commentId');
  const cm = await prisma.comment.findFirst({ where: { id: commentId, deletedAt: null } });
  if (!cm) throw notFound('Comment');
  if (cm.authorId !== req.user!.id && req.user!.role !== 'ADMIN') throw forbidden('Only the author or an Admin can delete a comment');
  await prisma.$transaction(async (tx) => {
    await tx.comment.update({ where: { id: commentId }, data: { deletedAt: new Date() } });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Comment', entityId: commentId, customerId: cm.customerId, action: 'DELETE', oldValue: cm.body.slice(0, 200) });
  });
  res.json({ ok: true });
});
