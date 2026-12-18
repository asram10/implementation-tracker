// Pure business rules (Section 6 of the brief). No database access here, so they are easy to test.
import { diffDays, fmtDate, type DateStr } from './dates.js';

export const DATE_FIELDS = [
  'discussionStarted',
  'approvalPlanned',
  'approvalActual',
  'implStartPlanned',
  'implStartActual',
  'completionPlanned',
  'completionActual',
] as const;
export type DateFieldName = (typeof DATE_FIELDS)[number];

export const DATE_FIELD_LABELS: Record<DateFieldName, string> = {
  discussionStarted: 'Discussion started',
  approvalPlanned: 'Approval planned',
  approvalActual: 'Approval actual',
  implStartPlanned: 'Impl. start planned',
  implStartActual: 'Impl. start actual',
  completionPlanned: 'Completion planned',
  completionActual: 'Completion actual',
};

export type StageKind = 'ACTIVE' | 'COMPLETED' | 'ON_HOLD' | 'DROPPED';
export type RagValue = 'GREEN' | 'AMBER' | 'RED' | 'DONE' | 'CLOSED';
export type RoleName = 'VIEWER' | 'EDITOR' | 'ADMIN';

export interface StageRule {
  id: number;
  name: string;
  kind: StageKind;
  sortOrder: number;
  progressPercent: number;
  targetDateField: DateFieldName | null;
  daysFromField: DateFieldName | null;
  entryDateField: DateFieldName | null;
  requiredDateField: DateFieldName | null;
  adminCanOverride: boolean;
  active?: boolean;
}

export type CustomerDates = Partial<Record<DateFieldName, DateStr | null>> & {
  nextActionDue?: DateStr | null;
};

export interface RagResult {
  rag: RagValue;
  reasons: string[];
  stageTargetDate: DateStr | null;
}

/**
 * RAG, matching the Excel tracker:
 *  Completed -> Done, Dropped -> Closed, On Hold -> Amber.
 *  Red   if the stage target date has passed, or the next-action due date has passed.
 *  Amber if either falls within the warning window (and not Red).
 *  Green otherwise.
 * Difference from the Excel formula: a blank date means "no deadline" (Excel treated it as Amber).
 */
export function computeRag(stage: StageRule, c: CustomerDates, today: DateStr, warnDays: number): RagResult {
  const target = stage.targetDateField ? (c[stage.targetDateField] ?? null) : null;
  if (stage.kind === 'COMPLETED') return { rag: 'DONE', reasons: ['Completed'], stageTargetDate: null };
  if (stage.kind === 'DROPPED') return { rag: 'CLOSED', reasons: ['Dropped'], stageTargetDate: null };
  if (stage.kind === 'ON_HOLD') return { rag: 'AMBER', reasons: ['On hold'], stageTargetDate: null };

  const due = c.nextActionDue ?? null;
  const targetLabel = stage.targetDateField ? DATE_FIELD_LABELS[stage.targetDateField] : '';
  const red: string[] = [];
  if (target && target < today) red.push(`${targetLabel} (${fmtDate(target)}) has passed`);
  if (due && due < today) red.push(`Next action was due ${fmtDate(due)}`);
  if (red.length) return { rag: 'RED', reasons: red, stageTargetDate: target };

  const amber: string[] = [];
  if (target && diffDays(today, target) <= warnDays) amber.push(`${targetLabel} is ${fmtDate(target)} (within ${warnDays} days)`);
  if (due && diffDays(today, due) <= warnDays) amber.push(`Next action due ${fmtDate(due)} (within ${warnDays} days)`);
  if (amber.length) return { rag: 'AMBER', reasons: amber, stageTargetDate: target };

  return { rag: 'GREEN', reasons: [], stageTargetDate: target };
}

/** Days in stage: today minus the stage's "days from" date (e.g. Discussion -> Discussion started). */
export function computeDaysInStage(stage: StageRule, c: CustomerDates, today: DateStr): number | null {
  if (!stage.daysFromField) return null;
  const from = c[stage.daysFromField];
  if (!from) return null;
  return diffDays(from, today);
}

export function computeProgress(stage: StageRule, override: number | null | undefined): number {
  return override ?? stage.progressPercent;
}

// ---------------------------------------------------------------- stage transitions

export interface StageChangeInput {
  toStageId: number;
  changeDate?: DateStr | null;
  note?: string | null;
  reason?: string | null; // backward move / on hold / dropped
  restartDate?: DateStr | null; // on hold
  overrideReason?: string | null; // admin gate override
  confirmSkip?: boolean;
  /** Dates set together with the change, e.g. { approvalActual: '2026-12-01' }. */
  dateUpdates?: Partial<Record<DateFieldName, DateStr | null>>;
}

