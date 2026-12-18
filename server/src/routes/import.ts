import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { hashPassword, requireAdmin, tempPassword } from '../lib/auth.js';
import { audit, auditDiff } from '../lib/audit.js';
import { badRequest, idParam, notFound, parse } from '../lib/http.js';
import { fromDateStr, todayIST, toDateStr } from '../lib/dates.js';
import { DATE_FIELDS } from '../lib/rules.js';
import { buildTemplate, parseWorkbook, type ImportPreview } from '../services/excelImport.js';
import { loadStages } from '../services/customers.js';

export const importRouter = Router();
importRouter.use(requireAdmin);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

importRouter.get('/template', async (_req, res) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="Customer_Implementation_Tracker_Import_Template.xlsx"');
  res.send(await buildTemplate());
});

importRouter.post('/preview', upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose an .xlsx file to upload');
  if (!/\.xlsx$/i.test(req.file.originalname)) throw badRequest('Only .xlsx files can be imported. In Excel use File > Save As > Excel Workbook.');
  let preview: ImportPreview;
  try {
    preview = await parseWorkbook(req.file.buffer, req.file.originalname);
  } catch (e) {
    throw badRequest((e as Error).message);
  }
  const job = await prisma.importJob.create({
    data: { userId: req.user!.id, fileName: req.file.originalname, status: 'PREVIEW', preview: preview as unknown as Prisma.InputJsonValue },
  });
  await audit(prisma, { userId: req.user!.id }, { entityType: 'ImportJob', entityId: job.id, action: 'IMPORT_PREVIEW', newValue: `${req.file.originalname}: ${preview.summary.rows} rows` });
  res.status(201).json({ jobId: job.id, ...preview });
});

importRouter.get('/jobs', async (_req, res) => {
  const jobs = await prisma.importJob.findMany({
    orderBy: { id: 'desc' },
    take: 100,
    select: { id: true, fileName: true, status: true, result: true, createdAt: true, completedAt: true, user: { select: { name: true } } },
  });
  res.json(jobs);
});

importRouter.get('/jobs/:id', async (req, res) => {
  const job = await prisma.importJob.findUnique({ where: { id: idParam(req) }, include: { user: { select: { name: true } } } });
  if (!job) throw notFound('Import');
  res.json(job);
});

importRouter.post('/jobs/:id/cancel', async (req, res) => {
  const id = idParam(req);
  await prisma.importJob.updateMany({ where: { id, status: 'PREVIEW' }, data: { status: 'CANCELLED', completedAt: new Date() } });
  res.json({ ok: true });
});

const mapValue = z.union([z.number().int().positive(), z.literal('create'), z.null()]);
const confirmSchema = z.object({
  updateExisting: z.boolean().default(false),
  importHistory: z.boolean().default(true),
  applyRules: z.boolean().default(false),
  userMap: z.record(z.string(), mapValue).default({}),
  moduleMap: z.record(z.string(), mapValue).default({}),
});

function usernameFrom(name: string, taken: Set<string>) {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 30) || 'user';
  let u = base.length >= 3 ? base : `${base}.user`;
  let i = 2;
  while (taken.has(u)) u = `${base}${i++}`;
  taken.add(u);
  return u;
}

