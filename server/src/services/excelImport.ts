// Excel import from the team's tracker workbook (Section 14 of the brief).
import ExcelJS from 'exceljs';
import { prisma } from '../db.js';
import { parseLooseDate, type DateStr } from '../lib/dates.js';
import { DATE_FIELDS, type DateFieldName } from '../lib/rules.js';
import { loadStages } from './customers.js';
import { styleHeader } from './columns.js';

// Tracker sheet columns, in the order of the Excel file.
export const TRACKER_HEADERS = [
  'ID', 'Customer', 'Status', 'Progress', 'RAG', 'Days in stage', 'Next action', 'Action owner', 'Action due',
  'Discussion started', 'Approval planned', 'Approval actual', 'Impl. start planned', 'Impl. start actual',
  'Completion planned', 'Completion actual', 'Location', 'Contact person', 'Phone / email', 'Modules in scope',
  'Account owner', 'Risks / remarks',
] as const;
export const HISTORY_HEADERS = ['Date', 'Customer ID', 'Customer', 'Old status', 'New status', 'Updated by', 'Comments'] as const;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const KEY: Record<string, string> = {
  id: 'code', customer: 'name', status: 'status', nextaction: 'nextAction', actionowner: 'actionOwner', actiondue: 'actionDue',
  discussionstarted: 'discussionStarted', approvalplanned: 'approvalPlanned', approvalactual: 'approvalActual',
  implstartplanned: 'implStartPlanned', implstartactual: 'implStartActual', completionplanned: 'completionPlanned',
  completionactual: 'completionActual', location: 'location', contactperson: 'contactPerson', phoneemail: 'phoneEmail',
  modulesinscope: 'modules', accountowner: 'accountOwner', risksremarks: 'remarks',
  // ignored formula columns
  progress: '_ignore', rag: '_ignore', daysinstage: '_ignore',
};
const HKEY: Record<string, string> = {
  date: 'date', customerid: 'code', customer: '_ignore', oldstatus: 'oldStatus', newstatus: 'newStatus', updatedby: 'updatedBy', comments: 'comments',
};

export interface ParsedTrackerRow {
  rowNo: number;
  code: string | null;
  name: string | null;
  status: string | null;
  stageId: number | null;
  nextAction: string | null;
  actionOwner: string | null;
  actionDue: DateStr | null;
  dates: Partial<Record<DateFieldName, DateStr | null>>;
  location: string | null;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  phoneEmailRaw: string | null;
  modules: string[];
  accountOwner: string | null;
  remarks: string | null;
  errors: string[];
  warnings: string[];
  existingId: number | null;
}

export interface ParsedHistoryRow {
  rowNo: number;
  date: DateStr | null;
  code: string | null;
  oldStatus: string | null;
  newStatus: string | null;
  fromStageId: number | null;
  toStageId: number | null;
  updatedBy: string | null;
  comments: string | null;
  errors: string[];
}

export interface ImportPreview {
  fileName: string;
  tracker: ParsedTrackerRow[];
  history: ParsedHistoryRow[];
  users: { name: string; suggestedUserId: number | null }[];
  modules: { name: string; suggestedModuleId: number | null }[];
  rules: { stage: string; stageId: number | null; progress: number | null; entryCriteria: string | null; exitCriteria: string | null; differs: boolean }[];
  amberDays: number | null;
  sheetsFound: string[];
  summary: { rows: number; valid: number; withErrors: number; toCreate: number; existing: number; historyRows: number; historyErrors: number };
}

/** Plain value from an exceljs cell (formula results, rich text, hyperlinks). */
function cellValue(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>;
    if ('result' in o) return cellValue(o.result as ExcelJS.CellValue);
    if ('formula' in o || 'sharedFormula' in o) return null;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if ('text' in o) return String(o.text);
    if ('error' in o) return null;
  }
  return v;
}
function text(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  return s ? s : null;
}

