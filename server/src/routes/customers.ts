import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { assertCanEditCustomer, requireAdmin, requireEditor } from '../lib/auth.js';
import { audit, auditDiff } from '../lib/audit.js';
import { badRequest, idParam, notFound, parse, qList, qStr, zDate, zDateOpt, zIdOpt, zTextOpt } from '../lib/http.js';
import { fromDateStr, toDateStr, todayIST } from '../lib/dates.js';
import { DATE_FIELDS, checkStageChange, type DateFieldName } from '../lib/rules.js';
import {
  customerDates,
  customerListInclude,
  loadStages,
  parseFilters,
  queryCustomers,
  serializeCustomer,
  viewerCtx,
} from '../services/customers.js';
import { pickColumns, toCsv, toXlsx, CUSTOMER_COLUMNS, DEFAULT_COLUMNS } from '../services/columns.js';
import { notifyStageChange } from '../services/notifications.js';

export const customersRouter = Router();

// ---------------------------------------------------------------- list / export

customersRouter.get('/', async (req, res) => {
  const ctx = await viewerCtx(req.user!);
  const items = await queryCustomers(parseFilters(req.query, req.user!), ctx);
  res.json({ items, total: items.length, today: ctx.today });
});

customersRouter.get('/columns', (_req, res) => {
  res.json({ columns: CUSTOMER_COLUMNS.map(({ key, label, kind }) => ({ key, label, kind })), defaults: DEFAULT_COLUMNS });
});

customersRouter.get('/export', async (req, res) => {
  const ctx = await viewerCtx(req.user!);
  const items = await queryCustomers(parseFilters(req.query, req.user!), ctx);
  const cols = pickColumns(qList(req.query.columns));
  const format = qStr(req.query.format) === 'csv' ? 'csv' : 'xlsx';
  const stamp = ctx.today;
  await audit(prisma, { userId: req.user!.id }, { entityType: 'Customer', entityId: '*', action: 'EXPORT', newValue: `${format}, ${items.length} rows` });
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="customers-${stamp}.csv"`);
    res.send(toCsv(items, cols));
  } else {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="customers-${stamp}.xlsx"`);
    res.send(await toXlsx(items, cols));
  }
});

// ---------------------------------------------------------------- create / read / update

const locationSchema = z.object({
  plantName: zTextOpt(120),
  city: z.string().trim().min(1, 'City is required').max(120),
  state: zTextOpt(120),
});

const dateFieldsSchema = Object.fromEntries(DATE_FIELDS.map((f) => [f, zDateOpt])) as Record<DateFieldName, typeof zDateOpt>;

const customerBase = {
  name: z.string().trim().min(1).max(200),
  segment: zTextOpt(120),
  dealValue: z.union([z.number().nonnegative(), z.null()]).optional(),
  currency: z.string().trim().length(3).toUpperCase().optional(),
  poNumber: zTextOpt(120),
  poDate: zDateOpt,
  internalOwnerId: zIdOpt,
  salesOwnerId: zIdOpt,
  nextAction: zTextOpt(500),
  nextActionOwnerId: zIdOpt,
  nextActionOwnerText: zTextOpt(120),
  nextActionDue: zDateOpt,
  remarks: zTextOpt(5000),
  progressOverride: z.union([z.number().int().min(0).max(100), z.null()]).optional(),
  progressOverrideReason: zTextOpt(500),
  locations: z.array(locationSchema).max(50).optional(),
  ...dateFieldsSchema,
};

const createSchema = z.object({
  ...customerBase,
  code: z.string().trim().min(1).max(30).optional(),
  stageId: z.number().int().positive().optional(),
  memberIds: z.array(z.number().int().positive()).optional(),
});
const updateSchema = z.object({ ...customerBase, code: z.string().trim().min(1).max(30).optional() }).partial();

