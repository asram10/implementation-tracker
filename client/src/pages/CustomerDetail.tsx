import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Tabs from '@radix-ui/react-tabs';
import { ArrowLeft, ArrowRightLeft, Bell, BellOff, FileDown, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { api, download, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';
import type { CustomerDetail } from '../lib/types';
import { Button, ErrorBox, Notice, ProgressBar, RagBadge, Spinner, StageBadge } from '../components/ui';
import { StageChangeDialog } from '../components/StageChangeDialog';
import { CustomerFormDialog } from '../components/CustomerForm';
import { useToast } from '../components/toast';
import { ActivityTab, ContactsTab, DocumentsTab, IssuesTab, ModulesTab, OverviewTab, TasksTab, TimelineTab, UpdatesTab } from './customer/tabs';

const TABS = [
  ['overview', 'Overview'],
  ['timeline', 'Timeline'],
  ['modules', 'Modules'],
  ['tasks', 'Tasks & Milestones'],
  ['issues', 'Issues & Risks'],
  ['updates', 'Status Updates'],
  ['documents', 'Documents'],
  ['contacts', 'Contacts'],
  ['activity', 'Activity'],
] as const;

export function CustomerDetailPage() {
  const id = Number(useParams().id);
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'overview';
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const [stageOpen, setStageOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const q = useQuery({ queryKey: ['customer', id], queryFn: () => api.get<CustomerDetail>(`/customers/${id}`) });
  const c = q.data;

  const follow = useMutation({
    mutationFn: () => (c!.isFollowing ? api.del(`/customers/${id}/follow`) : api.post(`/customers/${id}/follow`)),
    onSuccess: () => {
      toast(c!.isFollowing ? 'You will no longer get notifications for this customer' : 'You will be notified about this customer');
      void qc.invalidateQueries({ queryKey: ['customer', id] });
    },
  });
  const remove = useMutation({
    mutationFn: () => (c!.deletedAt ? api.post(`/customers/${id}/restore`) : api.del(`/customers/${id}`)),
    onSuccess: () => {
      toast(c!.deletedAt ? 'Customer restored' : 'Customer deleted. An Admin can restore it.');
      void qc.invalidateQueries();
      if (!c!.deletedAt) nav('/customers');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  if (q.isLoading) return <Spinner />;
  if (q.error || !c) return <ErrorBox error={q.error ?? new Error('Not found')} />;

  const keyDates: [string, string | null][] = [
    ['Discussion started', c.discussionStarted],
    ['Approval', c.approvalActual ?? c.approvalPlanned],
    ['Impl. start', c.implStartActual ?? c.implStartPlanned],
    ['Completion', c.completionActual ?? c.completionPlanned],
  ];

  return (
    <div className="mx-auto max-w-[1400px]">
      <Link to="/customers" className="no-print mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
        <ArrowLeft className="h-4 w-4" /> Customers
      </Link>
      {c.deletedAt && (
        <div className="mb-3">
          <Notice tone="warn">This customer was deleted on {fmtDate(c.deletedAt)}. Only Admins can see it. Restore it to make changes.</Notice>
        </div>
      )}

      <header className="mb-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start gap-4">
          {c.hasLogo && <img src={`/api/customers/${c.id}/logo`} alt="" className="h-14 w-14 rounded-md border border-slate-200 object-contain" />}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">{c.name}</h1>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">{c.code}</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StageBadge name={c.stage.name} color={c.stage.color} />
              <RagBadge rag={c.rag} />
              {c.ragReasons.length > 0 && c.rag !== 'DONE' && c.rag !== 'CLOSED' && <span className="text-xs text-slate-600">{c.ragReasons.join(' · ')}</span>}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4 lg:grid-cols-6">
              <div>
                <dt className="text-xs text-slate-500">Owner</dt>
                <dd className="font-medium">{c.internalOwner?.name ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Days in stage</dt>
                <dd className="font-medium tabular-nums">{c.daysInStage ?? '—'}</dd>
              </div>
              {keyDates.map(([l, v]) => (
                <div key={l}>
                  <dt className="text-xs text-slate-500">{l}</dt>
                  <dd className="font-medium">{fmtDate(v) || '—'}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 max-w-md">
              <span className="text-xs text-slate-500">
                Percent complete{c.progressOverride != null && <> (overridden: {c.progressOverrideReason})</>}
              </span>
              <ProgressBar value={c.progress} />
            </div>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            {c.canEdit && (
              <>
                <Button onClick={() => setStageOpen(true)}>
                  <ArrowRightLeft className="h-4 w-4" /> Change stage
                </Button>
                <Button variant="outline" onClick={() => setEditOpen(true)}>
                  <Pencil className="h-4 w-4" /> Edit
                </Button>
              </>
            )}
            {!c.deletedAt && (
              <Button variant="outline" onClick={() => follow.mutate()} loading={follow.isPending} aria-pressed={c.isFollowing}>
                {c.isFollowing ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                {c.isFollowing ? 'Unfollow' : 'Follow'}
              </Button>
            )}
            <Button variant="outline" onClick={() => void download(`/reports/weekly?customerId=${c.id}&format=pdf`).catch((e) => toast(errorMessage(e), 'error'))}>
              <FileDown className="h-4 w-4" /> Weekly report
            </Button>
            {isAdmin && (
              <Button
                variant={c.deletedAt ? 'outline' : 'danger'}
                onClick={() => {
                  if (c.deletedAt || confirm(`Delete ${c.name}? Admins can restore it later.`)) remove.mutate();
                }}
              >
                {c.deletedAt ? <RotateCcw className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                {c.deletedAt ? 'Restore' : 'Delete'}
              </Button>
            )}
          </div>
        </div>
      </header>

      <Tabs.Root value={tab} onValueChange={(v) => setSp((p) => { const n = new URLSearchParams(p); n.set('tab', v); return n; }, { replace: true })}>
        <Tabs.List className="no-print mb-4 flex gap-1 overflow-x-auto border-b border-slate-200 scroll-thin" aria-label="Customer sections">
          {TABS.map(([v, l]) => (
            <Tabs.Trigger
              key={v}
              value={v}
              className="whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 data-[state=active]:border-brand-700 data-[state=active]:text-brand-700"
            >
              {l}
              {v === 'tasks' && c.counts.openTasks > 0 && <span className="ml-1 rounded-full bg-slate-200 px-1.5 text-xs">{c.counts.openTasks}</span>}
              {v === 'issues' && c.counts.openIssues > 0 && <span className="ml-1 rounded-full bg-red-100 px-1.5 text-xs text-red-800">{c.counts.openIssues}</span>}
              {v === 'documents' && c.counts.documents > 0 && <span className="ml-1 rounded-full bg-slate-200 px-1.5 text-xs">{c.counts.documents}</span>}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="overview"><OverviewTab c={c} /></Tabs.Content>
        <Tabs.Content value="timeline"><TimelineTab c={c} /></Tabs.Content>
        <Tabs.Content value="modules"><ModulesTab c={c} /></Tabs.Content>
        <Tabs.Content value="tasks"><TasksTab c={c} /></Tabs.Content>
        <Tabs.Content value="issues"><IssuesTab c={c} /></Tabs.Content>
        <Tabs.Content value="updates"><UpdatesTab c={c} /></Tabs.Content>
        <Tabs.Content value="documents"><DocumentsTab c={c} /></Tabs.Content>
        <Tabs.Content value="contacts"><ContactsTab c={c} /></Tabs.Content>
        <Tabs.Content value="activity"><ActivityTab c={c} /></Tabs.Content>
      </Tabs.Root>

      <StageChangeDialog customer={c} open={stageOpen} onOpenChange={setStageOpen} />
      <CustomerFormDialog open={editOpen} onOpenChange={setEditOpen} customer={c} />
    </div>
  );
}