export interface StageChangeCheck {
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** Skipping a stage needs confirmSkip; this is set when the only problem is that. */
  needsSkipConfirmation: boolean;
  isBackward: boolean;
  isSkip: boolean;
  isOverride: boolean;
  /** Customer dates after applying dateUpdates. */
  resultingDates: CustomerDates;
}

function isMainLine(s: StageRule) {
  return s.kind === 'ACTIVE' || s.kind === 'COMPLETED';
}

export function checkStageChange(
  stages: StageRule[],
  fromStageId: number | null,
  dates: CustomerDates,
  input: StageChangeInput,
  role: RoleName,
  today: DateStr,
): StageChangeCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const to = stages.find((s) => s.id === input.toStageId);
  const from = fromStageId == null ? null : (stages.find((s) => s.id === fromStageId) ?? null);
  const resultingDates: CustomerDates = { ...dates, ...(input.dateUpdates ?? {}) };
  const res = (extra: Partial<StageChangeCheck>): StageChangeCheck => ({
    ok: false,
    errors,
    warnings,
    needsSkipConfirmation: false,
    isBackward: false,
    isSkip: false,
    isOverride: false,
    resultingDates,
    ...extra,
  });

  if (!to) {
    errors.push('Unknown stage');
    return res({});
  }
  if (to.active === false) errors.push(`Stage "${to.name}" is inactive`);
  if (from && from.id === to.id) errors.push(`Customer is already in "${to.name}"`);
  if (!input.changeDate) errors.push('Change date is required');
  else if (input.changeDate > today) errors.push('Change date cannot be in the future');
  if (!input.note || !input.note.trim()) errors.push('A note is required for every stage change');

  // Direction (only meaningful along the main pipeline).
  let isBackward = false;
  let isSkip = false;
  if (from && isMainLine(from) && isMainLine(to)) {
    const line = stages.filter((s) => isMainLine(s) && s.active !== false).sort((a, b) => a.sortOrder - b.sortOrder);
    const fi = line.findIndex((s) => s.id === from.id);
    const ti = line.findIndex((s) => s.id === to.id);
    if (fi >= 0 && ti >= 0) {
      if (ti < fi) isBackward = true;
      if (ti - fi > 1) {
        isSkip = true;
        const skipped = line.slice(fi + 1, ti).map((s) => s.name).join(', ');
        warnings.push(`This skips: ${skipped}`);
      }
    }
  }
  if (isBackward && !input.reason?.trim()) errors.push('A reason is required when moving a customer backwards');

  if (to.kind === 'ON_HOLD') {
    if (!input.reason?.trim()) errors.push('A reason is required to put a customer On Hold');
    if (!input.restartDate) errors.push('An agreed restart date is required for On Hold');
  }
  if (to.kind === 'DROPPED' && !input.reason?.trim()) errors.push('A reason is required to mark a customer Dropped');

  // Date gate, e.g. Implementation Started needs Approval actual; Completed needs Completion actual.
  let isOverride = false;
  if (to.requiredDateField && !resultingDates[to.requiredDateField]) {
    const label = DATE_FIELD_LABELS[to.requiredDateField];
    if (role === 'ADMIN' && to.adminCanOverride && input.overrideReason?.trim()) {
      isOverride = true;
      warnings.push(`Admin override: moving without ${label}`);
    } else if (role === 'ADMIN' && to.adminCanOverride) {
      errors.push(`"${to.name}" needs ${label}. Enter the date, or give an override reason.`);
    } else {
      errors.push(`"${to.name}" needs ${label}. Enter it first.`);
    }
  }

  for (const [k, v] of Object.entries(input.dateUpdates ?? {})) {
    if (v && v > today && k.endsWith('Actual')) errors.push(`${DATE_FIELD_LABELS[k as DateFieldName]} cannot be in the future`);
  }

  const needsSkipConfirmation = isSkip && !input.confirmSkip;
  return {
    ok: errors.length === 0 && !needsSkipConfirmation,
    errors,
    warnings,
    needsSkipConfirmation,
    isBackward,
    isSkip,
    isOverride,
    resultingDates,
  };
}

// ---------------------------------------------------------------- permissions

export interface CustomerAccess {
  internalOwnerId: number | null;
  salesOwnerId: number | null;
  nextActionOwnerId: number | null;
  memberIds: number[];
}

/** Editors may change customers they own or are assigned to; Admins may change any; Viewers none. */
export function canEditCustomer(user: { id: number; role: RoleName }, c: CustomerAccess): boolean {
  if (user.role === 'ADMIN') return true;
  if (user.role !== 'EDITOR') return false;
  return (
    c.internalOwnerId === user.id ||
    c.salesOwnerId === user.id ||
    c.nextActionOwnerId === user.id ||
    c.memberIds.includes(user.id)
  );
}

export function validatePassword(pw: string): string | null {
  if (pw.length < 8) return 'Password must be at least 8 characters';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain letters and numbers';
  return null;
}