function splitPhoneEmail(raw: string | null): { phone: string | null; email: string | null } {
  if (!raw) return { phone: null, email: null };
  const email = /[\w.+-]+@[\w-]+(\.[\w-]+)+/.exec(raw)?.[0] ?? null;
  const rest = (email ? raw.replace(email, '') : raw).replace(/^[\s,;/|]+|[\s,;/|]+$/g, '').trim();
  const phone = rest && /\d{5,}/.test(rest.replace(/[\s\-()+]/g, '')) ? rest : null;
  if (!email && !phone) return { phone: raw, email: null }; // store as entered
  return { phone, email };
}

function readSheet(ws: ExcelJS.Worksheet, keyMap: Record<string, string>) {
  const cols: Record<string, number> = {};
  const unknownHeaders: string[] = [];
  ws.getRow(1).eachCell((cell, col) => {
    const h = text(cellValue(cell.value));
    if (!h) return;
    const k = keyMap[norm(h)];
    if (k && k !== '_ignore') cols[k] = col;
    else if (!k) unknownHeaders.push(h);
  });
  const rows: { rowNo: number; get: (k: string) => unknown }[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (k: string) => (cols[k] ? cellValue(row.getCell(cols[k]).value) : null);
    const any = Object.keys(cols).some((k) => text(get(k)) !== null);
    if (any) rows.push({ rowNo: r, get });
  }
  return { cols, rows, unknownHeaders };
}