const SCALAR_FIELDS = [
  'code', 'name', 'segment', 'dealValue', 'currency', 'poNumber', 'poDate', 'internalOwnerId', 'salesOwnerId',
  'nextAction', 'nextActionOwnerId', 'nextActionOwnerText', 'nextActionDue', 'remarks', 'progressOverride',
  'progressOverrideReason', ...DATE_FIELDS,
] as const;
const DATE_COLUMNS = new Set<string>(['poDate', 'nextActionDue', ...DATE_FIELDS]);

function toData(body: Record<string, unknown>) {
  const data: Record<string, unknown> = {};
  for (const k of SCALAR_FIELDS) {
    if (body[k] === undefined) continue;
    data[k] = DATE_COLUMNS.has(k) ? fromDateStr(body[k] as string | null) : body[k];
  }
  return data;
}

async function nextCode(): Promise<string> {
  const codes = await prisma.customer.findMany({ select: { code: true } });
  let max = 0;
  for (const { code } of codes) {
    const m = /^C(\d+)$/i.exec(code);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `C${String(max + 1).padStart(3, '0')}`;
}

async function assertUsersExist(ids: (number | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((x): x is number => typeof x === 'number'))];
  if (!wanted.length) return;
  const found = await prisma.user.count({ where: { id: { in: wanted } } });
  if (found !== wanted.length) throw badRequest('One of the selected users does not exist');
}

function checkOverride(progressOverride: number | null | undefined, reason: string | null | undefined) {
  if (progressOverride !== undefined && progressOverride !== null && !reason?.trim()) {
    throw badRequest('A reason is required when overriding the percent complete');
  }
}

customersRouter.post('/', requireEditor, async (req, res) => {
  const body = parse(createSchema, req.body);
  checkOverride(body.progressOverride, body.progressOverrideReason);
  await assertUsersExist([body.internalOwnerId, body.salesOwnerId, body.nextActionOwnerId, ...(body.memberIds ?? [])]);
  const stages = await loadStages();
  const stage = body.stageId ? stages.find((s) => s.id === body.stageId) : stages.find((s) => s.active && s.kind === 'ACTIVE');
  if (!stage) throw badRequest('Unknown stage');
  const code = body.code ?? (await nextCode());
  if (await prisma.customer.findUnique({ where: { code } })) throw badRequest(`Customer code ${code} is already used`);
  const user = req.user!;
  const created = await prisma.$transaction(async (tx) => {
    const memberIds = new Set(body.memberIds ?? []);
    if (user.role === 'EDITOR') memberIds.add(user.id); // creator keeps edit rights
    const c = await tx.customer.create({
      data: {
        ...(toData({ ...body, code }) as Prisma.CustomerUncheckedCreateInput),
        code,
        name: body.name,
        stageId: stage.id,
        internalOwnerId: body.internalOwnerId ?? (user.role === 'EDITOR' ? user.id : null),
        discussionStarted: fromDateStr(body.discussionStarted ?? (stage.daysFromField === 'discussionStarted' ? todayIST() : null)),
        locations: body.locations ? { create: body.locations.map((l) => ({ ...l, plantName: l.plantName ?? null, state: l.state ?? null })) } : undefined,
        members: { create: [...memberIds].map((userId) => ({ userId })) },
      },
    });
    await tx.stageHistory.create({
      data: { customerId: c.id, fromStageId: null, toStageId: stage.id, changeDate: fromDateStr(todayIST())!, note: 'Customer created', changedById: user.id },
    });
    await audit(tx, { userId: user.id }, { entityType: 'Customer', entityId: c.id, customerId: c.id, action: 'CREATE', newValue: `${c.code} ${c.name}` });
    return c;
  });
  const ctx = await viewerCtx(user);
  const full = await prisma.customer.findUniqueOrThrow({ where: { id: created.id }, include: customerListInclude });
  res.status(201).json(serializeCustomer(full, ctx));
});

