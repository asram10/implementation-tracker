import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { toDateStr, todayIST, diffDays, type DateStr } from '../lib/dates.js';
import {
  DATE_FIELDS,
  canEditCustomer,
  computeDaysInStage,
  computeProgress,
  computeRag,
  type CustomerDates,
  type DateFieldName,
  type RagValue,
  type RoleName,
  type StageRule,
} from '../lib/rules.js';
import { getNumberSetting } from '../lib/settings.js';
import { qList, qStr } from '../lib/http.js';

export async function loadStages(db: Tx = prisma): Promise<(StageRule & { color: string; entryCriteria: string; exitCriteria: string; active: boolean })[]> {
  const rows = await db.stage.findMany({ orderBy: { sortOrder: 'asc' } });
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    kind: s.kind,
    sortOrder: s.sortOrder,
    progressPercent: s.progressPercent,
    targetDateField: s.targetDateField as DateFieldName | null,
    daysFromField: s.daysFromField as DateFieldName | null,
    entryDateField: s.entryDateField as DateFieldName | null,
    requiredDateField: s.requiredDateField as DateFieldName | null,
    adminCanOverride: s.adminCanOverride,
    color: s.color,
    entryCriteria: s.entryCriteria,
    exitCriteria: s.exitCriteria,
    active: s.active,
  }));
}

export const customerListInclude = {
  stage: true,
  internalOwner: { select: { id: true, name: true } },
  salesOwner: { select: { id: true, name: true } },
  nextActionOwner: { select: { id: true, name: true } },
  locations: true,
  members: { select: { userId: true } },
  modules: { include: { module: { select: { id: true, name: true, sortOrder: true } } } },
  statusUpdates: {
    where: { deletedAt: null },
    orderBy: [{ updateDate: 'desc' }, { id: 'desc' }],
    take: 1,
    include: { author: { select: { id: true, name: true } } },
  },
} satisfies Prisma.CustomerInclude;

type CustomerRow = Prisma.CustomerGetPayload<{ include: typeof customerListInclude }>;

export function customerDates(c: Pick<CustomerRow, DateFieldName | 'nextActionDue'>): CustomerDates {
  const out: CustomerDates = {};
  for (const f of DATE_FIELDS) out[f] = toDateStr(c[f]);
  out.nextActionDue = toDateStr(c.nextActionDue);
  return out;
}

export interface ViewerCtx {
  user: { id: number; role: RoleName };
  stages: StageRule[];
  today: DateStr;
  warnDays: number;
}

export async function viewerCtx(user: { id: number; role: RoleName }): Promise<ViewerCtx> {
  return { user, stages: await loadStages(), today: todayIST(), warnDays: await getNumberSetting('warnDays') };
}

