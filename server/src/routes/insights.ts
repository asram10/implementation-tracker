// Dashboard and reports. Both use queryCustomers() with the same filters as the customer list,
// so totals always agree with the list.
import { Router } from 'express';
import ExcelJS from 'exceljs';
import { prisma } from '../db.js';
import { addDays, diffDays, fmtDate, isValidDateStr, toDateStr, type DateStr } from '../lib/dates.js';
import { badRequest, qStr } from '../lib/http.js';
import { getNumberSetting } from '../lib/settings.js';
import { nextActionBuckets, parseFilters, queryCustomers, viewerCtx, type CustomerSummary } from '../services/customers.js';
import { renderPdf } from '../services/pdf.js';
import { styleHeader } from '../services/columns.js';

export const insightsRouter = Router();

const RAG_LABEL: Record<string, string> = { GREEN: 'Green', AMBER: 'Amber', RED: 'Red', DONE: 'Done', CLOSED: 'Closed' };
const brief = (c: CustomerSummary) => ({
  id: c.id,
  code: c.code,
  name: c.name,
  stage: c.stage,
  rag: c.rag,
  ragReasons: c.ragReasons,
  progress: c.progress,
  location: c.location,
  internalOwner: c.internalOwner,
  nextAction: c.nextAction,
  nextActionOwner: c.nextActionOwner?.name ?? c.nextActionOwnerText ?? null,
  nextActionDue: c.nextActionDue,
  daysInStage: c.daysInStage,
});

/** Average whole days spent in each stage, from the stage history (completed spells only). */
async function avgDaysPerStage(customerIds: number[]) {
  const rows = await prisma.stageHistory.findMany({
    where: { customerId: { in: customerIds } },
    orderBy: [{ customerId: 'asc' }, { changeDate: 'asc' }, { id: 'asc' }],
    select: { customerId: true, toStageId: true, changeDate: true },
  });
  const acc = new Map<number, { total: number; n: number }>();
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i];
    const b = rows[i + 1];
    if (a.customerId !== b.customerId) continue;
    const d = diffDays(toDateStr(a.changeDate)!, toDateStr(b.changeDate)!);
    const e = acc.get(a.toStageId) ?? { total: 0, n: 0 };
    e.total += Math.max(d, 0);
    e.n += 1;
    acc.set(a.toStageId, e);
  }
  return acc;
}

insightsRouter.get('/dashboard', async (req, res) => {
  const ctx = await viewerCtx(req.user!);
  const items = await queryCustomers(parseFilters(req.query, req.user!), ctx);
  const dueSoonDays = await getNumberSetting('dueSoonDays');
  const { overdue, dueSoon } = nextActionBuckets(items, ctx.today, dueSoonDays);
  const spells = await avgDaysPerStage(items.map((c) => c.id));

  const byStage = ctx.stages
    .filter((s) => s.active || items.some((c) => c.stage.id === s.id))
    .map((s) => {
      const inStage = items.filter((c) => c.stage.id === s.id);
      const withDays = inStage.filter((c) => c.daysInStage !== null);
      const spell = spells.get(s.id);
      return {
        stageId: s.id,
        name: s.name,
        kind: s.kind,
        color: (s as { color?: string }).color ?? '#64748b',
        count: inStage.length,
        avgDaysInCurrentStage: withDays.length ? Math.round(withDays.reduce((a, c) => a + c.daysInStage!, 0) / withDays.length) : null,
        avgDaysSpent: spell && spell.n ? Math.round(spell.total / spell.n) : null,
      };
    });

  const byRag = { GREEN: 0, AMBER: 0, RED: 0, DONE: 0, CLOSED: 0 } as Record<string, number>;
  for (const c of items) byRag[c.rag]++;

  // Completions by month, last 12 months including the current one.
  const months: string[] = [];
  const [y, m] = ctx.today.split('-').map(Number);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    months.push(d.toISOString().slice(0, 7));
  }
  const completionsByMonth = months.map((month) => ({
    month,
    count: items.filter((c) => (c.completionActual as string | null)?.startsWith(month)).length,
  }));

  const needsAttention = items
    .filter((c) => c.rag === 'RED' || c.rag === 'AMBER')
    .sort((a, b) => (a.rag === b.rag ? a.name.localeCompare(b.name) : a.rag === 'RED' ? -1 : 1))
    .map(brief);

  res.json({
    today: ctx.today,
    warnDays: ctx.warnDays,
    dueSoonDays,
    total: items.length,
    byStage,
    byRag,
    actionsOverdue: overdue.length,
    actionsDueSoon: dueSoon.length,
    overdueActions: overdue.map(brief),
    dueSoonActions: dueSoon.map(brief),
    completionsByMonth,
    needsAttention,
    customers: items,
  });
});

