import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useStages, useUsers } from '../lib/hooks';
import { DATE_FIELDS, DATE_LABELS, type Customer, type DateField } from '../lib/types';
import { Button, Dialog, ErrorBox, Field, Input, Select, Textarea } from './ui';
import { useToast } from './toast';

export const SEGMENTS = ['Kraft', 'Writing & Printing', 'Duplex Board', 'Paperboard', 'Tissue', 'Newsprint', 'Coated / Speciality', 'Moulded Fibre', 'Other'];

type Loc = { plantName: string; city: string; state: string };
type FormState = {
  code: string;
  name: string;
  segment: string;
  stageId: string;
  internalOwnerId: string;
  salesOwnerId: string;
  nextAction: string;
  nextActionOwnerId: string;
  nextActionOwnerText: string;
  nextActionDue: string;
  remarks: string;
  dealValue: string;
  currency: string;
  poNumber: string;
  poDate: string;
  progressOverride: string;
  progressOverrideReason: string;
  locations: Loc[];
} & Record<DateField, string>;

function initial(c?: Customer): FormState {
  return {
    code: c?.code ?? '',
    name: c?.name ?? '',
    segment: c?.segment ?? '',
    stageId: '',
    internalOwnerId: c?.internalOwner ? String(c.internalOwner.id) : '',
    salesOwnerId: c?.salesOwner ? String(c.salesOwner.id) : '',
    nextAction: c?.nextAction ?? '',
    nextActionOwnerId: c?.nextActionOwner ? String(c.nextActionOwner.id) : '',
    nextActionOwnerText: c?.nextActionOwnerText ?? '',
    nextActionDue: c?.nextActionDue ?? '',
    remarks: c?.remarks ?? '',
    dealValue: c?.dealValue != null ? String(c.dealValue) : '',
    currency: c?.currency ?? 'INR',
    poNumber: c?.poNumber ?? '',
    poDate: c?.poDate ?? '',
    progressOverride: c?.progressOverride != null ? String(c.progressOverride) : '',
    progressOverrideReason: c?.progressOverrideReason ?? '',
    locations: c?.locations.length ? c.locations.map((l) => ({ plantName: l.plantName ?? '', city: l.city, state: l.state ?? '' })) : [{ plantName: '', city: '', state: '' }],
    ...(Object.fromEntries(DATE_FIELDS.map((f) => [f, (c?.[f] as string | null) ?? ''])) as Record<DateField, string>),
  };
}

const nul = (s: string) => (s.trim() === '' ? null : s.trim());
const num = (s: string) => (s.trim() === '' ? null : Number(s));