export function serializeCustomer(c: CustomerRow, ctx: ViewerCtx) {
  const stage = ctx.stages.find((s) => s.id === c.stageId)!;
  const dates = customerDates(c);
  const rag = computeRag(stage, dates, ctx.today, ctx.warnDays);
  const latest = c.statusUpdates[0];
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    hasLogo: !!c.logoPath,
    segment: c.segment,
    stage: { id: c.stage.id, name: c.stage.name, kind: c.stage.kind, color: c.stage.color, sortOrder: c.stage.sortOrder },
    rag: rag.rag,
    ragReasons: rag.reasons,
    stageTargetDate: rag.stageTargetDate,
    daysInStage: computeDaysInStage(stage, dates, ctx.today),
    progress: computeProgress(stage, c.progressOverride),
    progressOverride: c.progressOverride,
    progressOverrideReason: c.progressOverrideReason,
    internalOwner: c.internalOwner,
    salesOwner: c.salesOwner,
    nextAction: c.nextAction,
    nextActionOwner: c.nextActionOwner,
    nextActionOwnerText: c.nextActionOwnerText,
    nextActionDue: dates.nextActionDue ?? null,
    nextActionOverdue: !!dates.nextActionDue && dates.nextActionDue < ctx.today,
    ...(Object.fromEntries(DATE_FIELDS.map((f) => [f, dates[f] ?? null])) as Record<DateFieldName, DateStr | null>),
    locations: c.locations.map((l) => ({ id: l.id, plantName: l.plantName, city: l.city, state: l.state })),
    location: c.locations.map((l) => (l.state ? `${l.city}, ${l.state}` : l.city)).join('; '),
    modules: c.modules
      .sort((a, b) => a.module.sortOrder - b.module.sortOrder)
      .map((m) => ({ id: m.module.id, name: m.module.name, status: m.status })),
    dealValue: c.dealValue === null ? null : Number(c.dealValue),
    currency: c.currency,
    poNumber: c.poNumber,
    poDate: toDateStr(c.poDate),
    remarks: c.remarks,
    onHoldReason: c.onHoldReason,
    restartDate: toDateStr(c.restartDate),
    droppedReason: c.droppedReason,
    latestUpdate: latest
      ? { id: latest.id, date: toDateStr(latest.updateDate), rag: latest.rag, summary: latest.summary, nextSteps: latest.nextSteps, author: latest.author }
      : null,
    deletedAt: c.deletedAt,
    updatedAt: c.updatedAt,
    canEdit:
      !c.deletedAt &&
      canEditCustomer(ctx.user, {
        internalOwnerId: c.internalOwnerId,
        salesOwnerId: c.salesOwnerId,
        nextActionOwnerId: c.nextActionOwnerId,
        memberIds: c.members.map((m) => m.userId),
      }),
  };
}
export type CustomerSummary = ReturnType<typeof serializeCustomer>;

// ---------------------------------------------------------------- filtering (shared by list, dashboard, export, timeline, reports)

export interface CustomerFilters {
  q?: string;
  stageIds: number[];
  rags: RagValue[];
  ownerIds: number[];
  states: string[];
  cities: string[];
  moduleIds: number[];
  segments: string[];
  dateField?: DateFieldName | 'nextActionDue';
  dateFrom?: string;
  dateTo?: string;
  deleted: 'exclude' | 'include' | 'only';
  /** Next-action buckets used by the dashboard tiles. */
  action?: 'overdue' | 'dueSoon';
  sort?: string;
  dir: 'asc' | 'desc';
}

export function parseFilters(query: Record<string, unknown>, user: { id: number; role: RoleName }): CustomerFilters {
  const owner = qList(query.owner).map((o) => (o === 'me' ? user.id : Number(o))).filter(Number.isFinite);
  const df = qStr(query.dateField);
  const deleted = qStr(query.deleted);
  return {
    q: qStr(query.q)?.toLowerCase(),
    stageIds: qList(query.stage).map(Number).filter(Number.isFinite),
    rags: qList(query.rag).map((r) => r.toUpperCase()).filter((r): r is RagValue => ['GREEN', 'AMBER', 'RED', 'DONE', 'CLOSED'].includes(r)),
    ownerIds: owner,
    states: qList(query.state).map((s) => s.toLowerCase()),
    cities: qList(query.city).map((s) => s.toLowerCase()),
    moduleIds: qList(query.module).map(Number).filter(Number.isFinite),
    segments: qList(query.segment).map((s) => s.toLowerCase()),
    dateField: df && ([...DATE_FIELDS, 'nextActionDue'] as string[]).includes(df) ? (df as DateFieldName) : undefined,
    dateFrom: qStr(query.dateFrom),
    dateTo: qStr(query.dateTo),
    // Only Admins can see deleted customers.
    deleted: user.role === 'ADMIN' && (deleted === 'include' || deleted === 'only') ? deleted : 'exclude',
    action: qStr(query.action) === 'overdue' ? 'overdue' : qStr(query.action) === 'dueSoon' ? 'dueSoon' : undefined,
    sort: qStr(query.sort),
    dir: qStr(query.dir) === 'desc' ? 'desc' : 'asc',
  };
}

