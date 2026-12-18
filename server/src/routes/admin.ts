import { Router } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAdmin } from '../lib/auth.js';
import { hashPassword, tempPassword } from '../lib/auth.js';
import { audit, auditDiff } from '../lib/audit.js';
import { badRequest, idParam, notFound, parse, qStr } from '../lib/http.js';
import { DATE_FIELDS } from '../lib/rules.js';
import { SETTING_DEFAULTS, getSettings, type SettingKey } from '../lib/settings.js';
import { styleHeader } from '../services/columns.js';

// ================================================================ lookups any signed-in user may read

export const lookupRouter = Router();

lookupRouter.get('/users', async (_req, res) => {
  res.json(await prisma.user.findMany({ where: { active: true }, select: { id: true, name: true, username: true, role: true }, orderBy: { name: 'asc' } }));
});

lookupRouter.get('/stages', async (_req, res) => {
  res.json(await prisma.stage.findMany({ orderBy: { sortOrder: 'asc' } }));
});

lookupRouter.get('/modules', async (_req, res) => {
  res.json(await prisma.module.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { aliases: true } }));
});

lookupRouter.get('/settings', async (_req, res) => {
  res.json(await getSettings());
});

// ================================================================ admin

export const adminRouter = Router();
adminRouter.use(requireAdmin);

// ---------------------------------------------------------------- users

const roleEnum = z.enum(['VIEWER', 'EDITOR', 'ADMIN']);
const userSelect = {
  id: true, name: true, username: true, email: true, role: true, active: true, mustChangePassword: true,
  lockedUntil: true, failedLoginAttempts: true, lastLoginAt: true, createdAt: true,
} as const;

adminRouter.get('/users', async (_req, res) => {
  res.json(await prisma.user.findMany({ select: userSelect, orderBy: { name: 'asc' } }));
});

const newUserSchema = z.object({
  name: z.string().trim().min(1).max(120),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'use 3-40 letters, digits, dot, dash or underscore'),
  email: z.union([z.string().trim().toLowerCase().email(), z.literal(''), z.null()]).optional().transform((v) => (v ? v : null)),
  role: roleEnum,
});

async function createUser(data: z.infer<typeof newUserSchema>, actorId: number) {
  const clash = await prisma.user.findFirst({
    where: { OR: [{ username: { equals: data.username, mode: 'insensitive' } }, ...(data.email ? [{ email: { equals: data.email, mode: 'insensitive' as const } }] : [])] },
  });
  if (clash) throw badRequest(clash.username.toLowerCase() === data.username ? `Username ${data.username} is taken` : `Email ${data.email} is already used`);
  const password = tempPassword();
  const user = await prisma.user.create({
    data: { ...data, passwordHash: await hashPassword(password), mustChangePassword: true },
    select: userSelect,
  });
  await audit(prisma, { userId: actorId }, { entityType: 'User', entityId: user.id, action: 'CREATE', newValue: `${user.username} (${user.role})` });
  return { user, temporaryPassword: password };
}

adminRouter.post('/users', async (req, res) => {
  const body = parse(newUserSchema, req.body);
  res.status(201).json(await createUser(body, req.user!.id));
});

adminRouter.patch('/users/:id', async (req, res) => {
  const id = idParam(req);
  const body = parse(newUserSchema.omit({ username: true }).partial().extend({ active: z.boolean().optional() }), req.body);
  const before = await prisma.user.findUnique({ where: { id } });
  if (!before) throw notFound('User');
  if (id === req.user!.id && (body.role && body.role !== 'ADMIN' || body.active === false)) {
    throw badRequest('You cannot remove your own Admin role or deactivate yourself');
  }
  if (body.email) {
    const clash = await prisma.user.findFirst({ where: { email: { equals: body.email, mode: 'insensitive' }, NOT: { id } } });
    if (clash) throw badRequest(`Email ${body.email} is already used`);
  }
  const data: Record<string, unknown> = { ...body };
  // Changing role or deactivating signs the user out everywhere.
  if ((body.role && body.role !== before.role) || body.active === false) data.tokenVersion = { increment: 1 };
  const after = await prisma.user.update({ where: { id }, data });
  await auditDiff(prisma, { userId: req.user!.id }, 'User', id, null, before, after, Object.keys(body));
  res.json(await prisma.user.findUnique({ where: { id }, select: userSelect }));
});