importRouter.post('/jobs/:id/confirm', async (req, res) => {
  const id = idParam(req);
  const opts = parse(confirmSchema, req.body ?? {});
  const job = await prisma.importJob.findUnique({ where: { id } });
  if (!job) throw notFound('Import');
  if (job.status !== 'PREVIEW') throw badRequest(`This import is already ${job.status.toLowerCase()}. Upload the file again.`);
  const preview = job.preview as unknown as ImportPreview;
  const actor = { userId: req.user!.id };
  const today = todayIST();
  const stages = await loadStages();

  const result = {
    created: 0,
    updated: 0,
    skipped: 0,
    errors: [] as { row: number; message: string }[],
    skippedRows: [] as { row: number; reason: string }[],
    historyImported: 0,
    historySkipped: 0,
    usersCreated: [] as { name: string; username: string; temporaryPassword?: string }[],
    modulesCreated: [] as string[],
    rulesApplied: false,
  };

  // 1. Users and modules chosen as "create"
  const userIdByName = new Map<string, number | null>();
  const taken = new Set((await prisma.user.findMany({ select: { username: true } })).map((u) => u.username.toLowerCase()));
  for (const u of preview.users) {
    const choice = u.name in opts.userMap ? opts.userMap[u.name] : u.suggestedUserId;
    if (choice === 'create') {
      const password = tempPassword();
      const username = usernameFrom(u.name, taken);
      const created = await prisma.user.create({ data: { name: u.name, username, role: 'EDITOR', passwordHash: await hashPassword(password), mustChangePassword: true } });
      await audit(prisma, actor, { entityType: 'User', entityId: created.id, action: 'CREATE', newValue: `${username} (EDITOR) via import` });
      result.usersCreated.push({ name: u.name, username, temporaryPassword: password });
      userIdByName.set(u.name, created.id);
    } else userIdByName.set(u.name, choice ?? null);
  }
  const moduleIdByName = new Map<string, number | null>();
  for (const m of preview.modules) {
    const choice = m.name in opts.moduleMap ? opts.moduleMap[m.name] : m.suggestedModuleId;
    if (choice === 'create') {
      const existing = await prisma.module.findFirst({ where: { name: { equals: m.name, mode: 'insensitive' } } });
      const mod = existing ?? (await prisma.module.create({ data: { name: m.name, sortOrder: 100 } }));
      if (!existing) {
        await audit(prisma, actor, { entityType: 'Module', entityId: mod.id, action: 'CREATE', newValue: `${m.name} via import` });
        result.modulesCreated.push(m.name);
      }
      moduleIdByName.set(m.name, mod.id);
    } else moduleIdByName.set(m.name, choice ?? null);
  }

  // 2. Customers
  const existingCodes = (await prisma.customer.findMany({ select: { code: true } })).map((c) => c.code);
  let maxCode = Math.max(0, ...existingCodes.map((c) => Number(/^C(\d+)$/i.exec(c)?.[1] ?? 0)));
  const idByCode = new Map<string, number>();
  const touched = new Set<number>();

  for (const r of preview.tracker) {
    if (r.errors.length) {
      result.errors.push({ row: r.rowNo, message: r.errors.join('; ') });
      continue;
    }
    const code = r.code ?? `C${String(++maxCode).padStart(3, '0')}`;
    const ownerId = r.accountOwner ? (userIdByName.get(r.accountOwner) ?? null) : null;
    const actionOwnerId = r.actionOwner ? (userIdByName.get(r.actionOwner) ?? null) : null;
    const data = {
      code,
      name: r.name!,
      stageId: r.stageId!,
      nextAction: r.nextAction,
      nextActionOwnerId: actionOwnerId,
      nextActionOwnerText: actionOwnerId ? null : r.actionOwner,
      nextActionDue: fromDateStr(r.actionDue),
      internalOwnerId: ownerId,
      remarks: r.remarks,
      ...Object.fromEntries(DATE_FIELDS.map((f) => [f, fromDateStr(r.dates[f] ?? null)])),
    };
    const moduleIds = r.modules.map((m) => moduleIdByName.get(m)).filter((x): x is number => typeof x === 'number');
    const existing = await prisma.customer.findUnique({ where: { code } });
    try {
      if (existing) {
        if (!opts.updateExisting) {
          result.skipped++;
          result.skippedRows.push({ row: r.rowNo, reason: `${code} already exists (update not selected)` });
          idByCode.set(code.toUpperCase(), existing.id);
          continue;
        }
        await prisma.$transaction(async (tx) => {
          // Keep app-only values when the Excel cell is blank for owners.
          const upd: Record<string, unknown> = { ...data, deletedAt: null };
          if (!ownerId) delete upd.internalOwnerId;
          const after = await tx.customer.update({ where: { id: existing.id }, data: upd });
          await auditDiff(tx, actor, 'Customer', existing.id, existing.id, existing, after, Object.keys(upd));
          if (existing.stageId !== r.stageId) {
            await tx.stageHistory.create({
              data: { customerId: existing.id, fromStageId: existing.stageId, toStageId: r.stageId!, changeDate: fromDateStr(today)!, note: `Stage updated by Excel import (${preview.fileName})`, changedById: actor.userId },
            });
          }
          if (r.location) {
            const has = await tx.customerLocation.findFirst({ where: { customerId: existing.id, city: { equals: r.location, mode: 'insensitive' } } });
            if (!has) await tx.customerLocation.create({ data: { customerId: existing.id, city: r.location } });
          }
          if (r.contactPerson) {
            const has = await tx.customerContact.findFirst({ where: { customerId: existing.id, name: { equals: r.contactPerson, mode: 'insensitive' } } });
            if (has) await tx.customerContact.update({ where: { id: has.id }, data: { phone: r.phone ?? has.phone, email: r.email ?? has.email } });
            else await tx.customerContact.create({ data: { customerId: existing.id, name: r.contactPerson, phone: r.phone, email: r.email, isPrimary: true } });
          }
          for (const mid of moduleIds) {
            await tx.customerModule.upsert({ where: { customerId_moduleId: { customerId: existing.id, moduleId: mid } }, create: { customerId: existing.id, moduleId: mid }, update: {} });
          }
          await audit(tx, actor, { entityType: 'Customer', entityId: existing.id, customerId: existing.id, action: 'IMPORT_UPDATE', newValue: `row ${r.rowNo} of ${preview.fileName}` });
        });
        result.updated++;
        idByCode.set(code.toUpperCase(), existing.id);
        touched.add(existing.id);
      } else {
        const c = await prisma.$transaction(async (tx) => {
          const c = await tx.customer.create({
            data: {
              ...(data as Prisma.CustomerUncheckedCreateInput),
              locations: r.location ? { create: [{ city: r.location }] } : undefined,
              contacts: r.contactPerson ? { create: [{ name: r.contactPerson, phone: r.phone, email: r.email, isPrimary: true }] } : undefined,
              modules: moduleIds.length ? { create: [...new Set(moduleIds)].map((moduleId) => ({ moduleId })) } : undefined,
            },
          });
          await audit(tx, actor, { entityType: 'Customer', entityId: c.id, customerId: c.id, action: 'CREATE', newValue: `${code} ${r.name} via import (row ${r.rowNo})` });
          return c;
        });
        result.created++;
        idByCode.set(code.toUpperCase(), c.id);
        touched.add(c.id);
      }
    } catch (e) {
      result.errors.push({ row: r.rowNo, message: (e as Error).message.split('\n').pop() ?? 'Failed' });
    }
  }

  // 3. Stage history (append-only; identical entries are not duplicated on re-import)
  const customersWithHistory = new Set<number>();
  if (opts.importHistory) {
    for (const h of preview.history) {
      if (h.errors.length) {
        result.historySkipped++;
        result.errors.push({ row: h.rowNo, message: `History_: ${h.errors.join('; ')}` });
        continue;
      }
      let cid = idByCode.get(h.code!);
      if (!cid) cid = (await prisma.customer.findFirst({ where: { code: { equals: h.code!, mode: 'insensitive' } } }))?.id;
      if (!cid) {
        result.historySkipped++;
        result.errors.push({ row: h.rowNo, message: `History_: unknown customer ID ${h.code}` });
        continue;
      }
      const date = fromDateStr(h.date)!;
      const dup = await prisma.stageHistory.findFirst({ where: { customerId: cid, changeDate: date, fromStageId: h.fromStageId, toStageId: h.toStageId! } });
      if (dup) {
        result.historySkipped++;
        customersWithHistory.add(cid);
        continue;
      }
      const byId = h.updatedBy ? (userIdByName.get(h.updatedBy) ?? null) : null;
      await prisma.stageHistory.create({
        data: {
          customerId: cid,
          fromStageId: h.fromStageId,
          toStageId: h.toStageId!,
          changeDate: date,
          note: h.comments ?? 'Imported from Excel history',
          changedById: byId,
          changedByText: byId ? null : h.updatedBy,
          isBackward: (() => {
            const f = stages.find((s) => s.id === h.fromStageId);
            const t = stages.find((s) => s.id === h.toStageId);
            return !!f && !!t && f.kind !== 'ON_HOLD' && f.kind !== 'DROPPED' && t.kind !== 'ON_HOLD' && t.kind !== 'DROPPED' && t.sortOrder < f.sortOrder;
          })(),
        },
      });
      customersWithHistory.add(cid);
      result.historyImported++;
    }
  }
  // Every newly imported customer gets a starting history entry, dated from the best date we have.
  for (const cid of touched) {
    const count = await prisma.stageHistory.count({ where: { customerId: cid } });
    if (count) continue;
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: cid } });
    const start = toDateStr(c.discussionStarted) ?? today;
    await prisma.stageHistory.create({
      data: { customerId: cid, fromStageId: null, toStageId: c.stageId, changeDate: fromDateStr(start)!, note: `Imported from ${preview.fileName}`, changedById: actor.userId },
    });
  }

  // 4. Rules sheet -> stage settings (optional)
  if (opts.applyRules) {
    for (const rule of preview.rules) {
      if (!rule.stageId || !rule.differs) continue;
      const before = await prisma.stage.findUniqueOrThrow({ where: { id: rule.stageId } });
      const after = await prisma.stage.update({
        where: { id: rule.stageId },
        data: { progressPercent: rule.progress ?? before.progressPercent, entryCriteria: rule.entryCriteria ?? '', exitCriteria: rule.exitCriteria ?? '' },
      });
      await auditDiff(prisma, actor, 'Stage', rule.stageId, null, before, after, ['progressPercent', 'entryCriteria', 'exitCriteria']);
    }
    if (preview.amberDays !== null) {
      await prisma.setting.upsert({ where: { key: 'warnDays' }, create: { key: 'warnDays', value: String(preview.amberDays) }, update: { value: String(preview.amberDays) } });
    }
    result.rulesApplied = true;
  }

  // Temporary passwords are shown once and never stored in the log.
  const logged = { ...result, usersCreated: result.usersCreated.map(({ name, username }) => ({ name, username })) };
  await prisma.importJob.update({ where: { id }, data: { status: 'COMPLETED', completedAt: new Date(), result: logged as unknown as Prisma.InputJsonValue } });
  await audit(prisma, actor, {
    entityType: 'ImportJob', entityId: id, action: 'IMPORT',
    newValue: `${preview.fileName}: ${result.created} created, ${result.updated} updated, ${result.skipped} skipped, ${result.errors.length} errors`,
  });
  res.json(result);
});
