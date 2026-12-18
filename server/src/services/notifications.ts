import { prisma, type Tx } from '../db.js';
import { boolSetting, getSettings } from '../lib/settings.js';
import { fmtDate, todayIST, toDateStr, diffDays } from '../lib/dates.js';

interface NewNotification {
  type: 'STAGE_CHANGE' | 'ACTION_OVERDUE' | 'ACTION_DUE_SOON' | 'MENTION';
  title: string;
  body?: string | null;
  customerId?: number | null;
  link?: string | null;
  dedupeKey?: string | null;
}

/** Sends one notification to each user (skipping the actor and duplicates). Returns count created. */
export async function notify(db: Tx, userIds: (number | null | undefined)[], n: NewNotification, actorId?: number | null) {
  const ids = [...new Set(userIds.filter((x): x is number => typeof x === 'number' && x !== actorId))];
  if (!ids.length) return 0;
  const active = await db.user.findMany({ where: { id: { in: ids }, active: true }, select: { id: true } });
  const r = await db.notification.createMany({
    data: active.map((u) => ({
      userId: u.id,
      type: n.type,
      title: n.title,
      body: n.body ?? null,
      customerId: n.customerId ?? null,
      link: n.link ?? (n.customerId ? `/customers/${n.customerId}` : null),
      dedupeKey: n.dedupeKey ?? null,
    })),
    skipDuplicates: true, // unique (userId, dedupeKey)
  });
  return r.count;
}

/** People who should hear about a customer: owners, team, followers. */
export async function customerAudience(db: Tx, customerId: number) {
  const c = await db.customer.findUnique({
    where: { id: customerId },
    select: {
      internalOwnerId: true,
      salesOwnerId: true,
      nextActionOwnerId: true,
      members: { select: { userId: true } },
      followers: { select: { userId: true } },
    },
  });
  if (!c) return [];
  return [
    c.internalOwnerId,
    c.salesOwnerId,
    c.nextActionOwnerId,
    ...c.members.map((m) => m.userId),
    ...c.followers.map((f) => f.userId),
  ];
}

export async function notifyStageChange(db: Tx, customerId: number, customerName: string, from: string | null, to: string, actorId: number, note: string) {
  const s = await getSettings(db);
  if (!boolSetting(s.notifyStageChange)) return;
  const audience = await customerAudience(db, customerId);
  await notify(
    db,
    audience,
    { type: 'STAGE_CHANGE', title: `${customerName}: ${from ?? 'New'} → ${to}`, body: note, customerId },
    actorId,
  );
}

/** Finds @username mentions in a comment body. */
export function extractMentions(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(/(^|[^\w@.])@([A-Za-z0-9._-]{2,40})/g)) out.add(m[2].replace(/[._-]+$/, '').toLowerCase());
  return [...out];
}

export async function notifyMentions(db: Tx, body: string, customerId: number, customerName: string, actorId: number, actorName: string) {
  const s = await getSettings(db);
  if (!boolSetting(s.notifyMention)) return 0;
  const names = extractMentions(body);
  if (!names.length) return 0;
  const users = await db.user.findMany({
    where: { username: { in: names, mode: 'insensitive' }, active: true },
    select: { id: true },
  });
  return notify(
    db,
    users.map((u) => u.id),
    {
      type: 'MENTION',
      title: `${actorName} mentioned you on ${customerName}`,
      body: body.length > 200 ? `${body.slice(0, 200)}…` : body,
      customerId,
      link: `/customers/${customerId}?tab=activity`,
    },
    actorId,
  );
}

/** Daily reminders for next actions that are overdue or due soon. Safe to run often (deduplicated). */
export async function generateActionReminders(now = new Date()) {
  const s = await getSettings();
  const today = todayIST(now);
  const dueSoonDays = Number(s.dueSoonDays) || 7;
  const customers = await prisma.customer.findMany({
    where: { deletedAt: null, nextActionDue: { not: null }, stage: { kind: { in: ['ACTIVE', 'ON_HOLD'] } } },
    select: {
      id: true,
      name: true,
      nextAction: true,
      nextActionDue: true,
      nextActionOwnerId: true,
      internalOwnerId: true,
      followers: { select: { userId: true } },
    },
  });
  let created = 0;
  for (const c of customers) {
    const due = toDateStr(c.nextActionDue)!;
    const recipients = [c.nextActionOwnerId, c.internalOwnerId, ...c.followers.map((f) => f.userId)];
    if (due < today && boolSetting(s.notifyActionOverdue)) {
      created += await notify(prisma, recipients, {
        type: 'ACTION_OVERDUE',
        title: `Overdue: ${c.name}`,
        body: `"${c.nextAction ?? 'Next action'}" was due ${fmtDate(due)}`,
        customerId: c.id,
        dedupeKey: `overdue:${c.id}:${due}`,
      });
    } else if (due >= today && diffDays(today, due) <= dueSoonDays && boolSetting(s.notifyActionDueSoon)) {
      created += await notify(prisma, recipients, {
        type: 'ACTION_DUE_SOON',
        title: `Due soon: ${c.name}`,
        body: `"${c.nextAction ?? 'Next action'}" is due ${fmtDate(due)}`,
        customerId: c.id,
        dedupeKey: `duesoon:${c.id}:${due}`,
      });
    }
  }
  return created;
}
