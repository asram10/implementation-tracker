import type { ModuleStatus, Rag } from './types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** DD-MMM-YYYY (brief, Section 7). Accepts YYYY-MM-DD or ISO timestamps (shown in IST). */
export function fmtDate(s: string | null | undefined): string {
  if (!s) return '';
  const day = s.length > 10 ? toIST(s).slice(0, 10) : s;
  const [y, m, d] = day.split('-');
  return `${d}-${MONTHS[Number(m) - 1]}-${y}`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = toIST(iso);
  return `${fmtDate(t.slice(0, 10))} ${t.slice(11, 16)}`;
}

function toIST(iso: string) {
  return new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString();
}

export function todayIST(): string {
  return toIST(new Date().toISOString()).slice(0, 10);
}

export function addDays(d: string, n: number) {
  return new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

export function diffDays(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

export function fmtMoney(v: number | null | undefined, currency = 'INR') {
  if (v === null || v === undefined) return '';
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(v);
  } catch {
    return `${currency} ${v.toLocaleString('en-IN')}`;
  }
}

export function fmtBytes(n: number | null | undefined) {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const RAG_LABEL: Record<Rag, string> = { GREEN: 'Green', AMBER: 'Amber', RED: 'Red', DONE: 'Done', CLOSED: 'Closed' };
export const MODULE_STATUS_LABEL: Record<ModuleStatus, string> = { NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', UAT: 'UAT', LIVE: 'Live' };
export const ROLE_LABEL = { VIEWER: 'Viewer', EDITOR: 'Editor', ADMIN: 'Admin' } as const;
export const titleCase = (s: string) => s.toLowerCase().replace(/(^|_)(\w)/g, (_m, sep, c) => (sep ? ' ' : '') + c.toUpperCase());
