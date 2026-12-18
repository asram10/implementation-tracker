import type { Tx } from '../db.js';

export interface AuditCtx {
  userId: number | null;
}

function str(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    // Prisma Decimal
    if (typeof (v as { toFixed?: unknown }).toFixed === 'function') return String(v);
    return JSON.stringify(v);
  }
  return String(v);
}

export async function audit(
  tx: Tx,
  ctx: AuditCtx,
  e: {
    entityType: string;
    entityId: string | number;
    customerId?: number | null;
    action: string;
    field?: string | null;
    oldValue?: unknown;
    newValue?: unknown;
  },
) {
  await tx.auditLog.create({
    data: {
      userId: ctx.userId,
      entityType: e.entityType,
      entityId: String(e.entityId),
      customerId: e.customerId ?? null,
      action: e.action,
      field: e.field ?? null,
      oldValue: str(e.oldValue),
      newValue: str(e.newValue),
    },
  });
}

/** Writes one audit row per changed field. */
export async function auditDiff(
  tx: Tx,
  ctx: AuditCtx,
  entityType: string,
  entityId: string | number,
  customerId: number | null,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields?: string[],
) {
  const keys = fields ?? Object.keys(after);
  // Record people by name, not id, for fields that point at users (e.g. internalOwnerId).
  const userKeys = keys.filter((k) => /ownerId$|ById$/i.test(k));
  const ids = [...new Set(userKeys.flatMap((k) => [before[k], after[k]]).filter((v): v is number => typeof v === 'number'))];
  const names = new Map((ids.length ? await tx.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  const show = (k: string, v: unknown) => (userKeys.includes(k) && typeof v === 'number' ? (names.get(v) ?? String(v)) : str(v));
  const rows = [];
  for (const k of keys) {
    const o = show(k, before[k]);
    const n = show(k, after[k]);
    if (o !== n) {
      rows.push({
        userId: ctx.userId,
        entityType,
        entityId: String(entityId),
        customerId,
        action: 'UPDATE',
        field: k,
        oldValue: o,
        newValue: n,
      });
    }
  }
  if (rows.length) await tx.auditLog.createMany({ data: rows });
  return rows.length;
}