export async function parseWorkbook(buffer: Buffer, fileName: string): Promise<ImportPreview> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new Error('Could not read the file. Make sure it is an .xlsx workbook.');
  }
  const findSheet = (n: string) => wb.worksheets.find((w) => norm(w.name) === norm(n));
  const trackerWs = findSheet('Tracker') ?? wb.worksheets[0];
  if (!trackerWs) throw new Error('The workbook has no sheets');

  const stages = await loadStages();
  const stageByName = (n: string | null) => (n ? (stages.find((s) => s.name.toLowerCase() === n.trim().toLowerCase()) ?? null) : null);
  const users = await prisma.user.findMany({ select: { id: true, name: true, username: true } });
  const matchUser = (n: string) => users.find((u) => u.name.toLowerCase() === n.toLowerCase() || u.username.toLowerCase() === n.toLowerCase())?.id ?? null;
  const modules = await prisma.module.findMany({ include: { aliases: true } });
  const matchModule = (n: string) =>
    modules.find((m) => m.name.toLowerCase() === n.toLowerCase() || m.aliases.some((a) => a.alias === n.toLowerCase()))?.id ?? null;
  const existing = await prisma.customer.findMany({ select: { id: true, code: true, name: true, deletedAt: true } });

  // ---- Tracker
  const t = readSheet(trackerWs, KEY);
  if (!t.cols.name || !t.cols.status) throw new Error(`Sheet "${trackerWs.name}" must have "Customer" and "Status" columns in row 1`);
  const seenCodes = new Map<string, number>();
  const seenNames = new Map<string, number>();
  const tracker: ParsedTrackerRow[] = t.rows.map(({ rowNo, get }) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const code = text(get('code'))?.toUpperCase() ?? null;
    const name = text(get('name'));
    const status = text(get('status'));
    const stage = stageByName(status);
    if (!name) errors.push('Customer name is missing');
    if (!status) errors.push('Status is missing');
    else if (!stage) errors.push(`Unknown status "${status}" (expected one of: ${stages.map((s) => s.name).join(', ')})`);
    if (!code) warnings.push('No ID: a new customer code will be assigned');
    if (code) {
      if (seenCodes.has(code)) errors.push(`Duplicate ID ${code} (also on row ${seenCodes.get(code)})`);
      else seenCodes.set(code, rowNo);
    }
    if (name) {
      const k = name.toLowerCase();
      if (seenNames.has(k)) warnings.push(`Same customer name as row ${seenNames.get(k)}`);
      else seenNames.set(k, rowNo);
    }
    const dateOf = (k: string, label: string): DateStr | null => {
      const v = parseLooseDate(get(k));
      if (v === 'invalid') {
        errors.push(`${label}: "${text(get(k))}" is not a valid date`);
        return null;
      }
      return v;
    };
    const dates: Partial<Record<DateFieldName, DateStr | null>> = {};
    const labels: Record<DateFieldName, string> = {
      discussionStarted: 'Discussion started', approvalPlanned: 'Approval planned', approvalActual: 'Approval actual',
      implStartPlanned: 'Impl. start planned', implStartActual: 'Impl. start actual', completionPlanned: 'Completion planned', completionActual: 'Completion actual',
    };
    for (const f of DATE_FIELDS) dates[f] = dateOf(f, labels[f]);
    const actionDue = dateOf('actionDue', 'Action due');
    if (stage?.requiredDateField && !dates[stage.requiredDateField]) {
      warnings.push(`Status is "${stage.name}" but ${labels[stage.requiredDateField]} is blank`);
    }
    const ex = code ? existing.find((e) => e.code.toUpperCase() === code) : undefined;
    if (!ex && name) {
      const sameName = existing.find((e) => e.name.toLowerCase() === name.toLowerCase());
      if (sameName) warnings.push(`A customer named "${sameName.name}" already exists as ${sameName.code}`);
    }
    if (ex?.deletedAt) warnings.push(`${code} exists but is deleted; updating will restore it`);
    const phoneEmailRaw = text(get('phoneEmail'));
    const modulesList = (text(get('modules')) ?? '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    return {
      rowNo,
      code,
      name,
      status,
      stageId: stage?.id ?? null,
      nextAction: text(get('nextAction')),
      actionOwner: text(get('actionOwner')),
      actionDue,
      dates,
      location: text(get('location')),
      contactPerson: text(get('contactPerson')),
      phoneEmailRaw,
      ...splitPhoneEmail(phoneEmailRaw),
      modules: [...new Set(modulesList)],
      accountOwner: text(get('accountOwner')),
      remarks: text(get('remarks')),
      errors,
      warnings,
      existingId: ex?.id ?? null,
    };
  });

  // ---- History_
  const history: ParsedHistoryRow[] = [];
  const histWs = findSheet('History_') ?? findSheet('History');
  if (histWs) {
    const h = readSheet(histWs, HKEY);
    const fileCodes = new Set(tracker.map((r) => r.code).filter(Boolean));
    for (const { rowNo, get } of h.rows) {
      const errors: string[] = [];
      const d = parseLooseDate(get('date'));
      if (d === 'invalid' || d === null) errors.push('Missing or invalid date');
      const code = text(get('code'))?.toUpperCase() ?? null;
      if (!code) errors.push('Customer ID is missing');
      else if (!fileCodes.has(code) && !existing.some((e) => e.code.toUpperCase() === code)) errors.push(`Unknown customer ID ${code}`);
      const oldStatus = text(get('oldStatus'));
      const newStatus = text(get('newStatus'));
      const from = stageByName(oldStatus);
      const to = stageByName(newStatus);
      if (oldStatus && !from) errors.push(`Unknown old status "${oldStatus}"`);
      if (!newStatus) errors.push('New status is missing');
      else if (!to) errors.push(`Unknown new status "${newStatus}"`);
      history.push({
        rowNo,
        date: d === 'invalid' ? null : d,
        code,
        oldStatus,
        newStatus,
        fromStageId: from?.id ?? null,
        toStageId: to?.id ?? null,
        updatedBy: text(get('updatedBy')),
        comments: text(get('comments')),
        errors,
      });
    }
  }

  // ---- Users and modules to map
  const userNames = new Set<string>();
  for (const r of tracker) {
    if (r.actionOwner) userNames.add(r.actionOwner);
    if (r.accountOwner) userNames.add(r.accountOwner);
  }
  for (const r of history) if (r.updatedBy) userNames.add(r.updatedBy);
  const moduleNames = new Set<string>();
  for (const r of tracker) for (const m of r.modules) moduleNames.add(m);
  for (const r of tracker) {
    for (const n of new Set([r.actionOwner, r.accountOwner])) if (n && !matchUser(n)) r.warnings.push(`"${n}" is not an app user yet (map it below)`);
    for (const m of r.modules) if (!matchModule(m)) r.warnings.push(`Module "${m}" is not in the module master (map it below)`);
  }

  // ---- Rules sheet (progress %, criteria, amber days)
  const rules: ImportPreview['rules'] = [];
  let amberDays: number | null = null;
  const rulesWs = findSheet('Rules');
  if (rulesWs) {
    for (let r = 2; r <= rulesWs.rowCount; r++) {
      const row = rulesWs.getRow(r);
      const label = text(cellValue(row.getCell(1).value));
      if (!label) continue;
      const v2 = cellValue(row.getCell(2).value);
      if (/amber/i.test(label)) {
        const n = Number(v2);
        if (Number.isFinite(n)) amberDays = n;
        continue;
      }
      const stage = stageByName(label);
      let progress = v2 === null || v2 === '' ? null : Number(v2);
      if (progress !== null && Number.isFinite(progress) && progress <= 1) progress = Math.round(progress * 100);
      const entry = text(cellValue(row.getCell(3).value));
      const exit = text(cellValue(row.getCell(4).value));
      rules.push({
        stage: label,
        stageId: stage?.id ?? null,
        progress: progress !== null && Number.isFinite(progress) ? progress : null,
        entryCriteria: entry,
        exitCriteria: exit,
        differs: !!stage && ((progress !== null && progress !== stage.progressPercent) || (entry ?? '') !== stage.entryCriteria || (exit ?? '') !== stage.exitCriteria),
      });
    }
  }

  const valid = tracker.filter((r) => !r.errors.length);
  return {
    fileName,
    tracker,
    history,
    users: [...userNames].sort().map((name) => ({ name, suggestedUserId: matchUser(name) })),
    modules: [...moduleNames].sort().map((name) => ({ name, suggestedModuleId: matchModule(name) })),
    rules,
    amberDays,
    sheetsFound: wb.worksheets.map((w) => w.name),
    summary: {
      rows: tracker.length,
      valid: valid.length,
      withErrors: tracker.length - valid.length,
      toCreate: valid.filter((r) => !r.existingId).length,
      existing: valid.filter((r) => r.existingId).length,
      historyRows: history.length,
      historyErrors: history.filter((h) => h.errors.length).length,
    },
  };
}

