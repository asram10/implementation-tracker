import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { useModules, useSettings, useStages } from '../../lib/hooks';
import { DATE_FIELDS, DATE_LABELS, type DateField, type Module, type Stage, type StageKind } from '../../lib/types';
import { Badge, Button, Card, Checkbox, Dialog, ErrorBox, Field, Input, Notice, Select, Spinner, Td, Textarea, Th } from '../../components/ui';
import { useToast } from '../../components/toast';

const KIND_LABEL: Record<StageKind, string> = { ACTIVE: 'Pipeline stage', COMPLETED: 'Completed (Done)', ON_HOLD: 'On hold (side status)', DROPPED: 'Dropped (side status)' };

function DateFieldSelect({ id, value, onChange }: { id: string; value: DateField | null; onChange: (v: DateField | null) => void }) {
  return (
    <Select id={id} value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as DateField | null)}>
      <option value="">— None —</option>
      {DATE_FIELDS.map((d) => (
        <option key={d} value={d}>
          {DATE_LABELS[d]}
        </option>
      ))}
    </Select>
  );
}

// ================================================================ Stages

export function StagesAdmin() {
  const { data: stages, isLoading } = useStages();
  const qc = useQueryClient();
  const toast = useToast();
  const [edit, setEdit] = useState<Stage | 'new' | null>(null);
  const blank: Omit<Stage, 'id'> = {
    name: '', kind: 'ACTIVE', sortOrder: 35, progressPercent: 50, entryCriteria: '', exitCriteria: '', targetDateField: null, daysFromField: null,
    entryDateField: null, requiredDateField: null, adminCanOverride: false, color: '#0ea5e9', active: true,
  };
  const [f, setF] = useState(blank);
  useEffect(() => {
    if (edit === 'new') setF(blank);
    else if (edit) setF(edit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit]);
  const save = useMutation({
    mutationFn: () => {
      const { name, kind, sortOrder, progressPercent, entryCriteria, exitCriteria, targetDateField, daysFromField, entryDateField, requiredDateField, adminCanOverride, color, active } = f;
      const body = { name, kind, sortOrder: Number(sortOrder), progressPercent: Number(progressPercent), entryCriteria, exitCriteria, targetDateField, daysFromField, entryDateField, requiredDateField, adminCanOverride, color, active };
      return edit === 'new' ? api.post('/admin/stages', body) : api.patch(`/admin/stages/${(edit as Stage).id}`, body);
    },
    onSuccess: () => {
      toast('Stage saved');
      setEdit(null);
      void qc.invalidateQueries();
    },
  });
  return (
    <Card
      title="Stages"
      actions={
        <Button size="sm" onClick={() => setEdit('new')}>
          <Plus className="h-4 w-4" /> Add stage
        </Button>
      }
      bodyClassName="p-0"
    >
      <div className="px-4 pt-3">
        <Notice>
          Stages match the Excel tracker's Rules sheet. Entry and exit criteria appear as guidance in the stage-change dialog. The <strong>RAG target date</strong> is compared with today to work out Red/Amber; <strong>days in stage</strong> counts from the chosen date.
        </Notice>
      </div>
      {isLoading && <Spinner />}
      <div className="overflow-x-auto p-4">
        <table className="w-full min-w-[900px]">
          <thead>
            <tr>
              <Th>Order</Th>
              <Th>Stage</Th>
              <Th>Kind</Th>
              <Th className="text-right">Progress</Th>
              <Th>RAG target date</Th>
              <Th>Days in stage from</Th>
              <Th>Needs before entry</Th>
              <Th>Status</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {stages?.map((s) => (
              <tr key={s.id} className="border-t border-slate-100">
                <Td className="tabular-nums">{s.sortOrder}</Td>
                <Td>
                  <span className="inline-flex items-center gap-2 font-medium">
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
                    {s.name}
                  </span>
                  <span className="block text-xs text-slate-500">
                    In: {s.entryCriteria} · Out: {s.exitCriteria}
                  </span>
                </Td>
                <Td className="text-xs">{KIND_LABEL[s.kind]}</Td>
                <Td className="text-right tabular-nums">{s.progressPercent}%</Td>
                <Td className="text-xs">{s.targetDateField ? DATE_LABELS[s.targetDateField] : '—'}</Td>
                <Td className="text-xs">{s.daysFromField ? DATE_LABELS[s.daysFromField] : '—'}</Td>
                <Td className="text-xs">
                  {s.requiredDateField ? DATE_LABELS[s.requiredDateField] : '—'}
                  {s.adminCanOverride && <span className="block text-slate-500">Admin can override</span>}
                </Td>
                <Td>{s.active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                <Td>
                  <Button size="sm" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setEdit(s)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Dialog
        open={edit !== null}
        onOpenChange={(o) => !o && setEdit(null)}
        title={edit === 'new' ? 'Add stage' : `Edit ${f.name}`}
        wide
        footer={
          <>
            <Button variant="outline" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!f.name.trim()}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-3">
          {save.error && (
            <div className="sm:col-span-3">
              <ErrorBox error={save.error} />
            </div>
          )}
          <Field label="Name" htmlFor="s-name" required>
            <Input id="s-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Kind" htmlFor="s-kind">
            <Select id="s-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as StageKind })}>
              {(Object.keys(KIND_LABEL) as StageKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Colour" htmlFor="s-color">
            <Input id="s-color" type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} />
          </Field>
          <Field label="Order" htmlFor="s-order" hint="Pipeline position (e.g. 35 sits between 30 and 40)">
            <Input id="s-order" type="number" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: Number(e.target.value) })} />
          </Field>
          <Field label="Default progress %" htmlFor="s-prog">
            <Input id="s-prog" type="number" min={0} max={100} value={f.progressPercent} onChange={(e) => setF({ ...f, progressPercent: Number(e.target.value) })} />
          </Field>
          <Field label="Status" htmlFor="s-active">
            <Select id="s-active" value={f.active ? 'y' : 'n'} onChange={(e) => setF({ ...f, active: e.target.value === 'y' })}>
              <option value="y">Active</option>
              <option value="n">Inactive</option>
            </Select>
          </Field>
          <Field label="Entry criteria" htmlFor="s-entry" className="sm:col-span-3">
            <Textarea id="s-entry" rows={2} value={f.entryCriteria} onChange={(e) => setF({ ...f, entryCriteria: e.target.value })} />
          </Field>
          <Field label="Exit criteria" htmlFor="s-exit" className="sm:col-span-3">
            <Textarea id="s-exit" rows={2} value={f.exitCriteria} onChange={(e) => setF({ ...f, exitCriteria: e.target.value })} />
          </Field>
          <Field label="RAG target date" htmlFor="s-target" hint="Red if passed, Amber if within the warning window">
            <DateFieldSelect id="s-target" value={f.targetDateField} onChange={(v) => setF({ ...f, targetDateField: v })} />
          </Field>
          <Field label="Days in stage from" htmlFor="s-days">
            <DateFieldSelect id="s-days" value={f.daysFromField} onChange={(v) => setF({ ...f, daysFromField: v })} />
          </Field>
          <Field label="Date set on entry" htmlFor="s-entrydate" hint="Offered in the stage-change dialog">
            <DateFieldSelect id="s-entrydate" value={f.entryDateField} onChange={(v) => setF({ ...f, entryDateField: v })} />
          </Field>
          <Field label="Date required before entry" htmlFor="s-req">
            <DateFieldSelect id="s-req" value={f.requiredDateField} onChange={(v) => setF({ ...f, requiredDateField: v })} />
          </Field>
          <div className="flex items-end sm:col-span-2">
            <Checkbox label="Admins may override the required date with a reason" checked={f.adminCanOverride} onChange={(v) => setF({ ...f, adminCanOverride: v })} />
          </div>
        </div>
      </Dialog>
    </Card>
  );
}

// ================================================================ Modules

export function ModulesAdmin() {
  const { data: modules, isLoading } = useModules();
  const qc = useQueryClient();
  const toast = useToast();
  const [edit, setEdit] = useState<Module | 'new' | null>(null);
  const [f, setF] = useState({ name: '', sortOrder: 100, active: true, aliases: '' });
  useEffect(() => {
    if (edit === 'new') setF({ name: '', sortOrder: (modules?.length ?? 0) * 10 + 10, active: true, aliases: '' });
    else if (edit) setF({ name: edit.name, sortOrder: edit.sortOrder, active: edit.active, aliases: edit.aliases.map((a) => a.alias).join(', ') });
  }, [edit, modules?.length]);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name, sortOrder: Number(f.sortOrder), active: f.active, aliases: f.aliases.split(',').map((a) => a.trim()).filter(Boolean) };
      return edit === 'new' ? api.post('/admin/modules', body) : api.patch(`/admin/modules/${(edit as Module).id}`, body);
    },
    onSuccess: () => {
      toast('Module saved');
      setEdit(null);
      void qc.invalidateQueries({ queryKey: ['modules'] });
    },
  });
  return (
    <Card
      title="Module master"
      actions={
        <Button size="sm" onClick={() => setEdit('new')}>
          <Plus className="h-4 w-4" /> Add module
        </Button>
      }
      bodyClassName="p-0"
    >
      <div className="px-4 pt-3">
        <Notice>Aliases let the Excel import match free-text names, e.g. "Sales" or "Smart Mill". Matching ignores upper/lower case.</Notice>
      </div>
      {isLoading && <Spinner />}
      <div className="overflow-x-auto p-4">
        <table className="w-full min-w-[640px]">
          <thead>
            <tr>
              <Th>Order</Th>
              <Th>Module</Th>
              <Th>Import aliases</Th>
              <Th>Status</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {modules?.map((m) => (
              <tr key={m.id} className="border-t border-slate-100">
                <Td className="tabular-nums">{m.sortOrder}</Td>
                <Td className="font-medium">{m.name}</Td>
                <Td className="text-xs text-slate-600">{m.aliases.map((a) => a.alias).join(', ')}</Td>
                <Td>{m.active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                <Td>
                  <Button size="sm" variant="ghost" aria-label={`Edit ${m.name}`} onClick={() => setEdit(m)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Dialog
        open={edit !== null}
        onOpenChange={(o) => !o && setEdit(null)}
        title={edit === 'new' ? 'Add module' : `Edit ${f.name}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!f.name.trim()}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {save.error && (
            <div className="sm:col-span-2">
              <ErrorBox error={save.error} />
            </div>
          )}
          <Field label="Name" htmlFor="m-name" required>
            <Input id="m-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Order" htmlFor="m-order">
            <Input id="m-order" type="number" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: Number(e.target.value) })} />
          </Field>
          <Field label="Aliases (comma-separated)" htmlFor="m-alias" className="sm:col-span-2">
            <Textarea id="m-alias" rows={2} value={f.aliases} onChange={(e) => setF({ ...f, aliases: e.target.value })} />
          </Field>
          <Checkbox label="Active (offered for new customers)" checked={f.active} onChange={(v) => setF({ ...f, active: v })} />
        </div>
      </Dialog>
    </Card>
  );
}

// ================================================================ Settings

export function SettingsAdmin() {
  const { data, isLoading } = useSettings();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState<Record<string, string>>({});
  useEffect(() => {
    if (data) setF(data);
  }, [data]);
  const save = useMutation({
    mutationFn: () => api.put('/admin/settings', f),
    onSuccess: () => {
      toast('Settings saved');
      void qc.invalidateQueries();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (isLoading || !data) return <Spinner />;
  const bool = (k: string, label: string) => <Checkbox label={label} checked={f[k] === 'true'} onChange={(v) => setF({ ...f, [k]: String(v) })} />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="RAG rules">
        <div className="space-y-3">
          <Field label="Amber warning window (days)" htmlFor="set-warn" hint="Amber when the stage target date or next-action due date is within this many days. Excel default: 7.">
            <Input id="set-warn" type="number" min={0} max={365} value={f.warnDays ?? ''} onChange={(e) => setF({ ...f, warnDays: e.target.value })} />
          </Field>
          <Field label="Stage ageing threshold (days)" htmlFor="set-age" hint="Default for the stage ageing report">
            <Input id="set-age" type="number" min={0} max={999} value={f.ageingThresholdDays ?? ''} onChange={(e) => setF({ ...f, ageingThresholdDays: e.target.value })} />
          </Field>
          <Notice>
            Red: stage target date or next-action due date has passed. Amber: either falls within the window, or the customer is On Hold. Done: Completed. Closed: Dropped. A blank date never makes a customer Amber.
          </Notice>
        </div>
      </Card>
      <Card title="In-app notifications">
        <div className="space-y-3">
          {bool('notifyStageChange', 'Stage changes (to owners, team and followers)')}
          {bool('notifyActionOverdue', 'Next action overdue')}
          {bool('notifyActionDueSoon', 'Next action due soon')}
          {bool('notifyMention', '@mentions in comments')}
          <Field label="“Due soon” means within (days)" htmlFor="set-due">
            <Input id="set-due" type="number" min={1} max={60} value={f.dueSoonDays ?? ''} onChange={(e) => setF({ ...f, dueSoonDays: e.target.value })} />
          </Field>
        </div>
      </Card>
      <div className="lg:col-span-2">
        <Button onClick={() => save.mutate()} loading={save.isPending}>
          Save settings
        </Button>
      </div>
    </div>
  );
}
