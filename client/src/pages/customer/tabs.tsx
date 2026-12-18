import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileText, Link2, Mail, MessageSquare, Pencil, Phone, Plus, Reply, Star, Trash2, Upload } from 'lucide-react';
import { api, download, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useModules, useUsers } from '../../lib/hooks';
import { fmtBytes, fmtDate, fmtDateTime, fmtMoney, MODULE_STATUS_LABEL, titleCase, todayIST } from '../../lib/format';
import {
  DATE_FIELDS,
  DATE_LABELS,
  type AuditRow,
  type CommentRow,
  type Contact,
  type CustomerDetail,
  type DocumentRow,
  type Issue,
  type ModuleStatus,
  type StageHistoryRow,
  type StatusUpdate,
  type Task,
} from '../../lib/types';
import { Badge, Button, Card, Checkbox, cn, Dialog, Empty, ErrorBox, Field, Input, Notice, PriorityBadge, RagBadge, Select, Spinner, Td, Textarea, Th } from '../../components/ui';
import { Gantt, customerToRow } from '../../components/Gantt';
import { useToast } from '../../components/toast';

const nul = (s: string) => (s.trim() === '' ? null : s.trim());
const num = (s: string) => (s === '' ? null : Number(s));

function useInvalidate(id: number) {
  const qc = useQueryClient();
  return (...keys: string[]) => {
    for (const k of keys) void qc.invalidateQueries({ queryKey: [k, id] });
    void qc.invalidateQueries({ queryKey: ['customer', id] });
    void qc.invalidateQueries({ queryKey: ['activity', id] });
    void qc.invalidateQueries({ queryKey: ['customers'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

function UserSelect({ id, value, onChange, label = '— None —' }: { id?: string; value: string; onChange: (v: string) => void; label?: string }) {
  const { data: users = [] } = useUsers();
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{label}</option>
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
        </option>
      ))}
    </Select>
  );
}

// ================================================================ Overview

export function OverviewTab({ c }: { c: CustomerDetail }) {
  const toast = useToast();
  const invalidate = useInvalidate(c.id);
  const logoRef = useRef<HTMLInputElement>(null);
  const uploadLogo = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append('file', f);
      return api.post(`/customers/${c.id}/logo`, fd);
    },
    onSuccess: () => {
      toast('Logo updated');
      invalidate();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {c.stage.kind === 'ON_HOLD' && (
          <Notice tone="warn">
            <strong>On hold:</strong> {c.onHoldReason} {c.restartDate && <>· Agreed restart {fmtDate(c.restartDate)}</>}
          </Notice>
        )}
        {c.stage.kind === 'DROPPED' && (
          <Notice tone="warn">
            <strong>Dropped:</strong> {c.droppedReason}
          </Notice>
        )}
        <Card title="Next action">
          {c.nextAction ? (
            <div className="space-y-1">
              <p className="text-base font-medium">{c.nextAction}</p>
              <p className={cn('text-sm', c.nextActionOverdue ? 'font-semibold text-red-700' : 'text-slate-600')}>
                {c.nextActionOwner?.name ?? c.nextActionOwnerText ?? 'No owner'} · Due {fmtDate(c.nextActionDue) || '—'}
                {c.nextActionOverdue && ' · Overdue'}
              </p>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No next action set{c.canEdit ? '. Use Edit to add one.' : '.'}</p>
          )}
        </Card>
        <Card title="Latest status update">
          {c.latestUpdate ? (
            <div className="space-y-1 text-sm">
              <div className="flex items-center gap-2">
                <RagBadge rag={c.latestUpdate.rag} />
                <span className="text-slate-500">
                  {fmtDate(c.latestUpdate.date)} by {c.latestUpdate.author.name}
                </span>
              </div>
              <p className="whitespace-pre-wrap">{c.latestUpdate.summary}</p>
              {c.latestUpdate.nextSteps && (
                <p className="whitespace-pre-wrap text-slate-600">
                  <strong>Next steps:</strong> {c.latestUpdate.nextSteps}
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-500">No status updates yet.</p>
          )}
        </Card>
        <Card title="Remarks / risks">
          <p className="whitespace-pre-wrap text-sm">{c.remarks || <span className="text-slate-500">None</span>}</p>
        </Card>
        <Card title="Key dates" bodyClassName="p-0">
          <table className="w-full">
            <thead>
              <tr>
                <Th>Milestone</Th>
                <Th>Planned</Th>
                <Th>Actual</Th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-slate-100">
                <Td>Discussion started</Td>
                <Td>—</Td>
                <Td>{fmtDate(c.discussionStarted) || '—'}</Td>
              </tr>
              {(
                [
                  ['Approval', c.approvalPlanned, c.approvalActual],
                  ['Implementation start', c.implStartPlanned, c.implStartActual],
                  ['Completion (sign-off)', c.completionPlanned, c.completionActual],
                ] as const
              ).map(([l, p, a]) => (
                <tr key={l} className="border-t border-slate-100">
                  <Td>{l}</Td>
                  <Td>{fmtDate(p) || '—'}</Td>
                  <Td>{fmtDate(a) || '—'}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
      <div className="space-y-4">
        <Card title="Details">
          <dl className="space-y-2 text-sm">
            {(
              [
                ['Segment', c.segment],
                ['Locations', c.locations.map((l) => [l.plantName, l.city, l.state].filter(Boolean).join(', ')).join(' · ')],
                ['Implementation manager', c.internalOwner?.name],
                ['Sales owner', c.salesOwner?.name],
                ['Deal value', fmtMoney(c.dealValue, c.currency)],
                ['PO number', c.poNumber],
                ['PO date', fmtDate(c.poDate)],
              ] as [string, string | null | undefined][]
            ).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[130px_1fr] gap-2">
                <dt className="text-slate-500">{k}</dt>
                <dd className="font-medium">{v || '—'}</dd>
              </div>
            ))}
          </dl>
          {c.canEdit && (
            <>
              <input ref={logoRef} type="file" accept=".png,.jpg,.jpeg,.webp,.gif" className="hidden" onChange={(e) => e.target.files?.[0] && uploadLogo.mutate(e.target.files[0])} />
              <Button variant="outline" size="sm" className="mt-3" onClick={() => logoRef.current?.click()} loading={uploadLogo.isPending}>
                <Upload className="h-4 w-4" /> {c.hasLogo ? 'Change logo' : 'Upload logo'}
              </Button>
            </>
          )}
        </Card>
        <TeamCard c={c} />
      </div>
    </div>
  );
}

function TeamCard({ c }: { c: CustomerDetail }) {
  const { data: users = [] } = useUsers();
  const toast = useToast();
  const invalidate = useInvalidate(c.id);
  const [editing, setEditing] = useState(false);
  const [sel, setSel] = useState<number[]>([]);
  useEffect(() => setSel(c.members.map((m) => m.id)), [c.members]);
  const save = useMutation({
    mutationFn: () => api.put(`/customers/${c.id}/members`, sel.map((userId) => ({ userId }))),
    onSuccess: () => {
      toast('Team updated');
      setEditing(false);
      invalidate();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Card
      title="Team members"
      actions={
        c.canEdit && !editing ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" /> Edit
          </Button>
        ) : undefined
      }
    >
      {!editing ? (
        c.members.length ? (
          <ul className="space-y-1 text-sm">
            {c.members.map((m) => (
              <li key={m.id}>
                {m.name} <span className="text-xs text-slate-500">({m.role?.toLowerCase()})</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No team members. Owners can edit without being listed here.</p>
        )
      ) : (
        <div className="space-y-2">
          <div className="max-h-56 space-y-1 overflow-y-auto">
            {users
              .filter((u) => u.role !== 'VIEWER')
              .map((u) => (
                <div key={u.id}>
                  <Checkbox label={u.name} checked={sel.includes(u.id)} onChange={(v) => setSel(v ? [...sel, u.id] : sel.filter((x) => x !== u.id))} />
                </div>
              ))}
          </div>
          <p className="text-xs text-slate-500">Team members who are Editors can update this customer.</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => save.mutate()} loading={save.isPending}>
              Save
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ================================================================ Timeline

export function TimelineTab({ c }: { c: CustomerDetail }) {
  const hist = useQuery({ queryKey: ['history', c.id], queryFn: () => api.get<StageHistoryRow[]>(`/customers/${c.id}/history`) });
  return (
    <div className="space-y-4">
      <Card title="Planned vs actual">
        <Gantt rows={[customerToRow(c)]} />
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[480px]">
            <thead>
              <tr>
                {DATE_FIELDS.map((d) => (
                  <Th key={d}>{DATE_LABELS[d]}</Th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {DATE_FIELDS.map((d) => (
                  <Td key={d}>{fmtDate(c[d]) || '—'}</Td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Stage history" actions={<span className="text-xs text-slate-500">Permanent record; corrections add new entries</span>}>
        {hist.isLoading && <Spinner />}
        <ol className="relative space-y-4 border-l-2 border-slate-200 pl-5">
          {[...(hist.data ?? [])].reverse().map((h) => (
            <li key={h.id} className="relative">
              <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-brand-500" aria-hidden />
              <p className="text-sm font-medium">
                {h.fromStage ? `${h.fromStage.name} → ` : ''}
                {h.toStage.name}
                {h.isBackward && (
                  <Badge tone="amber" className="ml-2">
                    Moved back
                  </Badge>
                )}
                {h.isOverride && (
                  <Badge tone="red" className="ml-2">
                    Admin override
                  </Badge>
                )}
              </p>
              <p className="text-xs text-slate-500">
                {fmtDate(h.changeDate)} · {h.changedBy?.name ?? h.changedByText ?? 'Unknown'}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{h.note}</p>
              {h.reason && <p className="text-sm text-slate-600">Reason: {h.reason}</p>}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

// ================================================================ Modules

export function ModulesTab({ c }: { c: CustomerDetail }) {
  const { data: modules = [] } = useModules();
  const toast = useToast();
  const invalidate = useInvalidate(c.id);
  const cm = useQuery({ queryKey: ['modules', c.id], queryFn: () => api.get<{ moduleId: number; status: ModuleStatus; notes: string | null; updatedAt: string }[]>(`/customers/${c.id}/modules`) });
  const [state, setState] = useState<Record<number, { inScope: boolean; status: ModuleStatus; notes: string }>>({});
  useEffect(() => {
    if (!cm.data) return;
    const s: typeof state = {};
    for (const m of modules) {
      const x = cm.data.find((r) => r.moduleId === m.id);
      s[m.id] = { inScope: !!x, status: x?.status ?? 'NOT_STARTED', notes: x?.notes ?? '' };
    }
    setState(s);
  }, [cm.data, modules]);
  const save = useMutation({
    mutationFn: () =>
      api.put(
        `/customers/${c.id}/modules`,
        Object.entries(state)
          .filter(([, v]) => v.inScope)
          .map(([k, v]) => ({ moduleId: Number(k), status: v.status, notes: nul(v.notes) })),
      ),
    onSuccess: () => {
      toast('Modules saved');
      invalidate('modules');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (cm.isLoading) return <Spinner />;
  const shown = modules.filter((m) => m.active || state[m.id]?.inScope);
  const statusTone = (s: ModuleStatus) => (s === 'LIVE' ? 'green' : s === 'UAT' ? 'purple' : s === 'IN_PROGRESS' ? 'blue' : 'slate');
  return (
    <Card
      title="Modules in scope"
      actions={
        c.canEdit && (
          <Button size="sm" onClick={() => save.mutate()} loading={save.isPending}>
            Save modules
          </Button>
        )
      }
      bodyClassName="p-0"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead>
            <tr>
              <Th>In scope</Th>
              <Th>Module</Th>
              <Th>Status</Th>
              <Th>Notes</Th>
            </tr>
          </thead>
          <tbody>
            {shown
              .filter((m) => c.canEdit || state[m.id]?.inScope)
              .map((m) => {
                const s = state[m.id] ?? { inScope: false, status: 'NOT_STARTED' as ModuleStatus, notes: '' };
                const set = (p: Partial<typeof s>) => setState((x) => ({ ...x, [m.id]: { ...s, ...p } }));
                return (
                  <tr key={m.id} className="border-t border-slate-100">
                    <Td>
                      <input type="checkbox" className="h-4 w-4 accent-brand-700" aria-label={`${m.name} in scope`} checked={s.inScope} disabled={!c.canEdit} onChange={(e) => set({ inScope: e.target.checked })} />
                    </Td>
                    <Td className="font-medium">{m.name}</Td>
                    <Td>
                      {c.canEdit ? (
                        <Select aria-label={`${m.name} status`} className="h-8 w-36" value={s.status} disabled={!s.inScope} onChange={(e) => set({ status: e.target.value as ModuleStatus })}>
                          {(['NOT_STARTED', 'IN_PROGRESS', 'UAT', 'LIVE'] as ModuleStatus[]).map((x) => (
                            <option key={x} value={x}>
                              {MODULE_STATUS_LABEL[x]}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Badge tone={statusTone(s.status)}>{MODULE_STATUS_LABEL[s.status]}</Badge>
                      )}
                    </Td>
                    <Td>
                      {c.canEdit ? <Input aria-label={`${m.name} notes`} className="h-8" value={s.notes} disabled={!s.inScope} onChange={(e) => set({ notes: e.target.value })} /> : s.notes}
                    </Td>
                  </tr>
                );
              })}
          </tbody>
        </table>
        {!c.canEdit && !Object.values(state).some((s) => s.inScope) && <p className="px-4 py-6 text-center text-sm text-slate-500">No modules in scope yet.</p>}
      </div>
    </Card>
  );
}

// ================================================================ Tasks & milestones

const TASK_STATUS = ['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED', 'DONE'] as const;
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const PHASE_SUGGESTIONS = ['Requirement sign-off', 'Master data', 'Configuration', 'Integrations', 'UAT', 'Training', 'Go-live'];

function TaskDialog({ c, task, tasks, open, onOpenChange }: { c: CustomerDetail; task: Task | null; tasks: Task[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  const toast = useToast();
  const invalidate = useInvalidate(c.id);
  const blank = { title: '', description: '', phase: '', isMilestone: false, ownerId: '', startDate: '', dueDate: '', status: 'NOT_STARTED', priority: 'MEDIUM', dependsOnId: '' };
  const [f, setF] = useState(blank);
  useEffect(() => {
    if (open)
      setF(
        task
          ? {
              title: task.title,
              description: task.description ?? '',
              phase: task.phase ?? '',
              isMilestone: task.isMilestone,
              ownerId: task.ownerId ? String(task.ownerId) : '',
              startDate: task.startDate ?? '',
              dueDate: task.dueDate ?? '',
              status: task.status,
              priority: task.priority,
              dependsOnId: task.dependsOnId ? String(task.dependsOnId) : '',
            }
          : blank,
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task]);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: f.title,
        description: nul(f.description),
        phase: nul(f.phase),
        isMilestone: f.isMilestone,
        ownerId: num(f.ownerId),
        startDate: nul(f.startDate),
        dueDate: nul(f.dueDate),
        status: f.status,
        priority: f.priority,
        dependsOnId: num(f.dependsOnId),
      };
      return task ? api.patch(`/tasks/${task.id}`, body) : api.post(`/customers/${c.id}/tasks`, body);
    },
    onSuccess: () => {
      toast(task ? 'Task saved' : 'Task added');
      invalidate('tasks');
      onOpenChange(false);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={task ? 'Edit task' : 'Add task or milestone'}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!f.title.trim()}>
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
        <Field label="Title" htmlFor="t-title" required className="sm:col-span-2">
          <Input id="t-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus />
        </Field>
        <Field label="Phase / sub-phase" htmlFor="t-phase">
          <Input id="t-phase" list="phase-list" value={f.phase} onChange={(e) => setF({ ...f, phase: e.target.value })} />
          <datalist id="phase-list">
            {PHASE_SUGGESTIONS.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </Field>
        <Field label="Owner" htmlFor="t-owner">
          <UserSelect id="t-owner" value={f.ownerId} onChange={(v) => setF({ ...f, ownerId: v })} />
        </Field>
        <Field label="Start date" htmlFor="t-start">
          <Input id="t-start" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </Field>
        <Field label="Due date" htmlFor="t-due">
          <Input id="t-due" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        </Field>
        <Field label="Status" htmlFor="t-status">
          <Select id="t-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            {TASK_STATUS.map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Priority" htmlFor="t-prio">
          <Select id="t-prio" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>
            {PRIORITIES.map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Depends on" htmlFor="t-dep" className="sm:col-span-2">
          <Select id="t-dep" value={f.dependsOnId} onChange={(e) => setF({ ...f, dependsOnId: e.target.value })}>
            <option value="">— None —</option>
            {tasks
              .filter((t) => t.id !== task?.id)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Description" htmlFor="t-desc" className="sm:col-span-2">
          <Textarea id="t-desc" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Checkbox label="This is a milestone" checked={f.isMilestone} onChange={(v) => setF({ ...f, isMilestone: v })} />
        </div>
      </div>
    </Dialog>
  );
}

export function TasksTab({ c }: { c: CustomerDetail }) {
  const toast = useToast();
  const invalidate = useInvalidate(c.id);
  const q = useQuery({ queryKey: ['tasks', c.id], queryFn: () => api.get<Task[]>(`/customers/${c.id}/tasks`) });
  const [edit, setEdit] = useState<Task | null | 'new'>(null);
  const [showDone, setShowDone] = useState(true);
  const today = todayIST();
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) => api.patch(`/tasks/${id}`, body),
    onSuccess: () => invalidate('tasks'),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/tasks/${id}`),
    onSuccess: () => {
      toast('Task deleted');
      invalidate('tasks');
    },
  });
  const rows = (q.data ?? []).filter((t) => showDone || t.status !== 'DONE');
  return (
    <Card
      title="Tasks and milestones"
      actions={
        <>
          <Checkbox label="Show done" checked={showDone} onChange={setShowDone} />
          {c.canEdit && (
            <Button size="sm" onClick={() => setEdit('new')}>
              <Plus className="h-4 w-4" /> Add
            </Button>
          )}
        </>
      }
      bodyClassName="p-0"
    >
      {q.isLoading && <Spinner />}
      {q.data && !rows.length && <div className="p-4"><Empty>No tasks yet.</Empty></div>}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr>
                <Th>Task</Th>
                <Th>Phase</Th>
                <Th>Owner</Th>
                <Th>Start</Th>
                <Th>Due</Th>
                <Th>Priority</Th>
                <Th>Status</Th>
                {c.canEdit && <Th />}
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const overdue = t.status !== 'DONE' && !!t.dueDate && t.dueDate < today;
                return (
                  <tr key={t.id} className="border-t border-slate-100">
                    <Td>
                      <span className="font-medium">
                        {t.isMilestone && <Star className="mr-1 inline h-3.5 w-3.5 fill-amber-400 text-amber-600" aria-label="Milestone" />}
                        {t.title}
                      </span>
                      {t.dependsOn && <span className="block text-xs text-slate-500">After: {t.dependsOn.title}</span>}
                    </Td>
                    <Td>{t.phase}</Td>
                    <Td>{t.owner?.name}</Td>
                    <Td className="whitespace-nowrap">{fmtDate(t.startDate)}</Td>
                    <Td className={cn('whitespace-nowrap', overdue && 'font-semibold text-red-700')}>
                      {fmtDate(t.dueDate)}
                      {overdue && ' (overdue)'}
                    </Td>
                    <Td>
                      <PriorityBadge p={t.priority} />
                    </Td>
                    <Td>
                      {c.canEdit ? (
                        <Select aria-label={`Status of ${t.title}`} className="h-8 w-32" value={t.status} onChange={(e) => patch.mutate({ id: t.id, body: { status: e.target.value } })}>
                          {TASK_STATUS.map((s) => (
                            <option key={s} value={s}>
                              {titleCase(s)}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        titleCase(t.status)
                      )}
                    </Td>
                    {c.canEdit && (
                      <Td className="whitespace-nowrap">
                        <Button size="sm" variant="ghost" aria-label={`Edit ${t.title}`} onClick={() => setEdit(t)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="ghost" aria-label={`Delete ${t.title}`} onClick={() => confirm(`Delete task "${t.title}"?`) && del.mutate(t.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </Td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <TaskDialog c={c} task={edit === 'new' ? null : edit} tasks={q.data ?? []} open={edit !== null} onOpenChange={(o) => !o && setEdit(null)} />
    </Card>
  );
}

// ================================================================ Issues / blockers / risks

const ISSUE_STATUS = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;

function IssueDialog({ c, issue, open, onOpenChange }: { c: CustomerDetail; issue: Issue | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const toast = useToast();
  const invalidate = useInvalidate(c.id);
  const blank = { type: 'ISSUE', title: '', description: '', severity: 'MEDIUM', ownerId: '', dueDate: '', status: 'OPEN', resolutionNotes: '' };
  const [f, setF] = useState(blank);
  useEffect(() => {
    if (open)
      setF(
        issue
          ? {
              type: issue.type,
              title: issue.title,
              description: issue.description ?? '',
              severity: issue.severity,
              ownerId: issue.ownerId ? String(issue.ownerId) : '',
              dueDate: issue.dueDate ?? '',
              status: issue.status,
              resolutionNotes: issue.resolutionNotes ?? '',
            }
          : blank,
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, issue]);
  const save = useMutation({
    mutationFn: () => {
      const body = { type: f.type, title: f.title, description: nul(f.description), severity: f.severity, ownerId: num(f.ownerId), dueDate: nul(f.dueDate), status: f.status, resolutionNotes: nul(f.resolutionNotes) };
      return issue ? api.patch(`/issues/${issue.id}`, body) : api.post(`/customers/${c.id}/issues`, body);
    },
    onSuccess: () => {
      toast(issue ? 'Saved' : 'Raised');
      invalidate('issues');
      onOpenChange(false);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={issue ? 'Edit issue' : 'Raise an issue, blocker or risk'}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!f.title.trim()}>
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
        <Field label="Type" htmlFor="i-type">
          <Select id="i-type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            <option value="ISSUE">Issue</option>
            <option value="BLOCKER">Blocker</option>
            <option value="RISK">Risk</option>
          </Select>
        </Field>
        <Field label="Severity" htmlFor="i-sev">
          <Select id="i-sev" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>
            {PRIORITIES.map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Title" htmlFor="i-title" required className="sm:col-span-2">
          <Input id="i-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus />
        </Field>
        <Field label="Owner" htmlFor="i-owner">
          <UserSelect id="i-owner" value={f.ownerId} onChange={(v) => setF({ ...f, ownerId: v })} />
        </Field>
        <Field label="Due date" htmlFor="i-due">
          <Input id="i-due" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        </Field>
        <Field label="Status" htmlFor="i-status">
          <Select id="i-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            {ISSUE_STATUS.map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Description" htmlFor="i-desc" className="sm:col-span-2">
          <Textarea id="i-desc" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <Field label="Resolution notes" htmlFor="i-res" className="sm:col-span-2">
          <Textarea id="i-res" value={f.resolutionNotes} onChange={(e) => setF({ ...f, resolutionNotes: e.target.value })} />
        </Field>
      </div>
    </Dialog>
  );
}

export function IssuesTab({ c }: { c: CustomerDetail }) {
  const toast = useToast();
  const invalidate = useInvalidate(c.id);
  const q = useQuery({ queryKey: ['issues', c.id], queryFn: () => api.get<Issue[]>(`/customers/${c.id}/issues`) });
  const [edit, setEdit] = useState<Issue | null | 'new'>(null);
  const [openOnly, setOpenOnly] = useState(true);
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/issues/${id}`),
    onSuccess: () => {
      toast('Deleted');
      invalidate('issues');
    },
  });
  const rows = (q.data ?? []).filter((i) => !openOnly || i.status === 'OPEN' || i.status === 'IN_PROGRESS');
  const typeTone = (t: string) => (t === 'BLOCKER' ? 'red' : t === 'RISK' ? 'amber' : 'blue');
  return (
    <Card
      title="Issues, blockers and risks"
      actions={
        <>
          <Checkbox label="Open only" checked={openOnly} onChange={setOpenOnly} />
          {c.canEdit && (
            <Button size="sm" onClick={() => setEdit('new')}>
              <Plus className="h-4 w-4" /> Raise
            </Button>
          )}
        </>
      }
      bodyClassName="p-0"
    >
      {q.isLoading && <Spinner />}
      {q.data && !rows.length && <div className="p-4"><Empty>{openOnly ? 'No open issues.' : 'No issues recorded.'}</Empty></div>}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr>
                <Th>Type</Th>
                <Th>Title</Th>
                <Th>Severity</Th>
                <Th>Owner</Th>
                <Th>Raised by</Th>
                <Th>Due</Th>
                <Th>Status</Th>
                {c.canEdit && <Th />}
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id} className="border-t border-slate-100">
                  <Td>
                    <Badge tone={typeTone(i.type)}>{titleCase(i.type)}</Badge>
                  </Td>
                  <Td>
                    <span className="font-medium">{i.title}</span>
                    {i.description && <span className="block text-xs text-slate-600">{i.description}</span>}
                    {i.resolutionNotes && <span className="block text-xs text-green-700">Resolution: {i.resolutionNotes}</span>}
                  </Td>
                  <Td>
                    <PriorityBadge p={i.severity} />
                  </Td>
                  <Td>{i.owner?.name}</Td>
                  <Td>{i.raisedBy?.name}</Td>
                  <Td className="whitespace-nowrap">{fmtDate(i.dueDate)}</Td>
                  <Td>{titleCase(i.status)}</Td>
                  {c.canEdit && (
                    <Td className="whitespace-nowrap">
                      <Button size="sm" variant="ghost" aria-label={`Edit ${i.title}`} onClick={() => setEdit(i)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={`Delete ${i.title}`} onClick={() => confirm(`Delete "${i.title}"?`) && del.mutate(i.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </Td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <IssueDialog c={c} issue={edit === 'new' ? null : edit} open={edit !== null} onOpenChange={(o) => !o && setEdit(null)} />
    </Card>
  );
}

// ================================================================ Weekly status updates

export function UpdatesTab({ c }: { c: CustomerDetail }) {
  const { user, isAdmin } = useAuth();
  const toast = useToast();
  const invalidate = useInvalidate(c.id);
  const q = useQuery({ queryKey: ['updates', c.id], queryFn: () => api.get<StatusUpdate[]>(`/customers/${c.id}/updates`) });
  const [f, setF] = useState({ updateDate: todayIST(), rag: c.rag === 'RED' ? 'RED' : c.rag === 'AMBER' ? 'AMBER' : 'GREEN', summary: '', nextSteps: '' });
  const add = useMutation({
    mutationFn: () => api.post(`/customers/${c.id}/updates`, { ...f, nextSteps: nul(f.nextSteps) }),
    onSuccess: () => {
      toast('Status update logged');
      setF({ ...f, summary: '', nextSteps: '' });
      invalidate('updates');
    },
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/updates/${id}`),
    onSuccess: () => invalidate('updates'),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {c.canEdit && (
        <Card title="Log weekly update" className="lg:order-2">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              add.mutate();
            }}
          >
            {add.error && <ErrorBox error={add.error} />}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date" htmlFor="u-date">
                <Input id="u-date" type="date" max={todayIST()} value={f.updateDate} onChange={(e) => setF({ ...f, updateDate: e.target.value })} />
              </Field>
              <Field label="RAG" htmlFor="u-rag">
                <Select id="u-rag" value={f.rag} onChange={(e) => setF({ ...f, rag: e.target.value })}>
                  <option value="GREEN">Green</option>
                  <option value="AMBER">Amber</option>
                  <option value="RED">Red</option>
                </Select>
              </Field>
            </div>
            <Field label="Update" htmlFor="u-sum" required>
              <Textarea id="u-sum" rows={4} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} placeholder="What happened this week?" />
            </Field>
            <Field label="Next steps" htmlFor="u-next">
              <Textarea id="u-next" rows={2} value={f.nextSteps} onChange={(e) => setF({ ...f, nextSteps: e.target.value })} />
            </Field>
            <Button type="submit" loading={add.isPending} disabled={!f.summary.trim()}>
              Save update
            </Button>
          </form>
        </Card>
      )}
      <div className={cn('space-y-3', c.canEdit ? 'lg:col-span-2' : 'lg:col-span-3')}>
        {q.isLoading && <Spinner />}
        {q.data?.length === 0 && <Empty>No status updates yet.</Empty>}
        {q.data?.map((u) => (
          <article key={u.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <header className="flex flex-wrap items-center gap-2">
              <RagBadge rag={u.rag} />
              <span className="text-sm font-medium">{fmtDate(u.updateDate)}</span>
              <span className="text-sm text-slate-500">by {u.author.name}</span>
              <span className="flex-1" />
              {c.canEdit && (isAdmin || u.authorId === user?.id) && (
                <Button size="sm" variant="ghost" aria-label="Delete update" onClick={() => confirm('Delete this update?') && del.mutate(u.id)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </header>
            <p className="mt-2 whitespace-pre-wrap text-sm">{u.summary}</p>
            {u.nextSteps && (
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">
                <strong>Next steps:</strong> {u.nextSteps}
              </p>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}

// ================================================================ Documents

const DOC_CATEGORIES = ['BRD', 'Implementation Plan', 'MOM', 'Sign-off', 'Deployment Architecture', 'Other'];

export function DocumentsTab({ c }: { c: CustomerDetail }) {
  const toast = useToast();
  const invalidate = useInvalidate(c.id);
  const q = useQuery({ queryKey: ['documents', c.id], queryFn: () => api.get<DocumentRow[]>(`/customers/${c.id}/documents`) });
  const [mode, setMode] = useState<'file' | 'link'>('file');
  const [f, setF] = useState({ category: 'BRD', title: '', url: '' });
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const add = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('category', f.category);
      if (f.title.trim()) fd.append('title', f.title.trim());
      if (mode === 'file' && file) fd.append('file', file);
      if (mode === 'link') fd.append('url', f.url.trim());
      return api.post(`/customers/${c.id}/documents`, fd);
    },
    onSuccess: () => {
      toast('Document added');
      setF({ ...f, title: '', url: '' });
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      invalidate('documents');
    },
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/documents/${id}`),
    onSuccess: () => invalidate('documents'),
  });
  const grouped = useMemo(() => {
    const m = new Map<string, DocumentRow[]>();
    for (const d of q.data ?? []) m.set(d.category, [...(m.get(d.category) ?? []), d]);
    return [...m.entries()].sort((a, b) => DOC_CATEGORIES.indexOf(a[0]) - DOC_CATEGORIES.indexOf(b[0]));
  }, [q.data]);
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {c.canEdit && (
        <Card title="Add document" className="lg:order-2">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              add.mutate();
            }}
          >
            {add.error && <ErrorBox error={add.error} />}
            <div className="flex gap-1 rounded-md bg-slate-100 p-1" role="radiogroup" aria-label="Document type">
              {(['file', 'link'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => setMode(m)}
                  className={cn('flex-1 rounded px-2 py-1.5 text-sm font-medium', mode === m ? 'bg-white shadow-sm' : 'text-slate-600')}
                >
                  {m === 'file' ? 'Upload file' : 'Paste link'}
                </button>
              ))}
            </div>
            <Field label="Category" htmlFor="d-cat">
              <Select id="d-cat" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                {DOC_CATEGORIES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            </Field>
            <Field label="Title" htmlFor="d-title" hint={mode === 'file' ? 'Blank = file name' : undefined} required={mode === 'link'}>
              <Input id="d-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
            </Field>
            {mode === 'file' ? (
              <Field label="File" htmlFor="d-file" hint="PDF, Word, Excel or image">
                <input
                  ref={fileRef}
                  id="d-file"
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.webp"
                  className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </Field>
            ) : (
              <Field label="Link (SharePoint / Drive)" htmlFor="d-url">
                <Input id="d-url" type="url" placeholder="https://…" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />
              </Field>
            )}
            <Button type="submit" loading={add.isPending} disabled={mode === 'file' ? !file : !f.url.trim() || !f.title.trim()}>
              Add
            </Button>
          </form>
        </Card>
      )}
      <div className={cn('space-y-4', c.canEdit ? 'lg:col-span-2' : 'lg:col-span-3')}>
        {q.isLoading && <Spinner />}
        {q.data?.length === 0 && <Empty>No documents yet.</Empty>}
        {grouped.map(([cat, docs]) => (
          <Card key={cat} title={cat} bodyClassName="p-0">
            <ul>
              {docs.map((d) => (
                <li key={d.id} className="flex items-center gap-3 border-t border-slate-100 px-4 py-2 first:border-t-0">
                  {d.kind === 'FILE' ? <FileText className="h-5 w-5 shrink-0 text-slate-500" aria-hidden /> : <Link2 className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />}
                  <div className="min-w-0 flex-1">
                    {d.kind === 'FILE' ? (
                      <button className="truncate text-left text-sm font-medium text-brand-700 hover:underline" onClick={() => void download(`/documents/${d.id}/download`).catch((e) => toast(errorMessage(e), 'error'))}>
                        {d.title}
                      </button>
                    ) : (
                      <a href={d.url!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 truncate text-sm font-medium text-brand-700 hover:underline">
                        {d.title} <ExternalLink className="h-3 w-3" aria-hidden />
                      </a>
                    )}
                    <p className="text-xs text-slate-500">
                      {d.kind === 'FILE' ? `${d.originalName} · ${fmtBytes(d.sizeBytes)} · ` : ''}
                      {d.uploadedBy.name} · {fmtDate(d.createdAt)}
                    </p>
                  </div>
                  {c.canEdit && (
                    <Button size="sm" variant="ghost" aria-label={`Delete ${d.title}`} onClick={() => confirm(`Delete "${d.title}"?`) && del.mutate(d.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}

// ================================================================ Contacts

export function ContactsTab({ c }: { c: CustomerDetail }) {
  const toast = useToast();
  const invalidate = useInvalidate(c.id);
  const [edit, setEdit] = useState<Contact | null | 'new'>(null);
  const [f, setF] = useState({ name: '', role: '', phone: '', email: '', isSponsor: false, isPrimary: false });
  useEffect(() => {
    if (edit === 'new') setF({ name: '', role: '', phone: '', email: '', isSponsor: false, isPrimary: c.contacts.length === 0 });
    else if (edit) setF({ name: edit.name, role: edit.role ?? '', phone: edit.phone ?? '', email: edit.email ?? '', isSponsor: edit.isSponsor, isPrimary: edit.isPrimary });
  }, [edit, c.contacts.length]);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name, role: nul(f.role), phone: nul(f.phone), email: f.email.trim() || null, isSponsor: f.isSponsor, isPrimary: f.isPrimary };
      return edit === 'new' ? api.post(`/customers/${c.id}/contacts`, body) : api.patch(`/customers/${c.id}/contacts/${(edit as Contact).id}`, body);
    },
    onSuccess: () => {
      toast('Contact saved');
      setEdit(null);
      invalidate();
    },
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/customers/${c.id}/contacts/${id}`),
    onSuccess: () => invalidate(),
  });
  return (
    <Card
      title="Customer contacts"
      actions={
        c.canEdit && (
          <Button size="sm" onClick={() => setEdit('new')}>
            <Plus className="h-4 w-4" /> Add contact
          </Button>
        )
      }
    >
      {c.contacts.length === 0 && <Empty>No contacts yet.</Empty>}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {c.contacts.map((ct) => (
          <li key={ct.id} className="rounded-md border border-slate-200 p-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium">{ct.name}</p>
                <p className="text-xs text-slate-500">{ct.role}</p>
              </div>
              <div className="flex gap-1">
                {ct.isPrimary && <Badge tone="blue">Primary</Badge>}
                {ct.isSponsor && <Badge tone="purple">Sponsor</Badge>}
              </div>
            </div>
            <div className="mt-2 space-y-1 text-sm">
              {ct.phone && (
                <a href={`tel:${ct.phone.replace(/\s/g, '')}`} className="flex items-center gap-1.5 text-slate-700 hover:text-brand-700">
                  <Phone className="h-3.5 w-3.5" aria-hidden /> {ct.phone}
                </a>
              )}
              {ct.email && (
                <a href={`mailto:${ct.email}`} className="flex items-center gap-1.5 text-slate-700 hover:text-brand-700">
                  <Mail className="h-3.5 w-3.5" aria-hidden /> {ct.email}
                </a>
              )}
            </div>
            {c.canEdit && (
              <div className="mt-2 flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEdit(ct)}>
                  <Pencil className="h-4 w-4" /> Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => confirm(`Delete ${ct.name}?`) && del.mutate(ct.id)}>
                  <Trash2 className="h-4 w-4" /> Delete
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <Dialog
        open={edit !== null}
        onOpenChange={(o) => !o && setEdit(null)}
        title={edit === 'new' ? 'Add contact' : 'Edit contact'}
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
          <Field label="Name" htmlFor="ct-name" required>
            <Input id="ct-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Role" htmlFor="ct-role">
            <Input id="ct-role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} />
          </Field>
          <Field label="Phone" htmlFor="ct-phone">
            <Input id="ct-phone" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
          <Field label="Email" htmlFor="ct-email">
            <Input id="ct-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Checkbox label="Primary contact" checked={f.isPrimary} onChange={(v) => setF({ ...f, isPrimary: v })} />
          <Checkbox label="Primary sponsor" checked={f.isSponsor} onChange={(v) => setF({ ...f, isSponsor: v })} />
        </div>
      </Dialog>
    </Card>
  );
}

// ================================================================ Activity: comments + audit trail

function MentionTextarea({ value, onChange, id, placeholder }: { value: string; onChange: (v: string) => void; id: string; placeholder?: string }) {
  const { data: users = [] } = useUsers();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState(0);
  const m = /(^|\s)@([\w.-]*)$/.exec(value.slice(0, cursor));
  const query = m?.[2]?.toLowerCase() ?? null;
  const matches = query === null ? [] : users.filter((u) => u.username?.toLowerCase().includes(query) || u.name.toLowerCase().includes(query)).slice(0, 6);
  const pick = (username: string) => {
    const before = value.slice(0, cursor).replace(/@([\w.-]*)$/, `@${username} `);
    const next = before + value.slice(cursor);
    onChange(next);
    setTimeout(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(before.length, before.length);
      setCursor(before.length);
    });
  };
  return (
    <div className="relative">
      <Textarea
        ref={ref}
        id={id}
        rows={3}
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setCursor(e.target.selectionStart);
        }}
        onKeyUp={(e) => setCursor(e.currentTarget.selectionStart)}
        onClick={(e) => setCursor(e.currentTarget.selectionStart)}
      />
      {matches.length > 0 && (
        <ul className="absolute left-0 top-full z-20 mt-1 w-64 rounded-md border border-slate-200 bg-white py-1 shadow-lg" role="listbox" aria-label="Mention someone">
          {matches.map((u) => (
            <li key={u.id}>
              <button type="button" className="block w-full px-3 py-1.5 text-left text-sm hover:bg-slate-100" onClick={() => pick(u.username!)}>
                {u.name} <span className="text-xs text-slate-500">@{u.username}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CommentBody({ body }: { body: string }) {
  const parts = body.split(/(@[\w.-]+)/g);
  return (
    <p className="whitespace-pre-wrap text-sm">
      {parts.map((p, i) =>
        p.startsWith('@') ? (
          <span key={i} className="rounded bg-brand-50 px-0.5 font-medium text-brand-700">
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </p>
  );
}

export function ActivityTab({ c }: { c: CustomerDetail }) {
  const { user, isEditor, isAdmin } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const comments = useQuery({ queryKey: ['comments', c.id], queryFn: () => api.get<CommentRow[]>(`/customers/${c.id}/comments`) });
  const activity = useQuery({ queryKey: ['activity', c.id], queryFn: () => api.get<AuditRow[]>(`/customers/${c.id}/activity`) });
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const post = useMutation({
    mutationFn: (p: { body: string; parentId: number | null }) => api.post(`/customers/${c.id}/comments`, p),
    onSuccess: () => {
      setBody('');
      setReplyBody('');
      setReplyTo(null);
      void qc.invalidateQueries({ queryKey: ['comments', c.id] });
      void qc.invalidateQueries({ queryKey: ['activity', c.id] });
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/comments/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['comments', c.id] }),
  });
  const roots = (comments.data ?? []).filter((x) => !x.parentId);
  const replies = (id: number) => (comments.data ?? []).filter((x) => x.parentId === id);
  const canComment = isEditor && !c.deletedAt;

  const renderComment = (cm: CommentRow, isReply = false) => (
    <div key={cm.id} className={cn('rounded-md border border-slate-200 bg-white p-3', isReply && 'ml-6 mt-2')}>
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span className="font-semibold text-slate-800">{cm.author.name}</span>
        <span>{fmtDateTime(cm.createdAt)}</span>
        <span className="flex-1" />
        {!cm.deletedAt && canComment && !isReply && (
          <button className="inline-flex items-center gap-1 hover:text-brand-700" onClick={() => setReplyTo(cm.id)}>
            <Reply className="h-3.5 w-3.5" /> Reply
          </button>
        )}
        {!cm.deletedAt && (cm.authorId === user?.id || isAdmin) && isEditor && (
          <button className="inline-flex items-center gap-1 hover:text-red-700" onClick={() => confirm('Delete this comment?') && del.mutate(cm.id)}>
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        )}
      </div>
      <div className="mt-1">{cm.deletedAt ? <p className="text-sm italic text-slate-400">Comment deleted</p> : <CommentBody body={cm.body} />}</div>
    </div>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Comments">
        {canComment && (
          <form
            className="mb-4 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (body.trim()) post.mutate({ body, parentId: null });
            }}
          >
            <label htmlFor="cm-new" className="sr-only">
              New comment
            </label>
            <MentionTextarea id="cm-new" value={body} onChange={setBody} placeholder="Write a comment. Type @ to mention someone." />
            <Button type="submit" size="sm" loading={post.isPending && !replyTo} disabled={!body.trim()}>
              <MessageSquare className="h-4 w-4" /> Comment
            </Button>
          </form>
        )}
        {!isEditor && <p className="mb-3 text-xs text-slate-500">Viewers can read comments. Ask an Editor to add yours.</p>}
        {comments.isLoading && <Spinner />}
        {comments.data?.length === 0 && <Empty>No comments yet.</Empty>}
        <div className="space-y-3">
          {[...roots].reverse().map((r) => (
            <div key={r.id}>
              {renderComment(r)}
              {replies(r.id).map((x) => renderComment(x, true))}
              {replyTo === r.id && (
                <form
                  className="ml-6 mt-2 space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (replyBody.trim()) post.mutate({ body: replyBody, parentId: r.id });
                  }}
                >
                  <label htmlFor={`cm-r-${r.id}`} className="sr-only">
                    Reply
                  </label>
                  <MentionTextarea id={`cm-r-${r.id}`} value={replyBody} onChange={setReplyBody} placeholder="Reply…" />
                  <div className="flex gap-2">
                    <Button size="sm" type="submit" loading={post.isPending} disabled={!replyBody.trim()}>
                      Reply
                    </Button>
                    <Button size="sm" variant="outline" type="button" onClick={() => setReplyTo(null)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      </Card>
      <Card title="Change log" actions={<span className="text-xs text-slate-500">Every edit is recorded</span>} bodyClassName="p-0">
        {activity.isLoading && <Spinner />}
        <ul className="max-h-[70vh] overflow-y-auto">
          {activity.data?.map((a) => (
            <li key={a.id} className="border-t border-slate-100 px-4 py-2 text-sm first:border-t-0">
              <p>
                <span className="font-medium">{a.user?.name ?? 'System'}</span> <span className="text-slate-600">{describeAudit(a)}</span>
              </p>
              <p className="text-xs text-slate-400">{fmtDateTime(a.createdAt)}</p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

const FIELD_LABELS: Record<string, string> = {
  ...DATE_LABELS,
  nextAction: 'next action',
  nextActionOwnerId: 'action owner',
  nextActionOwnerText: 'action owner',
  nextActionDue: 'action due',
  internalOwnerId: 'owner',
  salesOwnerId: 'sales owner',
  progressOverride: 'percent complete override',
  progressOverrideReason: 'override reason',
  dealValue: 'deal value',
  poNumber: 'PO number',
  poDate: 'PO date',
  onHoldReason: 'on-hold reason',
  restartDate: 'restart date',
  droppedReason: 'drop reason',
};

function describeAudit(a: AuditRow): string {
  const what = a.entityType === 'Customer' ? '' : `${titleCase(a.entityType.replace(/([a-z])([A-Z])/g, '$1_$2'))} `;
  const v = (s: string | null) => (s === null || s === '' ? '(blank)' : /^\d{4}-\d{2}-\d{2}$/.test(s) ? fmtDate(s) : s.length > 120 ? `${s.slice(0, 120)}…` : s);
  switch (a.action) {
    case 'CREATE':
      return `added ${what}${a.field ? `${a.field} ` : ''}${a.newValue ? `"${v(a.newValue)}"` : ''}`;
    case 'DELETE':
      return `deleted ${what}${a.field ? `${a.field} ` : ''}${a.oldValue ? `"${v(a.oldValue)}"` : ''}`;
    case 'RESTORE':
      return `restored ${what || 'customer'}`;
    case 'STAGE_CHANGE':
      return `moved stage from ${a.oldValue} to ${a.newValue}`;
    case 'UPDATE':
      return `changed ${what}${FIELD_LABELS[a.field ?? ''] ?? a.field} from ${v(a.oldValue)} to ${v(a.newValue)}`;
    default:
      return `${a.action.toLowerCase().replace(/_/g, ' ')} ${what}${a.newValue ?? ''}`;
  }
}