adminRouter.post('/users/:id/reset-password', async (req, res) => {
  const id = idParam(req);
  const u = await prisma.user.findUnique({ where: { id } });
  if (!u) throw notFound('User');
  const password = tempPassword();
  await prisma.user.update({
    where: { id },
    data: { passwordHash: await hashPassword(password), mustChangePassword: true, failedLoginAttempts: 0, lockedUntil: null, tokenVersion: { increment: 1 } },
  });
  await audit(prisma, { userId: req.user!.id }, { entityType: 'User', entityId: id, action: 'PASSWORD_RESET' });
  res.json({ temporaryPassword: password });
});

adminRouter.post('/users/:id/unlock', async (req, res) => {
  const id = idParam(req);
  await prisma.user.update({ where: { id }, data: { failedLoginAttempts: 0, lockedUntil: null } });
  await audit(prisma, { userId: req.user!.id }, { entityType: 'User', entityId: id, action: 'UNLOCK' });
  res.json({ ok: true });
});

adminRouter.get('/users/template', async (_req, res) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Users');
  ws.columns = [
    { header: 'Name', key: 'name', width: 28 },
    { header: 'Username', key: 'username', width: 20 },
    { header: 'Email', key: 'email', width: 32 },
    { header: 'Role', key: 'role', width: 12 },
  ];
  styleHeader(ws);
  ws.addRow({ name: 'Example Person', username: 'example.person', email: 'example.person@company.local', role: 'Viewer' });
  for (let r = 2; r <= 500; r++) ws.getCell(`D${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Viewer,Editor,Admin"'] };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="user-upload-template.xlsx"');
  res.send(Buffer.from(await wb.xlsx.writeBuffer()));
});

const xlsxUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

/** Bulk-create users from Excel (Name, Username, Email, Role). Returns temporary passwords once. */
adminRouter.post('/users/bulk', xlsxUpload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Upload an .xlsx file');
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(req.file.buffer as unknown as ArrayBuffer);
  } catch {
    throw badRequest('Could not read the file. Save it as .xlsx and try again.');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw badRequest('The workbook has no sheets');
  const header: Record<string, number> = {};
  ws.getRow(1).eachCell((cell, col) => (header[String(cell.text).trim().toLowerCase()] = col));
  for (const h of ['name', 'username', 'role']) if (!header[h]) throw badRequest(`Missing column "${h}"`);
  const results: { row: number; username: string; status: 'created' | 'error'; message?: string; temporaryPassword?: string }[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (h: string) => (header[h] ? String(row.getCell(header[h]).text ?? '').trim() : '');
    const name = get('name');
    const username = get('username');
    if (!name && !username) continue;
    const parsed = newUserSchema.safeParse({ name, username, email: get('email'), role: get('role').toUpperCase() });
    if (!parsed.success) {
      results.push({ row: r, username, status: 'error', message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      continue;
    }
    try {
      const { user, temporaryPassword } = await createUser(parsed.data, req.user!.id);
      results.push({ row: r, username: user.username, status: 'created', temporaryPassword });
    } catch (e) {
      results.push({ row: r, username, status: 'error', message: (e as Error).message });
    }
  }
  res.json({ results });
});

// ---------------------------------------------------------------- stages

const dateFieldEnum = z.enum(DATE_FIELDS);
const stageSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['ACTIVE', 'COMPLETED', 'ON_HOLD', 'DROPPED']),
  sortOrder: z.number().int(),
  progressPercent: z.number().int().min(0).max(100),
  entryCriteria: z.string().trim().max(1000).optional(),
  exitCriteria: z.string().trim().max(1000).optional(),
  targetDateField: dateFieldEnum.nullable().optional(),
  daysFromField: dateFieldEnum.nullable().optional(),
  entryDateField: dateFieldEnum.nullable().optional(),
  requiredDateField: dateFieldEnum.nullable().optional(),
  adminCanOverride: z.boolean().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  active: z.boolean().optional(),
});

adminRouter.post('/stages', async (req, res) => {
  const body = parse(stageSchema, req.body);
  if (await prisma.stage.findUnique({ where: { name: body.name } })) throw badRequest(`Stage "${body.name}" already exists`);
  const s = await prisma.stage.create({ data: body });
  await audit(prisma, { userId: req.user!.id }, { entityType: 'Stage', entityId: s.id, action: 'CREATE', newValue: s.name });
  res.status(201).json(s);
});

adminRouter.patch('/stages/:id', async (req, res) => {
  const id = idParam(req);
  const body = parse(stageSchema.partial(), req.body);
  const before = await prisma.stage.findUnique({ where: { id } });
  if (!before) throw notFound('Stage');
  if (body.active === false) {
    const inUse = await prisma.customer.count({ where: { stageId: id, deletedAt: null } });
    if (inUse) throw badRequest(`${inUse} customer(s) are in "${before.name}". Move them before deactivating this stage.`);
  }
  if (body.kind && body.kind !== before.kind && (await prisma.customer.count({ where: { stageId: id } }))) {
    throw badRequest('The kind of a stage that customers use cannot be changed');
  }
  const after = await prisma.stage.update({ where: { id }, data: body });
  await auditDiff(prisma, { userId: req.user!.id }, 'Stage', id, null, before, after, Object.keys(body));
  res.json(after);
});

// ---------------------------------------------------------------- modules

const moduleSchema = z.object({
  name: z.string().trim().min(1).max(120),
  sortOrder: z.number().int().optional(),
  active: z.boolean().optional(),
  aliases: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
});

async function setAliases(moduleId: number, aliases: string[]) {
  const clean = [...new Set(aliases.map((a) => a.toLowerCase()))];
  const clash = await prisma.moduleAlias.findFirst({ where: { alias: { in: clean }, NOT: { moduleId } }, include: { module: true } });
  if (clash) throw badRequest(`Alias "${clash.alias}" already belongs to ${clash.module.name}`);
  await prisma.moduleAlias.deleteMany({ where: { moduleId } });
  await prisma.moduleAlias.createMany({ data: clean.map((alias) => ({ alias, moduleId })) });
}

adminRouter.post('/modules', async (req, res) => {
  const body = parse(moduleSchema, req.body);
  if (await prisma.module.findFirst({ where: { name: { equals: body.name, mode: 'insensitive' } } })) throw badRequest(`Module "${body.name}" already exists`);
  const m = await prisma.module.create({ data: { name: body.name, sortOrder: body.sortOrder ?? 100, active: body.active ?? true } });
  if (body.aliases) await setAliases(m.id, body.aliases);
  await audit(prisma, { userId: req.user!.id }, { entityType: 'Module', entityId: m.id, action: 'CREATE', newValue: m.name });
  res.status(201).json(await prisma.module.findUnique({ where: { id: m.id }, include: { aliases: true } }));
});

adminRouter.patch('/modules/:id', async (req, res) => {
  const id = idParam(req);
  const body = parse(moduleSchema.partial(), req.body);
  const before = await prisma.module.findUnique({ where: { id }, include: { aliases: true } });
  if (!before) throw notFound('Module');
  const { aliases, ...rest } = body;
  const after = await prisma.module.update({ where: { id }, data: rest });
  await auditDiff(prisma, { userId: req.user!.id }, 'Module', id, null, before, after, Object.keys(rest));
  if (aliases) {
    await setAliases(id, aliases);
    await audit(prisma, { userId: req.user!.id }, {
      entityType: 'Module', entityId: id, action: 'UPDATE', field: 'aliases',
      oldValue: before.aliases.map((a) => a.alias).join(', '), newValue: aliases.join(', '),
    });
  }
  res.json(await prisma.module.findUnique({ where: { id }, include: { aliases: true } }));
});

// ---------------------------------------------------------------- settings (RAG rules, notifications)

adminRouter.put('/settings', async (req, res) => {
  const body = parse(z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])), req.body);
  const current = await getSettings();
  for (const [k, raw] of Object.entries(body)) {
    if (!(k in SETTING_DEFAULTS)) throw badRequest(`Unknown setting ${k}`);
    const v = String(raw);
    if (['warnDays', 'ageingThresholdDays', 'dueSoonDays'].includes(k) && !/^\d{1,3}$/.test(v)) throw badRequest(`${k} must be a whole number of days`);
    if (k.startsWith('notify') && v !== 'true' && v !== 'false') throw badRequest(`${k} must be true or false`);
    if (current[k as SettingKey] === v) continue;
    await prisma.setting.upsert({ where: { key: k }, create: { key: k, value: v }, update: { value: v } });
    await audit(prisma, { userId: req.user!.id }, { entityType: 'Setting', entityId: k, action: 'UPDATE', field: k, oldValue: current[k as SettingKey], newValue: v });
  }
  res.json(await getSettings());
});

// ---------------------------------------------------------------- audit log

adminRouter.get('/audit', async (req, res) => {
  const take = Math.min(Number(qStr(req.query.limit) ?? 100), 500);
  const page = Math.max(Number(qStr(req.query.page) ?? 1), 1);
  const where = {
    ...(qStr(req.query.entityType) ? { entityType: qStr(req.query.entityType) } : {}),
    ...(qStr(req.query.userId) ? { userId: Number(qStr(req.query.userId)) } : {}),
    ...(qStr(req.query.customerId) ? { customerId: Number(qStr(req.query.customerId)) } : {}),
    ...(qStr(req.query.action) ? { action: qStr(req.query.action) } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, take, skip: (page - 1) * take, include: { user: { select: { id: true, name: true } } } }),
  ]);
  res.json({ total, page, pageSize: take, rows });
});

// ---------------------------------------------------------------- restore deleted child records

const RESTORABLE = { task: 'Task', issue: 'Issue', update: 'StatusUpdate', document: 'Document', comment: 'Comment' } as const;
adminRouter.get('/deleted', async (_req, res) => {
  const sel = { where: { deletedAt: { not: null } }, orderBy: { deletedAt: 'desc' as const }, take: 200 };
  const [customers, tasks, issues, updates, documents] = await Promise.all([
    prisma.customer.findMany({ ...sel, select: { id: true, code: true, name: true, deletedAt: true } }),
    prisma.task.findMany({ ...sel, select: { id: true, title: true, deletedAt: true, customer: { select: { id: true, name: true } } } }),
    prisma.issue.findMany({ ...sel, select: { id: true, title: true, deletedAt: true, customer: { select: { id: true, name: true } } } }),
    prisma.statusUpdate.findMany({ ...sel, select: { id: true, summary: true, deletedAt: true, customer: { select: { id: true, name: true } } } }),
    prisma.document.findMany({ ...sel, select: { id: true, title: true, deletedAt: true, customer: { select: { id: true, name: true } } } }),
  ]);
  res.json({ customers, tasks, issues, updates, documents });
});

adminRouter.post('/restore/:type/:id', async (req, res) => {
  const id = idParam(req);
  const type = req.params.type as keyof typeof RESTORABLE;
  if (!(type in RESTORABLE)) throw badRequest('Unknown record type');
  const model = {
    task: prisma.task,
    issue: prisma.issue,
    update: prisma.statusUpdate,
    document: prisma.document,
    comment: prisma.comment,
  }[type] as unknown as {
    findUnique: (a: object) => Promise<{ customerId: number } | null>;
    update: (a: object) => Promise<unknown>;
  };
  const row = await model.findUnique({ where: { id } });
  if (!row) throw notFound('Record');
  await model.update({ where: { id }, data: { deletedAt: null } });
  await audit(prisma, { userId: req.user!.id }, { entityType: RESTORABLE[type], entityId: id, customerId: row.customerId, action: 'RESTORE' });
  res.json({ ok: true });
});