/** Create or edit a customer. Stage changes go through the stage-change dialog instead. */
export function CustomerFormDialog({ open, onOpenChange, customer }: { open: boolean; onOpenChange: (o: boolean) => void; customer?: Customer }) {
  const { data: users = [] } = useUsers();
  const { data: stages = [] } = useStages();
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const [f, setF] = useState<FormState>(initial(customer));
  const editing = !!customer;

  useEffect(() => {
    if (open) setF(initial(customer));
  }, [open, customer]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((x) => ({ ...x, [k]: v }));

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        name: f.name,
        segment: nul(f.segment),
        internalOwnerId: num(f.internalOwnerId),
        salesOwnerId: num(f.salesOwnerId),
        nextAction: nul(f.nextAction),
        nextActionOwnerId: num(f.nextActionOwnerId),
        nextActionOwnerText: f.nextActionOwnerId ? null : nul(f.nextActionOwnerText),
        nextActionDue: nul(f.nextActionDue),
        remarks: nul(f.remarks),
        dealValue: num(f.dealValue),
        currency: f.currency || 'INR',
        poNumber: nul(f.poNumber),
        poDate: nul(f.poDate),
        locations: f.locations.filter((l) => l.city.trim()).map((l) => ({ city: l.city.trim(), state: nul(l.state), plantName: nul(l.plantName) })),
        ...Object.fromEntries(DATE_FIELDS.map((d) => [d, nul(f[d])])),
      };
      if (f.code.trim()) body.code = f.code.trim().toUpperCase();
      if (editing) {
        body.progressOverride = num(f.progressOverride);
        body.progressOverrideReason = nul(f.progressOverrideReason);
        return api.patch<Customer>(`/customers/${customer!.id}`, body);
      }
      if (f.stageId) body.stageId = Number(f.stageId);
      return api.post<Customer>('/customers', body);
    },
    onSuccess: (c) => {
      void qc.invalidateQueries();
      toast(editing ? 'Customer saved' : `${c.name} added as ${c.code}`);
      onOpenChange(false);
      if (!editing) nav(`/customers/${c.id}`);
    },
  });

  const userOptions = (
    <>
      <option value="">— None —</option>
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
        </option>
      ))}
    </>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? `Edit ${customer!.name}` : 'Add customer'}
      wide
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!f.name.trim()}>
            {editing ? 'Save' : 'Add customer'}
          </Button>
        </>
      }
    >
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {save.error && <ErrorBox error={new Error(errorMessage(save.error))} />}
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-semibold text-slate-800">Customer</legend>
          <Field label="Customer name" htmlFor="cf-name" required className="sm:col-span-2">
            <Input id="cf-name" value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus />
          </Field>
          <Field label="Code" htmlFor="cf-code" hint={editing ? undefined : 'Leave blank to assign the next code'}>
            <Input id="cf-code" value={f.code} onChange={(e) => set('code', e.target.value)} placeholder="C011" />
          </Field>
          <Field label="Paper segment" htmlFor="cf-seg">
            <Select id="cf-seg" value={f.segment} onChange={(e) => set('segment', e.target.value)}>
              <option value="">—</option>
              {SEGMENTS.map((s) => (
                <option key={s}>{s}</option>
              ))}
              {f.segment && !SEGMENTS.includes(f.segment) && <option>{f.segment}</option>}
            </Select>
          </Field>
          {!editing && (
            <Field label="Starting stage" htmlFor="cf-stage">
              <Select id="cf-stage" value={f.stageId} onChange={(e) => set('stageId', e.target.value)}>
                <option value="">Discussion (default)</option>
                {stages
                  .filter((s) => s.active && s.kind === 'ACTIVE')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </Select>
            </Field>
          )}
          <Field label="Implementation manager (owner)" htmlFor="cf-owner">
            <Select id="cf-owner" value={f.internalOwnerId} onChange={(e) => set('internalOwnerId', e.target.value)}>
              {userOptions}
            </Select>
          </Field>
          <Field label="Sales owner" htmlFor="cf-sales">
            <Select id="cf-sales" value={f.salesOwnerId} onChange={(e) => set('salesOwnerId', e.target.value)}>
              {userOptions}
            </Select>
          </Field>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold text-slate-800">Plant locations</legend>
          {f.locations.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
              <Input aria-label="Plant name" placeholder="Plant (optional)" value={l.plantName} onChange={(e) => set('locations', f.locations.map((x, j) => (j === i ? { ...x, plantName: e.target.value } : x)))} />
              <Input aria-label="City" placeholder="City" value={l.city} onChange={(e) => set('locations', f.locations.map((x, j) => (j === i ? { ...x, city: e.target.value } : x)))} />
              <Input aria-label="State" placeholder="State" value={l.state} onChange={(e) => set('locations', f.locations.map((x, j) => (j === i ? { ...x, state: e.target.value } : x)))} />
              <Button type="button" variant="ghost" aria-label="Remove location" onClick={() => set('locations', f.locations.filter((_, j) => j !== i))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => set('locations', [...f.locations, { plantName: '', city: '', state: '' }])}>
            <Plus className="h-4 w-4" /> Add plant
          </Button>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-semibold text-slate-800">Next action</legend>
          <Field label="Next action" htmlFor="cf-na" className="sm:col-span-3">
            <Input id="cf-na" value={f.nextAction} onChange={(e) => set('nextAction', e.target.value)} placeholder="e.g. Schedule kick-off" />
          </Field>
          <Field label="Action owner" htmlFor="cf-nao">
            <Select id="cf-nao" value={f.nextActionOwnerId} onChange={(e) => set('nextActionOwnerId', e.target.value)}>
              {userOptions}
            </Select>
          </Field>
          {!f.nextActionOwnerId && (
            <Field label="…or someone outside the app" htmlFor="cf-naot">
              <Input id="cf-naot" value={f.nextActionOwnerText} onChange={(e) => set('nextActionOwnerText', e.target.value)} placeholder="e.g. Customer IT manager" />
            </Field>
          )}
          <Field label="Action due" htmlFor="cf-nad">
            <Input id="cf-nad" type="date" value={f.nextActionDue} onChange={(e) => set('nextActionDue', e.target.value)} />
          </Field>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-semibold text-slate-800">Key dates</legend>
          {DATE_FIELDS.map((d) => (
            <Field key={d} label={DATE_LABELS[d]} htmlFor={`cf-${d}`}>
              <Input id={`cf-${d}`} type="date" value={f[d]} onChange={(e) => set(d, e.target.value)} />
            </Field>
          ))}
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-4">
          <legend className="mb-2 text-sm font-semibold text-slate-800">Commercial</legend>
          <Field label="Deal value" htmlFor="cf-deal" className="sm:col-span-2">
            <Input id="cf-deal" type="number" min={0} step="1" value={f.dealValue} onChange={(e) => set('dealValue', e.target.value)} />
          </Field>
          <Field label="Currency" htmlFor="cf-cur">
            <Select id="cf-cur" value={f.currency} onChange={(e) => set('currency', e.target.value)}>
              {['INR', 'USD', 'EUR', 'GBP', 'AED'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <div />
          <Field label="PO number" htmlFor="cf-po" className="sm:col-span-2">
            <Input id="cf-po" value={f.poNumber} onChange={(e) => set('poNumber', e.target.value)} />
          </Field>
          <Field label="PO date" htmlFor="cf-pod">
            <Input id="cf-pod" type="date" value={f.poDate} onChange={(e) => set('poDate', e.target.value)} />
          </Field>
        </fieldset>

        <Field label="Remarks / risks" htmlFor="cf-rem">
          <Textarea id="cf-rem" value={f.remarks} onChange={(e) => set('remarks', e.target.value)} />
        </Field>

        {editing && (
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold text-slate-800">Percent complete override</legend>
            <Field label="Override %" htmlFor="cf-po%" hint={`Blank = stage default (${customer!.stage.name})`}>
              <Input id="cf-po%" type="number" min={0} max={100} value={f.progressOverride} onChange={(e) => set('progressOverride', e.target.value)} />
            </Field>
            <Field label="Reason for override" htmlFor="cf-por" required={!!f.progressOverride} className="sm:col-span-2">
              <Input id="cf-por" value={f.progressOverrideReason} onChange={(e) => set('progressOverrideReason', e.target.value)} disabled={!f.progressOverride} />
            </Field>
          </fieldset>
        )}
        <button type="submit" className="hidden" />
      </form>
    </Dialog>
  );
}
