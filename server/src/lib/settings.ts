import { prisma, type Tx } from '../db.js';

export const SETTING_DEFAULTS = {
  warnDays: '7', // Amber warning window
  ageingThresholdDays: '30', // stage ageing report
  notifyStageChange: 'true',
  notifyActionOverdue: 'true',
  notifyActionDueSoon: 'true',
  notifyMention: 'true',
  dueSoonDays: '7',
} as const;
export type SettingKey = keyof typeof SETTING_DEFAULTS;

export async function getSettings(db: Tx = prisma): Promise<Record<SettingKey, string>> {
  const rows = await db.setting.findMany();
  const out = { ...SETTING_DEFAULTS } as Record<SettingKey, string>;
  for (const r of rows) if (r.key in out) out[r.key as SettingKey] = r.value;
  return out;
}

export async function getNumberSetting(key: SettingKey, db: Tx = prisma): Promise<number> {
  const s = await getSettings(db);
  const n = Number(s[key]);
  return Number.isFinite(n) ? n : Number(SETTING_DEFAULTS[key]);
}

export function boolSetting(v: string) {
  return v === 'true';
}