/** Blank template identical to the Tracker sheet layout, plus History_, Rules and the hidden Dropdown options sheet. */
export async function buildTemplate(): Promise<Buffer> {
  const stages = await loadStages();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Tracker', { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] });
  ws.columns = TRACKER_HEADERS.map((h) => ({
    header: h,
    width: ['Customer', 'Next action', 'Risks / remarks', 'Modules in scope'].includes(h) ? 30 : h.length > 12 ? 17 : 13,
  }));
  styleHeader(ws);
  const list = `"${stages.map((s) => s.name).join(',')}"`;
  for (let r = 2; r <= 200; r++) {
    ws.getCell(r, 3).dataValidation = { type: 'list', allowBlank: true, formulae: [`'Dropdown options'!$A$1:$A$${stages.length}`], showErrorMessage: true, error: `Choose one of ${list}` };
    for (const c of [9, 10, 11, 12, 13, 14, 15, 16]) ws.getCell(r, c).numFmt = 'dd-mmm-yyyy';
  }
  const hs = wb.addWorksheet('History_');
  hs.columns = HISTORY_HEADERS.map((h) => ({ header: h, width: h === 'Comments' ? 40 : 18 }));
  styleHeader(hs);
  for (let r = 2; r <= 500; r++) hs.getCell(r, 1).numFmt = 'dd-mmm-yyyy';
  const rs = wb.addWorksheet('Rules');
  rs.columns = [{ header: 'Status', width: 26 }, { header: 'Progress', width: 10 }, { header: 'Entry criteria', width: 36 }, { header: 'Exit criteria', width: 36 }];
  styleHeader(rs);
  for (const s of stages) rs.addRow([s.name, s.progressPercent / 100, s.entryCriteria, s.exitCriteria]);
  rs.getColumn(2).numFmt = '0%';
  const warn = await prisma.setting.findUnique({ where: { key: 'warnDays' } });
  rs.addRow(['Amber warning (days before due)', Number(warn?.value ?? 7)]);
  rs.getCell(rs.rowCount, 2).numFmt = '0';
  const ds = wb.addWorksheet('Dropdown options', { state: 'hidden' });
  stages.forEach((s, i) => (ds.getCell(i + 1, 1).value = s.name));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