export async function queryCustomers(filters: CustomerFilters, ctx: ViewerCtx): Promise<CustomerSummary[]> {
  const where: Prisma.CustomerWhereInput =
    filters.deleted === 'exclude' ? { deletedAt: null } : filters.deleted === 'only' ? { deletedAt: { not: null } } : {};
  const rows = await prisma.customer.findMany({ where, include: customerListInclude, orderBy: { name: 'asc' } });
  let list = rows.map((r) => serializeCustomer(r, ctx));
  list = list.filter((c) => matches(c, filters));
  if (filters.action) {
    const b = nextActionBuckets(list, ctx.today, await getNumberSetting('dueSoonDays'));
    const keep = new Set((filters.action === 'overdue' ? b.overdue : b.dueSoon).map((c) => c.id));
    list = list.filter((c) => keep.has(c.id));
  }
  return sortCustomers(list, filters.sort, filters.dir);
}

function matches(c: CustomerSummary, f: CustomerFilters): boolean {
  if (f.q) {
    const hay = `${c.name} ${c.code}`.toLowerCase();
    if (!hay.includes(f.q)) return false;
  }
  if (f.stageIds.length && !f.stageIds.includes(c.stage.id)) return false;
  if (f.rags.length && !f.rags.includes(c.rag)) return false;
  if (f.ownerIds.length) {
    const ids = [c.internalOwner?.id, c.salesOwner?.id, c.nextActionOwner?.id];
    if (!f.ownerIds.some((o) => ids.includes(o))) return false;
  }
  if (f.states.length && !c.locations.some((l) => l.state && f.states.includes(l.state.toLowerCase()))) return false;
  if (f.cities.length && !c.locations.some((l) => f.cities.includes(l.city.toLowerCase()))) return false;
  if (f.moduleIds.length && !c.modules.some((m) => f.moduleIds.includes(m.id))) return false;
  if (f.segments.length && !(c.segment && f.segments.includes(c.segment.toLowerCase()))) return false;
  if (f.dateField && (f.dateFrom || f.dateTo)) {
    const v = (c as unknown as Record<string, string | null>)[f.dateField];
    if (!v) return false;
    if (f.dateFrom && v < f.dateFrom) return false;
    if (f.dateTo && v > f.dateTo) return false;
  }
  return true;
}

const RAG_ORDER: Record<RagValue, number> = { RED: 0, AMBER: 1, GREEN: 2, DONE: 3, CLOSED: 4 };

export function sortCustomers(list: CustomerSummary[], sort: string | undefined, dir: 'asc' | 'desc') {
  const key = sort ?? 'name';
  const val = (c: CustomerSummary): string | number | null => {
    switch (key) {
      case 'stage':
        return c.stage.sortOrder;
      case 'rag':
        return RAG_ORDER[c.rag];
      case 'internalOwner':
        return c.internalOwner?.name?.toLowerCase() ?? null;
      case 'salesOwner':
        return c.salesOwner?.name?.toLowerCase() ?? null;
      case 'nextActionOwner':
        return (c.nextActionOwner?.name ?? c.nextActionOwnerText)?.toLowerCase() ?? null;
      case 'location':
        return c.location.toLowerCase() || null;
      default: {
        const v = (c as unknown as Record<string, unknown>)[key];
        if (v === null || v === undefined) return null;
        return typeof v === 'number' ? v : String(v).toLowerCase();
      }
    }
  };
  const mult = dir === 'desc' ? -1 : 1;
  return [...list].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x === y) return a.name.localeCompare(b.name);
    if (x === null) return 1; // blanks last
    if (y === null) return -1;
    return (x < y ? -1 : 1) * mult;
  });
}

export function nextActionBuckets(list: CustomerSummary[], today: DateStr, dueSoonDays: number) {
  const open = list.filter((c) => c.nextActionDue && (c.stage.kind === 'ACTIVE' || c.stage.kind === 'ON_HOLD'));
  return {
    overdue: open.filter((c) => c.nextActionDue! < today),
    dueSoon: open.filter((c) => c.nextActionDue! >= today && diffDays(today, c.nextActionDue!) <= dueSoonDays),
  };
}
