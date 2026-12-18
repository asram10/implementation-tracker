import { describe, expect, it } from 'vitest';
import { canEditCustomer, checkStageChange, computeDaysInStage, computeProgress, computeRag, validatePassword, type StageRule } from '../src/lib/rules';

const base = { entryDateField: null, requiredDateField: null, adminCanOverride: false, daysFromField: null, targetDateField: null } as const;
const STAGES: StageRule[] = [
  { ...base, id: 1, name: 'Discussion', kind: 'ACTIVE', sortOrder: 10, progressPercent: 10, targetDateField: 'approvalPlanned', daysFromField: 'discussionStarted', entryDateField: 'discussionStarted' },
  { ...base, id: 2, name: 'Approval Confirmed', kind: 'ACTIVE', sortOrder: 20, progressPercent: 35, targetDateField: 'implStartPlanned', daysFromField: 'approvalActual', entryDateField: 'approvalActual' },
  { ...base, id: 3, name: 'Implementation Started', kind: 'ACTIVE', sortOrder: 30, progressPercent: 65, targetDateField: 'completionPlanned', daysFromField: 'implStartActual', entryDateField: 'implStartActual', requiredDateField: 'approvalActual' },
  { ...base, id: 4, name: 'Completed', kind: 'COMPLETED', sortOrder: 40, progressPercent: 100, entryDateField: 'completionActual', requiredDateField: 'completionActual', adminCanOverride: true },
  { ...base, id: 5, name: 'On Hold', kind: 'ON_HOLD', sortOrder: 50, progressPercent: 0 },
  { ...base, id: 6, name: 'Dropped', kind: 'DROPPED', sortOrder: 60, progressPercent: 0 },
];
const S = (id: number) => STAGES.find((s) => s.id === id)!;
const TODAY = '2026-12-18';
const ok = { changeDate: TODAY, note: 'Agreed in review call' };

describe('computeRag', () => {
  it('maps side statuses like the Excel tracker', () => {
    expect(computeRag(S(4), {}, TODAY, 7).rag).toBe('DONE');
    expect(computeRag(S(6), {}, TODAY, 7).rag).toBe('CLOSED');
    expect(computeRag(S(5), {}, TODAY, 7).rag).toBe('AMBER');
  });
  it('is Red when the stage target date has passed', () => {
    expect(computeRag(S(1), { approvalPlanned: '2026-12-17' }, TODAY, 7).rag).toBe('RED');
  });
  it('is Red when the next action is overdue even if the stage target is far away', () => {
    expect(computeRag(S(1), { approvalPlanned: '2027-03-01', nextActionDue: '2026-12-10' }, TODAY, 7).rag).toBe('RED');
  });
  it('is Amber inside the warning window, inclusive of the boundary', () => {
    expect(computeRag(S(2), { implStartPlanned: '2026-12-25' }, TODAY, 7).rag).toBe('AMBER');
    expect(computeRag(S(2), { implStartPlanned: TODAY }, TODAY, 7).rag).toBe('AMBER');
    expect(computeRag(S(2), { implStartPlanned: '2026-12-26' }, TODAY, 7).rag).toBe('GREEN');
  });
  it('honours a changed warning window', () => {
    expect(computeRag(S(2), { implStartPlanned: '2026-12-26' }, TODAY, 14).rag).toBe('AMBER');
  });
  it('treats a blank date as no deadline (deliberate fix vs Excel)', () => {
    expect(computeRag(S(3), {}, TODAY, 7).rag).toBe('GREEN');
  });
  it('explains itself', () => {
    expect(computeRag(S(1), { approvalPlanned: '2026-12-01' }, TODAY, 7).reasons.join(' ')).toMatch(/Approval planned/i);
  });
});

describe('days in stage and progress', () => {
  it('counts from the stage start date', () => {
    expect(computeDaysInStage(S(2), { approvalActual: '2026-12-08' }, TODAY)).toBe(10);
    expect(computeDaysInStage(S(2), {}, TODAY)).toBeNull();
  });
  it('uses the stage default unless overridden', () => {
    expect(computeProgress(S(3), null)).toBe(65);
    expect(computeProgress(S(3), 80)).toBe(80);
  });
});