// ================================================================ reports

type Format = 'json' | 'xlsx' | 'pdf';
const fmt = (q: unknown): Format => (qStr(q) === 'xlsx' ? 'xlsx' : qStr(q) === 'pdf' ? 'pdf' : 'json');

function send(res: import('express').Response, format: Format, name: string, buf: Buffer) {
  res.setHeader('Content-Type', format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.${format}"`);
  res.send(buf);
}

async function sheet(wb: ExcelJS.Workbook, name: string, cols: { header: string; key: string; width?: number; date?: boolean }[], rows: Record<string, unknown>[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 18 }));
  for (const r of rows) {
    const out: Record<string, unknown> = { ...r };
    for (const c of cols) if (c.date && typeof r[c.key] === 'string') out[c.key] = new Date(`${r[c.key]}T00:00:00Z`);
    ws.addRow(out);
  }
  cols.forEach((c, i) => {
    if (c.date) ws.getColumn(i + 1).numFmt = 'dd-mmm-yyyy';
    if ((c.width ?? 18) >= 35) ws.getColumn(i + 1).alignment = { wrapText: true, vertical: 'top' };
  });
  styleHeader(ws);
  return ws;
}

// ---------------------------------------------------------------- weekly status report

insightsRouter.get('/reports/weekly', async (req, res) => {
  const ctx = await viewerCtx(req.user!);
  const weekEnd = qStr(req.query.weekEnding) ?? ctx.today;
  if (!isValidDateStr(weekEnd)) throw badRequest('weekEnding must be a date');
  const weekStart = addDays(weekEnd, -6);
  const customerId = qStr(req.query.customerId) ? Number(qStr(req.query.customerId)) : null;
  let items = await queryCustomers(parseFilters(req.query, req.user!), ctx);
  if (customerId) items = items.filter((c) => c.id === customerId);
  const ids = items.map((c) => c.id);
  const range = { gte: new Date(`${weekStart}T00:00:00Z`), lte: new Date(`${weekEnd}T00:00:00Z`) };
  const [changes, updates, openIssues, tasksNext] = await Promise.all([
    prisma.stageHistory.findMany({
      where: { customerId: { in: ids }, changeDate: range, fromStageId: { not: null } },
      include: { fromStage: true, toStage: true, changedBy: { select: { name: true } }, customer: { select: { name: true } } },
      orderBy: { changeDate: 'asc' },
    }),
    prisma.statusUpdate.findMany({
      where: { customerId: { in: ids }, deletedAt: null, updateDate: range },
      include: { author: { select: { name: true } }, customer: { select: { name: true } } },
      orderBy: { updateDate: 'desc' },
    }),
    prisma.issue.findMany({
      where: { customerId: { in: ids }, deletedAt: null, status: { in: ['OPEN', 'IN_PROGRESS'] } },
      include: { owner: { select: { name: true } }, customer: { select: { name: true } } },
      orderBy: [{ severity: 'desc' }, { dueDate: 'asc' }],
    }),
    prisma.task.findMany({
      where: { customerId: { in: ids }, deletedAt: null, status: { not: 'DONE' }, dueDate: { lte: new Date(`${addDays(weekEnd, 7)}T00:00:00Z`) } },
      include: { owner: { select: { name: true } }, customer: { select: { name: true } } },
      orderBy: { dueDate: 'asc' },
    }),
  ]);
  const byRag = { RED: 0, AMBER: 0, GREEN: 0, DONE: 0, CLOSED: 0 } as Record<string, number>;
  for (const c of items) byRag[c.rag]++;
  const byStage = ctx.stages.map((s) => ({ stage: s.name, count: items.filter((c) => c.stage.id === s.id).length })).filter((s) => s.count);
  const latestFor = (cid: number) => updates.find((u) => u.customerId === cid);

  const data = {
    weekStart,
    weekEnd,
    scope: customerId ? items[0]?.name ?? 'Unknown customer' : 'Portfolio',
    summary: { total: items.length, byRag, byStage },
    customers: items.map((c) => {
      const u = latestFor(c.id);
      return {
        ...brief(c),
        stageName: c.stage.name,
        thisWeekUpdate: u ? { date: toDateStr(u.updateDate), rag: u.rag, summary: u.summary, nextSteps: u.nextSteps, author: u.author.name } : null,
        lastUpdate: c.latestUpdate,
        openIssues: openIssues.filter((i) => i.customerId === c.id).length,
      };
    }),
    stageChanges: changes.map((h) => ({
      date: toDateStr(h.changeDate),
      customer: h.customer.name,
      from: h.fromStage?.name ?? '',
      to: h.toStage.name,
      by: h.changedBy?.name ?? h.changedByText ?? '',
      note: h.note,
    })),
    openIssues: openIssues.map((i) => ({
      customer: i.customer.name, type: i.type, title: i.title, severity: i.severity, owner: i.owner?.name ?? '', dueDate: toDateStr(i.dueDate), status: i.status,
    })),
    tasksDue: tasksNext.map((t) => ({
      customer: t.customer.name, title: t.title, owner: t.owner?.name ?? '', dueDate: toDateStr(t.dueDate), status: t.status, overdue: !!t.dueDate && toDateStr(t.dueDate)! < ctx.today,
    })),
  };

  const format = fmt(req.query.format);
  const fileName = `weekly-status-${customerId ? items[0]?.code ?? 'customer' : 'portfolio'}-${weekEnd}`;
  if (format === 'json') return res.json(data);
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    await sheet(wb, 'Customers', [
      { header: 'ID', key: 'code', width: 8 }, { header: 'Customer', key: 'name', width: 26 }, { header: 'Status', key: 'stageName', width: 20 },
      { header: 'RAG', key: 'rag', width: 9 }, { header: 'Progress %', key: 'progress', width: 10 }, { header: 'Days in stage', key: 'daysInStage', width: 10 },
      { header: 'Next action', key: 'nextAction', width: 35 }, { header: 'Action owner', key: 'nextActionOwner' }, { header: 'Action due', key: 'nextActionDue', date: true, width: 13 },
      { header: 'This week', key: 'update', width: 50 }, { header: 'Open issues', key: 'openIssues', width: 10 },
    ], data.customers.map((c) => ({ ...c, rag: RAG_LABEL[c.rag], update: c.thisWeekUpdate ? `${c.thisWeekUpdate.summary}${c.thisWeekUpdate.nextSteps ? `\nNext: ${c.thisWeekUpdate.nextSteps}` : ''}` : 'No update this week' })));
    await sheet(wb, 'Stage changes', [
      { header: 'Date', key: 'date', date: true, width: 13 }, { header: 'Customer', key: 'customer', width: 26 }, { header: 'From', key: 'from' }, { header: 'To', key: 'to' },
      { header: 'By', key: 'by' }, { header: 'Note', key: 'note', width: 50 },
    ], data.stageChanges);
    await sheet(wb, 'Open issues', [
      { header: 'Customer', key: 'customer', width: 26 }, { header: 'Type', key: 'type', width: 10 }, { header: 'Title', key: 'title', width: 40 }, { header: 'Severity', key: 'severity', width: 10 },
      { header: 'Owner', key: 'owner' }, { header: 'Due', key: 'dueDate', date: true, width: 13 }, { header: 'Status', key: 'status', width: 12 },
    ], data.openIssues);
    await sheet(wb, 'Tasks due', [
      { header: 'Customer', key: 'customer', width: 26 }, { header: 'Task', key: 'title', width: 40 }, { header: 'Owner', key: 'owner' }, { header: 'Due', key: 'dueDate', date: true, width: 13 },
      { header: 'Status', key: 'status', width: 12 }, { header: 'Overdue', key: 'overdueText', width: 9 },
    ], data.tasksDue.map((t) => ({ ...t, overdueText: t.overdue ? 'Yes' : '' })));
    return send(res, 'xlsx', fileName, Buffer.from(await wb.xlsx.writeBuffer()));
  }
  const pdf = await renderPdf(`Weekly Status Report: ${data.scope}`, `Week ${fmtDate(weekStart)} to ${fmtDate(weekEnd)} · Generated ${fmtDate(ctx.today)}`, [
    {
      heading: 'Summary',
      keyValues: [
        ['Customers', String(data.summary.total)],
        ['RAG', `Red ${byRag.RED} · Amber ${byRag.AMBER} · Green ${byRag.GREEN} · Done ${byRag.DONE} · Closed ${byRag.CLOSED}`],
        ['By stage', byStage.map((s) => `${s.stage} ${s.count}`).join(' · ')],
        ['Stage changes this week', String(data.stageChanges.length)],
        ['Open issues / blockers / risks', String(data.openIssues.length)],
      ],
    },
    {
      heading: 'Customers',
      table: {
        columns: [
          { label: 'Customer', width: 16 }, { label: 'Status', width: 12 }, { label: 'RAG', width: 6 }, { label: '%', width: 4, align: 'right' },
          { label: 'Next action (owner, due)', width: 24 }, { label: 'This week', width: 38 },
        ],
        rows: data.customers.map((c) => [
          `${c.name} (${c.code})`, c.stageName, RAG_LABEL[c.rag], c.progress,
          c.nextAction ? `${c.nextAction}${c.nextActionOwner ? ` (${c.nextActionOwner}` : ' ('}${c.nextActionDue ? `, ${fmtDate(c.nextActionDue)})` : ')'}` : '',
          c.thisWeekUpdate ? `${c.thisWeekUpdate.summary}${c.thisWeekUpdate.nextSteps ? ` Next: ${c.thisWeekUpdate.nextSteps}` : ''}` : 'No update this week',
        ]),
      },
    },
    {
      heading: 'Stage changes this week',
      table: {
        columns: [{ label: 'Date', width: 10 }, { label: 'Customer', width: 18 }, { label: 'From → To', width: 22 }, { label: 'By', width: 12 }, { label: 'Note', width: 38 }],
        rows: data.stageChanges.map((h) => [fmtDate(h.date), h.customer, `${h.from} → ${h.to}`, h.by, h.note]),
      },
    },
    {
      heading: 'Open issues, blockers and risks',
      table: {
        columns: [{ label: 'Customer', width: 16 }, { label: 'Type', width: 8 }, { label: 'Title', width: 36 }, { label: 'Severity', width: 9 }, { label: 'Owner', width: 13 }, { label: 'Due', width: 10 }],
        rows: data.openIssues.map((i) => [i.customer, i.type, i.title, i.severity, i.owner, fmtDate(i.dueDate)]),
      },
    },
    {
      heading: 'Tasks overdue or due in the next 7 days',
      table: {
        columns: [{ label: 'Customer', width: 18 }, { label: 'Task', width: 40 }, { label: 'Owner', width: 14 }, { label: 'Due', width: 10 }, { label: 'Status', width: 12 }],
        rows: data.tasksDue.map((t) => [t.customer, t.title, t.owner, `${fmtDate(t.dueDate)}${t.overdue ? ' (overdue)' : ''}`, t.status]),
      },
    },
  ]);
  return send(res, 'pdf', fileName, pdf);
});

