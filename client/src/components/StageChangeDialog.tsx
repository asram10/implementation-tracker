import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Info, SkipForward } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useStages } from '../lib/hooks';
import { fmtDate, todayIST } from '../lib/format';
import { DATE_LABELS, type Customer, type DateField, type Stage } from '../lib/types';
import { Button, Checkbox, Dialog, Field, Input, Notice, Select, Textarea } from './ui';
import { useToast } from './toast';

const mainLine = (s: Stage) => s.kind === 'ACTIVE' || s.kind === 'COMPLETED';

export function StageChangeDialog({ customer, open, onOpenChange, initialStageId }: { customer: Customer; open: boolean; onOpenChange: (o: boolean) => void; initialStageId?: number }) {
  const { data: stages = [] } = useStages();
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const today = todayIST();

  const [toStageId, setToStageId] = useState<number>(initialStageId ?? 0);
  const [changeDate, setChangeDate] = useState(today);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [restartDate, setRestartDate] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [requiredDate, setRequiredDate] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const from = stages.find((s) => s.id === customer.stage.id);
  const to = stages.find((s) => s.id === toStageId);
  const current = customer as unknown as Record<DateField, string | null>;

  useEffect(() => {
    if (!open) return;
    setToStageId(initialStageId ?? 0);
    setChangeDate(today);
    setNote('');
    setReason('');
    setRestartDate('');
    setOverrideReason('');
    setConfirmSkip(false);
    setErrors([]);
  }, [open, initialStageId, today]);

  // Prefill the stage's own date (e.g. Approval actual) with the change date, unless it is the sign-off gate.
  useEffect(() => {
    if (!to) return;
    const existing = to.entryDateField ? current[to.entryDateField] : null;
    const isGate = to.entryDateField && to.entryDateField === to.requiredDateField;
    setEntryDate(existing ?? (isGate ? '' : changeDate));
    setRequiredDate(to.requiredDateField ? (current[to.requiredDateField] ?? '') : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toStageId, changeDate]);

  const direction = useMemo(() => {
    if (!from || !to || !mainLine(from) || !mainLine(to)) return { backward: false, skipped: [] as string[] };
    const line = stages.filter((s) => mainLine(s) && s.active).sort((a, b) => a.sortOrder - b.sortOrder);
    const fi = line.findIndex((s) => s.id === from.id);
    const ti = line.findIndex((s) => s.id === to.id);
    return { backward: ti < fi, skipped: ti - fi > 1 ? line.slice(fi + 1, ti).map((s) => s.name) : [] };
  }, [from, to, stages]);

  const needsReason = direction.backward || to?.kind === 'ON_HOLD' || to?.kind === 'DROPPED';
  const requiredMissing = !!to?.requiredDateField && to.requiredDateField !== to.entryDateField && !current[to.requiredDateField];
  const gateField = to?.requiredDateField ?? null;
  const gateUnmet = !!gateField && !(gateField === to?.entryDateField ? entryDate : requiredDate || current[gateField]);
  const canOverride = isAdmin && !!to?.adminCanOverride && gateUnmet;

  const mutation = useMutation({
    mutationFn: () => {
      const dateUpdates: Partial<Record<DateField, string>> = {};
      if (to?.entryDateField && entryDate && entryDate !== current[to.entryDateField]) dateUpdates[to.entryDateField] = entryDate;
      if (requiredMissing && requiredDate && to?.requiredDateField) dateUpdates[to.requiredDateField] = requiredDate;
      return api.post<{ ok: boolean; warnings: string[] }>(`/customers/${customer.id}/stage`, {
        toStageId,
        changeDate,
        note,
        reason: reason || null,
        restartDate: to?.kind === 'ON_HOLD' ? restartDate || null : null,
        overrideReason: canOverride && overrideReason ? overrideReason : null,
        confirmSkip,
        dateUpdates,
      });
    },
    onSuccess: () => {
      toast(`${customer.name} moved to ${to?.name}`);
      void qc.invalidateQueries();
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.body && typeof e.body === 'object' && 'errors' in e.body) {
        const b = e.body as { errors: string[]; needsSkipConfirmation: boolean };
        setErrors(b.errors.length ? b.errors : b.needsSkipConfirmation ? ['Tick the box to confirm that you want to skip a stage.'] : [e.message]);
      } else setErrors([e instanceof Error ? e.message : 'Failed']);
    },
  });

  const options = stages.filter((s) => s.active && s.id !== customer.stage.id);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Change stage: ${customer.name}`}
      description={`Currently in ${customer.stage.name}`}
      wide
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={!toStageId}>
            Change stage
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <Field label="New stage" htmlFor="sc-stage" required>
          <Select id="sc-stage" value={toStageId || ''} onChange={(e) => setToStageId(Number(e.target.value))}>
            <option value="" disabled>
              Choose…
            </option>
            {options.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.progressPercent}%)
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date of change" htmlFor="sc-date" required>
          <Input id="sc-date" type="date" max={today} value={changeDate} onChange={(e) => setChangeDate(e.target.value)} />
        </Field>

        {to && (
          <div className="sm:col-span-2 grid gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-2">
            <div>
              <span className="flex items-center gap-1 font-medium text-slate-700">
                <Info className="h-4 w-4" aria-hidden /> Entry criteria
              </span>
              <p className="text-slate-600">{to.entryCriteria || '—'}</p>
            </div>
            <div>
              <span className="font-medium text-slate-700">Exit criteria</span>
              <p className="text-slate-600">{to.exitCriteria || '—'}</p>
            </div>
          </div>
        )}

        {direction.skipped.length > 0 && (
          <div className="sm:col-span-2 space-y-2">
            <Notice tone="warn">
              <span className="flex items-center gap-1 font-medium">
                <SkipForward className="h-4 w-4" aria-hidden /> This skips {direction.skipped.join(', ')}.
              </span>
            </Notice>
            <Checkbox label="Yes, I want to skip this stage" checked={confirmSkip} onChange={setConfirmSkip} />
          </div>
        )}
        {direction.backward && (
          <div className="sm:col-span-2">
            <Notice tone="warn">
              <span className="flex items-center gap-1 font-medium">
                <ArrowLeft className="h-4 w-4" aria-hidden /> Moving backwards needs a reason.
              </span>
            </Notice>
          </div>
        )}

        {to?.entryDateField && (
          <Field
            label={`${DATE_LABELS[to.entryDateField]}${to.entryDateField === to.requiredDateField ? ' (customer sign-off)' : ''}`}
            htmlFor="sc-entry"
            required={to.entryDateField === to.requiredDateField && !canOverride}
            hint={current[to.entryDateField] ? `Currently ${fmtDate(current[to.entryDateField])}` : undefined}
          >
            <Input id="sc-entry" type="date" max={today} value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
          </Field>
        )}
        {requiredMissing && to?.requiredDateField && (
          <Field label={DATE_LABELS[to.requiredDateField]} htmlFor="sc-req" required={!canOverride} hint={`"${to.name}" needs this date first`}>
            <Input id="sc-req" type="date" max={today} value={requiredDate} onChange={(e) => setRequiredDate(e.target.value)} />
          </Field>
        )}
        {to?.kind === 'ON_HOLD' && (
          <Field label="Agreed restart date" htmlFor="sc-restart" required>
            <Input id="sc-restart" type="date" value={restartDate} onChange={(e) => setRestartDate(e.target.value)} />
          </Field>
        )}

        <Field label="Note" htmlFor="sc-note" required className="sm:col-span-2">
          <Textarea id="sc-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened? e.g. PO received from customer" />
        </Field>
        {needsReason && (
          <Field label={to?.kind === 'ON_HOLD' ? 'Reason for hold' : to?.kind === 'DROPPED' ? 'Reason for dropping' : 'Reason for moving back'} htmlFor="sc-reason" required className="sm:col-span-2">
            <Textarea id="sc-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
        {canOverride && (
          <Field label="Admin override reason" htmlFor="sc-ovr" className="sm:col-span-2" hint={`Only if you must move without ${gateField ? DATE_LABELS[gateField] : 'the date'}. Recorded in history.`}>
            <Textarea id="sc-ovr" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
          </Field>
        )}
        {errors.length > 0 && (
          <div role="alert" className="sm:col-span-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            <ul className="list-disc pl-4">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}
        <button type="submit" className="hidden" />
      </form>
    </Dialog>
  );
}