describe('checkStageChange', () => {
  it('allows a normal forward move', () => {
    const r = checkStageChange(STAGES, 1, {}, { ...ok, toStageId: 2 }, 'EDITOR', TODAY);
    expect(r.ok).toBe(true);
    expect(r.isBackward || r.isSkip).toBe(false);
  });
  it('requires a note and a non-future date', () => {
    const r = checkStageChange(STAGES, 1, {}, { toStageId: 2, changeDate: '2026-12-19', note: ' ' }, 'EDITOR', TODAY);
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual(expect.arrayContaining(['Change date cannot be in the future', 'A note is required for every stage change']));
  });
  it('Implementation Started needs Approval actual', () => {
    expect(checkStageChange(STAGES, 2, {}, { ...ok, toStageId: 3 }, 'ADMIN', TODAY).ok).toBe(false);
    expect(checkStageChange(STAGES, 2, { approvalActual: '2026-12-01' }, { ...ok, toStageId: 3 }, 'EDITOR', TODAY).ok).toBe(true);
    // the date can be supplied with the change itself
    expect(checkStageChange(STAGES, 2, {}, { ...ok, toStageId: 3, dateUpdates: { approvalActual: '2026-12-01' } }, 'EDITOR', TODAY).ok).toBe(true);
  });
  it('Completed needs Completion actual; only an Admin with a reason may override', () => {
    expect(checkStageChange(STAGES, 3, {}, { ...ok, toStageId: 4, overrideReason: 'Signed on paper' }, 'EDITOR', TODAY).ok).toBe(false);
    expect(checkStageChange(STAGES, 3, {}, { ...ok, toStageId: 4 }, 'ADMIN', TODAY).ok).toBe(false);
    const r = checkStageChange(STAGES, 3, {}, { ...ok, toStageId: 4, overrideReason: 'Signed on paper' }, 'ADMIN', TODAY);
    expect(r.ok).toBe(true);
    expect(r.isOverride).toBe(true);
  });
  it('rejects future actual dates', () => {
    const r = checkStageChange(STAGES, 3, {}, { ...ok, toStageId: 4, dateUpdates: { completionActual: '2027-01-05' } }, 'EDITOR', TODAY);
    expect(r.errors).toContain('Completion actual cannot be in the future');
  });
  it('warns on skipping and needs confirmation', () => {
    const r = checkStageChange(STAGES, 1, { approvalActual: '2026-12-01' }, { ...ok, toStageId: 3 }, 'EDITOR', TODAY);
    expect(r.isSkip).toBe(true);
    expect(r.needsSkipConfirmation).toBe(true);
    expect(r.ok).toBe(false);
    expect(r.warnings[0]).toMatch(/Approval Confirmed/);
    expect(checkStageChange(STAGES, 1, { approvalActual: '2026-12-01' }, { ...ok, toStageId: 3, confirmSkip: true }, 'EDITOR', TODAY).ok).toBe(true);
  });
  it('needs a reason to move backwards', () => {
    expect(checkStageChange(STAGES, 3, {}, { ...ok, toStageId: 2 }, 'EDITOR', TODAY).ok).toBe(false);
    const r = checkStageChange(STAGES, 3, {}, { ...ok, toStageId: 2, reason: 'Customer reopened scope' }, 'EDITOR', TODAY);
    expect(r.ok).toBe(true);
    expect(r.isBackward).toBe(true);
  });
  it('On Hold needs a reason and restart date; Dropped needs a reason', () => {
    expect(checkStageChange(STAGES, 2, {}, { ...ok, toStageId: 5, reason: 'Budget freeze' }, 'EDITOR', TODAY).ok).toBe(false);
    expect(checkStageChange(STAGES, 2, {}, { ...ok, toStageId: 5, reason: 'Budget freeze', restartDate: '2027-02-01' }, 'EDITOR', TODAY).ok).toBe(true);
    expect(checkStageChange(STAGES, 2, {}, { ...ok, toStageId: 6 }, 'EDITOR', TODAY).ok).toBe(false);
    expect(checkStageChange(STAGES, 2, {}, { ...ok, toStageId: 6, reason: 'Chose another vendor' }, 'EDITOR', TODAY).ok).toBe(true);
  });
  it('coming back from On Hold is neither a skip nor backwards', () => {
    const r = checkStageChange(STAGES, 5, { approvalActual: '2026-12-01' }, { ...ok, toStageId: 3 }, 'EDITOR', TODAY);
    expect(r.ok).toBe(true);
  });
  it('rejects a move to the same stage', () => {
    expect(checkStageChange(STAGES, 2, {}, { ...ok, toStageId: 2 }, 'EDITOR', TODAY).ok).toBe(false);
  });
});

describe('permissions', () => {
  const c = { internalOwnerId: 10, salesOwnerId: 11, nextActionOwnerId: 12, memberIds: [13] };
  it('Admins edit everything, Viewers nothing', () => {
    expect(canEditCustomer({ id: 99, role: 'ADMIN' }, c)).toBe(true);
    expect(canEditCustomer({ id: 10, role: 'VIEWER' }, c)).toBe(false);
  });
  it('Editors edit only customers they own or are assigned to', () => {
    for (const id of [10, 11, 12, 13]) expect(canEditCustomer({ id, role: 'EDITOR' }, c)).toBe(true);
    expect(canEditCustomer({ id: 14, role: 'EDITOR' }, c)).toBe(false);
  });
});

describe('validatePassword', () => {
  it('needs 8+ characters with letters and digits', () => {
    expect(validatePassword('short1')).not.toBeNull();
    expect(validatePassword('lettersonly')).not.toBeNull();
    expect(validatePassword('Good2026pw')).toBeNull();
  });
});