// ---------------------------------------------------------------- stage ageing

insightsRouter.get('/reports/ageing', async (req, res) => {
  const ctx = await viewerCtx(req.user!);
  const threshold = qStr(req.query.threshold) ? Number(qStr(req.query.threshold)) : await getNumberSetting('ageingThresholdDays');
  if (!Number.isFinite(threshold) || threshold < 0) throw badRequest('threshold must be a number of days');
  const items = await queryCustomers(parseFilters(req.query, req.user!), ctx);
  const rows = items
    .filter((c) => (c.stage.kind === 'ACTIVE' || c.stage.kind === 'ON_HOLD') && c.daysInStage !== null && c.daysInStage > threshold)
    .sort((a, b) => b.daysInStage! - a.daysInStage!)
    .map((c) => ({ ...brief(c), stageName: c.stage.name, overBy: c.daysInStage! - threshold }));
  const format = fmt(req.query.format);
  const name = `stage-ageing-${ctx.today}`;
  if (format === 'json') return res.json({ threshold, today: ctx.today, rows });
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    await sheet(wb, 'Stage ageing', [
      { header: 'ID', key: 'code', width: 8 }, { header: 'Customer', key: 'name', width: 26 }, { header: 'Status', key: 'stageName', width: 22 },
      { header: 'Days in stage', key: 'daysInStage', width: 12 }, { header: `Over ${threshold} days by`, key: 'overBy', width: 14 },
      { header: 'RAG', key: 'ragLabel', width: 9 }, { header: 'Owner', key: 'ownerName' }, { header: 'Next action', key: 'nextAction', width: 35 },
      { header: 'Action due', key: 'nextActionDue', date: true, width: 13 },
    ], rows.map((r) => ({ ...r, ragLabel: RAG_LABEL[r.rag], ownerName: r.internalOwner?.name ?? '' })));
    return send(res, 'xlsx', name, Buffer.from(await wb.xlsx.writeBuffer()));
  }
  const pdf = await renderPdf('Stage Ageing Report', `Customers in a stage longer than ${threshold} days · ${fmtDate(ctx.today)}`, [
    {
      table: {
        columns: [{ label: 'Customer', width: 20 }, { label: 'Status', width: 16 }, { label: 'Days in stage', width: 9, align: 'right' }, { label: 'Over by', width: 7, align: 'right' }, { label: 'RAG', width: 7 }, { label: 'Owner', width: 13 }, { label: 'Next action', width: 28 }],
        rows: rows.map((r) => [`${r.name} (${r.code})`, r.stageName, r.daysInStage, r.overBy, RAG_LABEL[r.rag], r.internalOwner?.name ?? '', r.nextAction ? `${r.nextAction}${r.nextActionDue ? ` (due ${fmtDate(r.nextActionDue)})` : ''}` : '']),
      },
    },
  ]);
  return send(res, 'pdf', name, pdf);
});