customersRouter.get('/:id', async (req, res) => {
  const id = idParam(req);
  const user = req.user!;
  const row = await prisma.customer.findUnique({ where: { id }, include: customerListInclude });
  if (!row || (row.deletedAt && user.role !== 'ADMIN')) throw notFound('Customer');
  const ctx = await viewerCtx(user);
  const [contacts, members, following, counts] = await Promise.all([
    prisma.customerContact.findMany({ where: { customerId: id }, orderBy: [{ isPrimary: 'desc' }, { name: 'asc' }] }),
    prisma.customerMember.findMany({ where: { customerId: id }, include: { user: { select: { id: true, name: true, username: true, role: true } } } }),
    prisma.customerFollower.findUnique({ where: { customerId_userId: { customerId: id, userId: user.id } } }),
    Promise.all([
      prisma.task.count({ where: { customerId: id, deletedAt: null, status: { not: 'DONE' } } }),
      prisma.issue.count({ where: { customerId: id, deletedAt: null, status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      prisma.document.count({ where: { customerId: id, deletedAt: null } }),
    ]),
  ]);
  const stage = ctx.stages.find((s) => s.id === row.stageId)!;
  res.json({
    ...serializeCustomer(row, ctx),
    stageInfo: stage,
    contacts,
    members: members.map((m) => ({ ...m.user, roleLabel: m.roleLabel })),
    isFollowing: !!following,
    counts: { openTasks: counts[0], openIssues: counts[1], documents: counts[2] },
  });
});

customersRouter.patch('/:id', requireEditor, async (req, res) => {
  const id = idParam(req);
  const before = await assertCanEditCustomer(req, id);
  const body = parse(updateSchema, req.body);
  if ('stageId' in (req.body ?? {})) throw badRequest('Use the stage-change action to move a customer between stages');
  const override = body.progressOverride !== undefined ? body.progressOverride : before.progressOverride;
  const reason = body.progressOverrideReason !== undefined ? body.progressOverrideReason : before.progressOverrideReason;
  checkOverride(override, reason);
  if (body.progressOverride === null) body.progressOverrideReason = null;
  await assertUsersExist([body.internalOwnerId, body.salesOwnerId, body.nextActionOwnerId]);
  if (body.code && body.code !== before.code && (await prisma.customer.findUnique({ where: { code: body.code } }))) {
    throw badRequest(`Customer code ${body.code} is already used`);
  }
  const user = req.user!;
  await prisma.$transaction(async (tx) => {
    const data = toData(body as Record<string, unknown>);
    const after = await tx.customer.update({ where: { id }, data });
    await auditDiff(tx, { userId: user.id }, 'Customer', id, id, before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, Object.keys(data));
    if (body.locations) {
      const old = await tx.customerLocation.findMany({ where: { customerId: id } });
      await tx.customerLocation.deleteMany({ where: { customerId: id } });
      await tx.customerLocation.createMany({
        data: body.locations.map((l) => ({ customerId: id, city: l.city, state: l.state ?? null, plantName: l.plantName ?? null })),
      });
      const fmt = (ls: { city: string; state: string | null; plantName: string | null }[]) =>
        ls.map((l) => [l.plantName, l.city, l.state].filter(Boolean).join(' / ')).join('; ');
      const o = fmt(old);
      const n = fmt(body.locations.map((l) => ({ city: l.city, state: l.state ?? null, plantName: l.plantName ?? null })));
      if (o !== n) await audit(tx, { userId: user.id }, { entityType: 'Customer', entityId: id, customerId: id, action: 'UPDATE', field: 'locations', oldValue: o, newValue: n });
    }
  });
  const ctx = await viewerCtx(user);
  const full = await prisma.customer.findUniqueOrThrow({ where: { id }, include: customerListInclude });
  res.json(serializeCustomer(full, ctx));
});

customersRouter.delete('/:id', requireAdmin, async (req, res) => {
  const id = idParam(req);
  const c = await prisma.customer.findUnique({ where: { id } });
  if (!c) throw notFound('Customer');
  if (c.deletedAt) return res.json({ ok: true });
  await prisma.$transaction(async (tx) => {
    await tx.customer.update({ where: { id }, data: { deletedAt: new Date() } });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Customer', entityId: id, customerId: id, action: 'DELETE', oldValue: `${c.code} ${c.name}` });
  });
  res.json({ ok: true });
});

customersRouter.post('/:id/restore', requireAdmin, async (req, res) => {
  const id = idParam(req);
  const c = await prisma.customer.findUnique({ where: { id } });
  if (!c) throw notFound('Customer');
  await prisma.$transaction(async (tx) => {
    await tx.customer.update({ where: { id }, data: { deletedAt: null } });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Customer', entityId: id, customerId: id, action: 'RESTORE', newValue: `${c.code} ${c.name}` });
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- stage change

const stageChangeSchema = z.object({
  toStageId: z.number().int().positive(),
  changeDate: zDate,
  note: z.string().trim().max(2000),
  reason: zTextOpt(2000),
  restartDate: zDateOpt,
  overrideReason: zTextOpt(2000),
  confirmSkip: z.boolean().optional(),
  dateUpdates: z.object(dateFieldsSchema).partial().optional(),
  dryRun: z.boolean().optional(),
});

customersRouter.post('/:id/stage', requireEditor, async (req, res) => {
  const id = idParam(req);
  const before = await assertCanEditCustomer(req, id);
  // Validate shape loosely first so the rules can report every missing field at once.
  const raw = parse(stageChangeSchema.partial({ changeDate: true, note: true }), req.body);
  const user = req.user!;
  const stages = await loadStages();
  const today = todayIST();
  const dateUpdates = Object.fromEntries(Object.entries(raw.dateUpdates ?? {}).filter(([, v]) => v !== undefined)) as Partial<Record<DateFieldName, string | null>>;
  const check = checkStageChange(stages, before.stageId, customerDates(before), { ...raw, dateUpdates }, user.role, today);
  if (raw.dryRun || !check.ok) {
    return res.status(raw.dryRun ? 200 : 422).json({
      ok: check.ok,
      errors: check.errors,
      warnings: check.warnings,
      needsSkipConfirmation: check.needsSkipConfirmation,
      isBackward: check.isBackward,
      error: check.ok ? undefined : check.errors[0] ?? (check.needsSkipConfirmation ? 'Confirm that you want to skip a stage' : 'Invalid change'),
    });
  }
  const from = stages.find((s) => s.id === before.stageId)!;
  const to = stages.find((s) => s.id === raw.toStageId)!;
  const reasonParts = [raw.reason, check.isOverride ? `Override: ${raw.overrideReason}` : null].filter(Boolean);

  await prisma.$transaction(async (tx) => {
    const data: Prisma.CustomerUncheckedUpdateInput = { stageId: to.id };
    for (const [k, v] of Object.entries(dateUpdates)) (data as Record<string, unknown>)[k] = fromDateStr(v ?? null);
    if (to.kind === 'ON_HOLD') {
      data.onHoldReason = raw.reason ?? null;
      data.restartDate = fromDateStr(raw.restartDate ?? null);
    } else if (from.kind === 'ON_HOLD') {
      data.onHoldReason = null;
      data.restartDate = null;
    }
    if (to.kind === 'DROPPED') data.droppedReason = raw.reason ?? null;
    else if (from.kind === 'DROPPED') data.droppedReason = null;
    // Leaving the stage resets a manual percent override (it belonged to the old stage).
    data.progressOverride = null;
    data.progressOverrideReason = null;

    const after = await tx.customer.update({ where: { id }, data });
    await tx.stageHistory.create({
      data: {
        customerId: id,
        fromStageId: from.id,
        toStageId: to.id,
        changeDate: fromDateStr(raw.changeDate!)!,
        note: raw.note!,
        reason: reasonParts.length ? reasonParts.join(' | ') : null,
        isBackward: check.isBackward,
        isOverride: check.isOverride,
        changedById: user.id,
      },
    });
    await audit(tx, { userId: user.id }, { entityType: 'Customer', entityId: id, customerId: id, action: 'STAGE_CHANGE', field: 'stage', oldValue: from.name, newValue: to.name });
    await auditDiff(
      tx,
      { userId: user.id },
      'Customer',
      id,
      id,
      before as unknown as Record<string, unknown>,
      after as unknown as Record<string, unknown>,
      Object.keys(data).filter((k) => k !== 'stageId'),
    );
    await notifyStageChange(tx, id, before.name, from.name, to.name, user.id, raw.note!);
  });
  const ctx = await viewerCtx(user);
  const full = await prisma.customer.findUniqueOrThrow({ where: { id }, include: customerListInclude });
  res.json({ ok: true, warnings: check.warnings, customer: serializeCustomer(full, ctx) });
});

customersRouter.get('/:id/history', async (req, res) => {
  const id = idParam(req);
  const rows = await prisma.stageHistory.findMany({
    where: { customerId: id },
    orderBy: [{ changeDate: 'asc' }, { id: 'asc' }],
    include: {
      fromStage: { select: { id: true, name: true } },
      toStage: { select: { id: true, name: true } },
      changedBy: { select: { id: true, name: true } },
    },
  });
  res.json(rows.map((r) => ({ ...r, changeDate: toDateStr(r.changeDate) })));
});

// ---------------------------------------------------------------- modules / contacts / members / follow

customersRouter.put('/:id/modules', requireEditor, async (req, res) => {
  const id = idParam(req);
  await assertCanEditCustomer(req, id);
  const body = parse(
    z.array(z.object({ moduleId: z.number().int().positive(), status: z.enum(['NOT_STARTED', 'IN_PROGRESS', 'UAT', 'LIVE']), notes: zTextOpt(1000) })).max(100),
    req.body,
  );
  const user = req.user!;
  await prisma.$transaction(async (tx) => {
    const existing = await tx.customerModule.findMany({ where: { customerId: id }, include: { module: true } });
    const modules = await tx.module.findMany({ where: { id: { in: body.map((b) => b.moduleId) } } });
    if (modules.length !== new Set(body.map((b) => b.moduleId)).size) throw badRequest('Unknown module');
    const name = (mid: number) => modules.find((m) => m.id === mid)?.name ?? existing.find((e) => e.moduleId === mid)?.module.name ?? String(mid);
    for (const e of existing) {
      if (!body.some((b) => b.moduleId === e.moduleId)) {
        await tx.customerModule.delete({ where: { customerId_moduleId: { customerId: id, moduleId: e.moduleId } } });
        await audit(tx, { userId: user.id }, { entityType: 'CustomerModule', entityId: `${id}:${e.moduleId}`, customerId: id, action: 'DELETE', field: name(e.moduleId), oldValue: e.status });
      }
    }
    for (const b of body) {
      const e = existing.find((x) => x.moduleId === b.moduleId);
      if (!e) {
        await tx.customerModule.create({ data: { customerId: id, moduleId: b.moduleId, status: b.status, notes: b.notes ?? null } });
        await audit(tx, { userId: user.id }, { entityType: 'CustomerModule', entityId: `${id}:${b.moduleId}`, customerId: id, action: 'CREATE', field: name(b.moduleId), newValue: b.status });
      } else if (e.status !== b.status || (e.notes ?? null) !== (b.notes ?? null)) {
        await tx.customerModule.update({ where: { customerId_moduleId: { customerId: id, moduleId: b.moduleId } }, data: { status: b.status, notes: b.notes ?? null } });
        if (e.status !== b.status) await audit(tx, { userId: user.id }, { entityType: 'CustomerModule', entityId: `${id}:${b.moduleId}`, customerId: id, action: 'UPDATE', field: name(b.moduleId), oldValue: e.status, newValue: b.status });
        if ((e.notes ?? null) !== (b.notes ?? null)) await audit(tx, { userId: user.id }, { entityType: 'CustomerModule', entityId: `${id}:${b.moduleId}`, customerId: id, action: 'UPDATE', field: `${name(b.moduleId)} notes`, oldValue: e.notes, newValue: b.notes });
      }
    }
  });
  const rows = await prisma.customerModule.findMany({ where: { customerId: id }, include: { module: true }, orderBy: { module: { sortOrder: 'asc' } } });
  res.json(rows);
});

customersRouter.get('/:id/modules', async (req, res) => {
  const id = idParam(req);
  res.json(await prisma.customerModule.findMany({ where: { customerId: id }, include: { module: true }, orderBy: { module: { sortOrder: 'asc' } } }));
});

const contactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: zTextOpt(120),
  phone: zTextOpt(60),
  email: z.union([z.string().trim().email(), z.literal(''), z.null()]).optional().transform((v) => (v ? v : null)),
  isSponsor: z.boolean().optional(),
  isPrimary: z.boolean().optional(),
});

customersRouter.post('/:id/contacts', requireEditor, async (req, res) => {
  const id = idParam(req);
  await assertCanEditCustomer(req, id);
  const body = parse(contactSchema, req.body);
  const c = await prisma.$transaction(async (tx) => {
    if (body.isPrimary) await tx.customerContact.updateMany({ where: { customerId: id }, data: { isPrimary: false } });
    const row = await tx.customerContact.create({ data: { ...body, customerId: id, role: body.role ?? null, phone: body.phone ?? null } });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Contact', entityId: row.id, customerId: id, action: 'CREATE', newValue: row.name });
    return row;
  });
  res.status(201).json(c);
});

customersRouter.patch('/:id/contacts/:contactId', requireEditor, async (req, res) => {
  const id = idParam(req);
  const contactId = idParam(req, 'contactId');
  await assertCanEditCustomer(req, id);
  const body = parse(contactSchema.partial(), req.body);
  const before = await prisma.customerContact.findFirst({ where: { id: contactId, customerId: id } });
  if (!before) throw notFound('Contact');
  const c = await prisma.$transaction(async (tx) => {
    if (body.isPrimary) await tx.customerContact.updateMany({ where: { customerId: id }, data: { isPrimary: false } });
    const after = await tx.customerContact.update({ where: { id: contactId }, data: body });
    await auditDiff(tx, { userId: req.user!.id }, 'Contact', contactId, id, before, after, Object.keys(body));
    return after;
  });
  res.json(c);
});

customersRouter.delete('/:id/contacts/:contactId', requireEditor, async (req, res) => {
  const id = idParam(req);
  const contactId = idParam(req, 'contactId');
  await assertCanEditCustomer(req, id);
  const before = await prisma.customerContact.findFirst({ where: { id: contactId, customerId: id } });
  if (!before) throw notFound('Contact');
  await prisma.$transaction(async (tx) => {
    await tx.customerContact.delete({ where: { id: contactId } });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Contact', entityId: contactId, customerId: id, action: 'DELETE', oldValue: before.name });
  });
  res.json({ ok: true });
});

customersRouter.put('/:id/members', requireEditor, async (req, res) => {
  const id = idParam(req);
  await assertCanEditCustomer(req, id);
  const body = parse(z.array(z.object({ userId: z.number().int().positive(), roleLabel: zTextOpt(80) })).max(100), req.body);
  await assertUsersExist(body.map((b) => b.userId));
  const user = req.user!;
  // An Editor must not remove their own access by accident.
  if (user.role === 'EDITOR') {
    const c = await prisma.customer.findUniqueOrThrow({ where: { id } });
    const stillHasAccess = [c.internalOwnerId, c.salesOwnerId, c.nextActionOwnerId].includes(user.id) || body.some((b) => b.userId === user.id);
    if (!stillHasAccess) throw badRequest('You cannot remove yourself from the team; ask the owner or an Admin');
  }
  await prisma.$transaction(async (tx) => {
    const old = await tx.customerMember.findMany({ where: { customerId: id }, include: { user: { select: { name: true } } } });
    await tx.customerMember.deleteMany({ where: { customerId: id } });
    await tx.customerMember.createMany({ data: body.map((b) => ({ customerId: id, userId: b.userId, roleLabel: b.roleLabel ?? null })) });
    const users = await tx.user.findMany({ where: { id: { in: body.map((b) => b.userId) } }, select: { id: true, name: true } });
    const o = old.map((m) => m.user.name).sort().join(', ');
    const n = users.map((u) => u.name).sort().join(', ');
    if (o !== n) await audit(tx, { userId: user.id }, { entityType: 'Customer', entityId: id, customerId: id, action: 'UPDATE', field: 'team members', oldValue: o, newValue: n });
  });
  res.json({ ok: true });
});

customersRouter.post('/:id/follow', async (req, res) => {
  const id = idParam(req);
  const c = await prisma.customer.findFirst({ where: { id, deletedAt: null } });
  if (!c) throw notFound('Customer');
  await prisma.customerFollower.upsert({
    where: { customerId_userId: { customerId: id, userId: req.user!.id } },
    create: { customerId: id, userId: req.user!.id },
    update: {},
  });
  res.json({ following: true });
});

customersRouter.delete('/:id/follow', async (req, res) => {
  const id = idParam(req);
  await prisma.customerFollower.deleteMany({ where: { customerId: id, userId: req.user!.id } });
  res.json({ following: false });
});

// ---------------------------------------------------------------- logo

const LOGO_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, path.extname(file.originalname).toLowerCase() in LOGO_TYPES),
});

customersRouter.post('/:id/logo', requireEditor, logoUpload.single('file'), async (req, res) => {
  const id = idParam(req);
  const before = await assertCanEditCustomer(req, id);
  if (!req.file) throw badRequest('Upload a PNG, JPG, WEBP or GIF image up to 2 MB');
  const ext = path.extname(req.file.originalname).toLowerCase();
  const rel = path.join('logos', `${id}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  const abs = path.join(config.uploadDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, req.file.buffer);
  await prisma.$transaction(async (tx) => {
    await tx.customer.update({ where: { id }, data: { logoPath: rel } });
    await audit(tx, { userId: req.user!.id }, { entityType: 'Customer', entityId: id, customerId: id, action: 'UPDATE', field: 'logo', oldValue: before.logoPath ? 'logo' : null, newValue: req.file!.originalname });
  });
  res.json({ ok: true });
});

customersRouter.get('/:id/logo', async (req, res) => {
  const id = idParam(req);
  const c = await prisma.customer.findUnique({ where: { id }, select: { logoPath: true } });
  if (!c?.logoPath) throw notFound('Logo');
  const abs = path.resolve(config.uploadDir, c.logoPath);
  if (!abs.startsWith(config.uploadDir) || !fs.existsSync(abs)) throw notFound('Logo');
  res.setHeader('Content-Type', LOGO_TYPES[path.extname(abs).toLowerCase()] ?? 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, max-age=300');
  fs.createReadStream(abs).pipe(res);
});

// ---------------------------------------------------------------- activity (audit trail for one customer)

customersRouter.get('/:id/activity', async (req, res) => {
  const id = idParam(req);
  const take = Math.min(Number(qStr(req.query.limit) ?? 200), 1000);
  const rows = await prisma.auditLog.findMany({
    where: { customerId: id },
    orderBy: { id: 'desc' },
    take,
    include: { user: { select: { id: true, name: true } } },
  });
  res.json(rows);
});
