// Calendar-date helpers. All business dates are IST calendar days, carried as 'YYYY-MM-DD' strings.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export type DateStr = string; // YYYY-MM-DD

export function todayIST(now: Date = new Date()): DateStr {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** DB @db.Date values arrive as UTC-midnight Date objects. */
export function toDateStr(d: Date | null | undefined): DateStr | null {
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}

export function fromDateStr(s: DateStr | null | undefined): Date | null {
  if (!s) return null;
  if (!isValidDateStr(s)) throw new Error(`Invalid date: ${s}`);
  return new Date(`${s}T00:00:00.000Z`);
}

export function isValidDateStr(s: unknown): s is DateStr {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Whole days from a to b (b - a). */
export function diffDays(a: DateStr, b: DateStr): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

export function addDays(a: DateStr, n: number): DateStr {
  return new Date(Date.parse(`${a}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** DD-MMM-YYYY, the display format required by the brief. */
export function fmtDate(s: DateStr | null | undefined): string {
  if (!s) return '';
  const [y, m, d] = s.split('-');
  return `${d}-${MONTHS[Number(m) - 1]}-${y}`;
}

/**
 * Parse a date typed by people or read from Excel:
 * Date objects, 2026-12-31, 31-Dec-2026, 31 Dec 2026, 31/12/2026, 31-12-2026, 31.12.2026, Excel serial numbers.
 * Day-first (Indian convention) for numeric forms.
 */
export function parseLooseDate(v: unknown): DateStr | null | 'invalid' {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return 'invalid';
    // exceljs gives dates as UTC midnight; tolerate local-midnight values too.
    const shifted = new Date(v.getTime() + 12 * 60 * 60 * 1000);
    return shifted.toISOString().slice(0, 10);
  }
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return 'invalid';
    const ms = Date.UTC(1899, 11, 30) + Math.round(v) * DAY_MS;
    return new Date(ms).toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  if (!s) return null;
  if (isValidDateStr(s)) return s;
  const iso = /^(\d{4})-(\d{2})-(\d{2})T/.exec(s);
  if (iso) return isValidDateStr(`${iso[1]}-${iso[2]}-${iso[3]}`) ? `${iso[1]}-${iso[2]}-${iso[3]}` : 'invalid';
  let m = /^(\d{1,2})[\s\-/.]([A-Za-z]{3,9})[\s\-/.,]+(\d{2,4})$/.exec(s);
  if (m) {
    const mi = MONTHS.findIndex((x) => x.toLowerCase() === m![2].slice(0, 3).toLowerCase());
    if (mi < 0) return 'invalid';
    return build(Number(m[3]), mi + 1, Number(m[1]));
  }
  m = /^(\d{1,2})[\-/.](\d{1,2})[\-/.](\d{2,4})$/.exec(s);
  if (m) return build(Number(m[3]), Number(m[2]), Number(m[1]));
  return 'invalid';

  function build(y: number, mo: number, d: number): DateStr | 'invalid' {
    if (y < 100) y += 2000;
    const out = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return isValidDateStr(out) ? out : 'invalid';
  }
}