// ---------------------------------------------------------------- planned vs actual variance

const MILESTONES = [
  { key: 'approval', label: 'Approval', planned: 'approvalPlanned', actual: 'approvalActual' },
  { key: 'implStart', label: 'Implementation start', planned: 'implStartPlanned', actual: 'implStartActual' },
  { key: 'completion', label: 'Completion', planned: 'completionPlanned', actual: 'completionActual' },
] as const;

function variance(planned: DateStr | null, actual: DateStr | null, today: DateStr) {
  if (!planned) return { days: null as number | null, status: actual ? 'No plan' : '' };
  if (actual) {
    const d = diffDays(planned, actual);
    return { days: d, status: d > 0 ? `${d} days late` : d < 0 ? `${-d} days early` : 'On time' };
  }
  if (planned < today) {
    const d = diffDays(planned, today);
    return { days: d, status: `Open, ${d} days past plan` };
  }
  return { days: null, status: 'Not due yet' };
}

insightsRouter.get('/reports/variance', async (req, res) => {
  const ctx = await viewerCtx(req.user!);
  const items = await queryCustomers(parseFilters(req.query, req.user!), ctx);
  const rows = items.map((c) => {
    const r: Record<string, unknown> = { id: c.id, code: c.code, name: c.name, stageName: c.stage.name, rag: c.rag };
    for (const m of MILESTONES) {
      const p = (c as unknown as Record<string, DateStr | null>)[m.planned];
      const a = (c as unknown as Record<string, DateStr | null>)[m.actual];
      const v = variance(p, a, ctx.today);
      r[`${m.key}Planned`] = p;
      r[`${m.key}Actual`] = a;
      r[`${m.key}Variance`] = v.days;
      r[`${m.key}Status`] = v.status;
    }
    return r;
  });
  const format = fmt(req.query.format);
  const name = `planned-vs-actual-${ctx.today}`;
  if (format === 'json') return res.json({ today: ctx.today, milestones: MILESTONES, rows });
  if (format === 'xlsx') {
    const cols: { header: string; key: string; width?: number; date?: boolean }[] = [
      { header: 'ID', key: 'code', width: 8 }, { header: 'Customer', key: 'name', width: 26 }, { header: 'Status', key: 'stageName', width: 22 },
    ];
    for (const m of MILESTONES) {
      cols.push(
        { header: `${m.label} planned`, key: `${m.key}Planned`, date: true, width: 13 },
        { header: `${m.label} actual`, key: `${m.key}Actual`, date: true, width: 13 },
        { header: `${m.label} variance (days)`, key: `${m.key}Variance`, width: 12 },
        { header: `${m.label} status`, key: `${m.key}Status`, width: 20 },
      );
    }
    const wb = new ExcelJS.Workbook();
    await sheet(wb, 'Planned vs actual', cols, rows);
    return send(res, 'xlsx', name, Buffer.from(await wb.xlsx.writeBuffer()));
  }
  const pdf = await renderPdf('Planned vs Actual Variance', `Positive days = late · ${fmtDate(ctx.today)}`, [
    {
      table: {
        columns: [
          { label: 'Customer', width: 18 }, { label: 'Status', width: 13 },
          ...MILESTONES.flatMap((m) => [{ label: `${m.label}: plan / actual`, width: 16 }, { label: 'Variance', width: 12 }]),
        ],
        rows: rows.map((r) => [
          `${r.name} (${r.code})`, r.stageName as string,
          ...MILESTONES.flatMap((m) => [
            `${fmtDate(r[`${m.key}Planned`] as string) || '-'} / ${fmtDate(r[`${m.key}Actual`] as string) || '-'}`,
            (r[`${m.key}Status`] as string) || '-',
          ]),
        ]),
      },
    },
  ]);
  return send(res, 'pdf', name, pdf);
});
