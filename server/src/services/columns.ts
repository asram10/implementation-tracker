import ExcelJS from 'exceljs';
import type { CustomerSummary } from './customers.js';
import { fmtDate } from '../lib/dates.js';

const RAG_LABEL: Record<string, string> = { GREEN: 'Green', AMBER: 'Amber', RED: 'Red', DONE: 'Done', CLOSED: 'Closed' };
const MODULE_STATUS: Record<string, string> = { NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', UAT: 'UAT', LIVE: 'Live' };

type Val = string | number | null;
export interface ColumnDef {
  key: string;
  label: string;
  kind?: 'date' | 'number' | 'percent' | 'money';
  value: (c: CustomerSummary) => Val;
}

/** Customer list columns. The same keys are used by the web table, so exports match the screen. */
export const CUSTOMER_COLUMNS: ColumnDef[] = [
  { key: 'code', label: 'ID', value: (c) => c.code },
  { key: 'name', label: 'Customer', value: (c) => c.name },
  { key: 'stage', label: 'Status', value: (c) => c.stage.name },
  { key: 'progress', label: 'Progress', kind: 'percent', value: (c) => c.progress },
  { key: 'rag', label: 'RAG', value: (c) => RAG_LABEL[c.rag] },
  { key: 'daysInStage', label: 'Days in stage', kind: 'number', value: (c) => c.daysInStage },
  { key: 'nextAction', label: 'Next action', value: (c) => c.nextAction },
  { key: 'nextActionOwner', label: 'Action owner', value: (c) => c.nextActionOwner?.name ?? c.nextActionOwnerText },
  { key: 'nextActionDue', label: 'Action due', kind: 'date', value: (c) => c.nextActionDue },
  { key: 'discussionStarted', label: 'Discussion started', kind: 'date', value: (c) => c.discussionStarted as string | null },
  { key: 'approvalPlanned', label: 'Approval planned', kind: 'date', value: (c) => c.approvalPlanned as string | null },
  { key: 'approvalActual', label: 'Approval actual', kind: 'date', value: (c) => c.approvalActual as string | null },
  { key: 'implStartPlanned', label: 'Impl. start planned', kind: 'date', value: (c) => c.implStartPlanned as string | null },
  { key: 'implStartActual', label: 'Impl. start actual', kind: 'date', value: (c) => c.implStartActual as string | null },
  { key: 'completionPlanned', label: 'Completion planned', kind: 'date', value: (c) => c.completionPlanned as string | null },
  { key: 'completionActual', label: 'Completion actual', kind: 'date', value: (c) => c.completionActual as string | null },
  { key: 'location', label: 'Location', value: (c) => c.location || null },
  { key: 'segment', label: 'Segment', value: (c) => c.segment },
  { key: 'modules', label: 'Modules in scope', value: (c) => c.modules.map((m) => `${m.name} (${MODULE_STATUS[m.status]})`).join(', ') || null },
  { key: 'internalOwner', label: 'Account owner', value: (c) => c.internalOwner?.name ?? null },
  { key: 'salesOwner', label: 'Sales owner', value: (c) => c.salesOwner?.name ?? null },
  { key: 'dealValue', label: 'Deal value', kind: 'money', value: (c) => c.dealValue },
  { key: 'currency', label: 'Currency', value: (c) => c.currency },
  { key: 'poNumber', label: 'PO number', value: (c) => c.poNumber },
  { key: 'poDate', label: 'PO date', kind: 'date', value: (c) => c.poDate },
  { key: 'remarks', label: 'Risks / remarks', value: (c) => c.remarks },
  { key: 'latestUpdate', label: 'Latest update', value: (c) => (c.latestUpdate ? `${fmtDate(c.latestUpdate.date)}: ${c.latestUpdate.summary}` : null) },
];

export const DEFAULT_COLUMNS = ['code', 'name', 'stage', 'rag', 'progress', 'daysInStage', 'nextAction', 'nextActionOwner', 'nextActionDue', 'location', 'internalOwner'];

export function pickColumns(keys: string[]): ColumnDef[] {
  const wanted = keys.length ? keys : DEFAULT_COLUMNS;
  return wanted.map((k) => CUSTOMER_COLUMNS.find((c) => c.key === k)).filter((c): c is ColumnDef => !!c);
}

function displayValue(col: ColumnDef, v: Val): string {
  if (v === null || v === undefined) return '';
  if (col.kind === 'date') return fmtDate(String(v));
  if (col.kind === 'percent') return `${v}%`;
  return String(v);
}

export function toCsv(rows: CustomerSummary[], cols: ColumnDef[]): string {
  const esc = (s: string) => {
    // Guard against spreadsheet formula injection.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [cols.map((c) => esc(c.label)).join(',')];
  for (const r of rows) lines.push(cols.map((c) => esc(displayValue(c, c.value(r)))).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

export async function toXlsx(rows: CustomerSummary[], cols: ColumnDef[], sheetName = 'Customers'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Implementation Tracker';
  const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({
    header: c.label,
    key: c.key,
    width: c.kind === 'date' ? 14 : c.key === 'remarks' || c.key === 'nextAction' || c.key === 'latestUpdate' || c.key === 'modules' ? 40 : 18,
  }));
  for (const r of rows) {
    const row: Record<string, unknown> = {};
    for (const c of cols) {
      const v = c.value(r);
      if (v === null || v === undefined) row[c.key] = null;
      else if (c.kind === 'date') row[c.key] = new Date(`${v}T00:00:00Z`);
      else if (c.kind === 'percent') row[c.key] = Number(v) / 100;
      else if (typeof v === 'string' && /^[=+\-@]/.test(v)) row[c.key] = `'${v}`;
      else row[c.key] = v;
    }
    ws.addRow(row);
  }
  cols.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    if (c.kind === 'date') col.numFmt = 'dd-mmm-yyyy';
    if (c.kind === 'percent') col.numFmt = '0%';
    if (c.kind === 'money') col.numFmt = '#,##0.00';
    if (c.key === 'remarks' || c.key === 'nextAction' || c.key === 'latestUpdate') col.alignment = { wrapText: true, vertical: 'top' };
  });
  styleHeader(ws);
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function styleHeader(ws: ExcelJS.Worksheet, rowNo = 1) {
  const h = ws.getRow(rowNo);
  h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
  h.alignment = { vertical: 'middle', wrapText: true };
  h.height = 22;
}
