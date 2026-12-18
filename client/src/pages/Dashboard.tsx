import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, CalendarClock, OctagonAlert, TriangleAlert, Users } from 'lucide-react';
import { api } from '../lib/api';
import { useFilterParams, useStages } from '../lib/hooks';
import { fmtDate, RAG_LABEL } from '../lib/format';
import type { Customer, Rag } from '../lib/types';
import { Card, cn, ErrorBox, PageHeader, RagBadge, Spinner, Td, Th } from '../components/ui';
import { FilterBar } from '../components/FilterBar';
import { KanbanBoard } from '../components/Kanban';
import { ChartCard, SimpleBarChart } from '../components/charts';

interface Brief {
  id: number;
  code: string;
  name: string;
  stage: { id: number; name: string; color: string };
  rag: Rag;
  ragReasons: string[];
  progress: number;
  location: string;
  internalOwner: { id: number; name: string } | null;
  nextAction: string | null;
  nextActionOwner: string | null;
  nextActionDue: string | null;
}
interface DashboardData {
  today: string;
  warnDays: number;
  dueSoonDays: number;
  total: number;
  byStage: { stageId: number; name: string; kind: string; color: string; count: number; avgDaysInCurrentStage: number | null; avgDaysSpent: number | null }[];
  byRag: Record<Rag, number>;
  actionsOverdue: number;
  actionsDueSoon: number;
  completionsByMonth: { month: string; count: number }[];
  needsAttention: Brief[];
  customers: Customer[];
}

// Status colours (fixed status palette) - always shown with icon + label.
const RAG_BAR: Record<Rag, string> = { RED: '#dc3c3d', AMBER: '#fbb315', GREEN: '#0aac23', DONE: '#257de0', CLOSED: '#9ca3af' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function Tile({ label, value, to, Icon, tone }: { label: string; value: number | string; to: string; Icon: typeof Users; tone: 'slate' | 'red' | 'amber' }) {
  return (
    <Link
      to={to}
      className={cn(
        'group flex items-center gap-3 rounded-lg border bg-white p-4 shadow-sm transition hover:border-brand-500 hover:shadow',
        tone === 'red' ? 'border-red-200' : tone === 'amber' ? 'border-amber-200' : 'border-slate-200',
      )}
    >
      <span className={cn('rounded-md p-2', tone === 'red' ? 'bg-red-50 text-red-700' : tone === 'amber' ? 'bg-amber-50 text-amber-700' : 'bg-brand-50 text-brand-700')}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span>
        <span className="block text-2xl font-semibold tabular-nums text-slate-900">{value}</span>
        <span className="block text-xs font-medium text-slate-600 group-hover:text-brand-700">{label}</span>
      </span>
    </Link>
  );
}

export function DashboardPage() {
  const { filterQuery, filterString } = useFilterParams();
  const { data: stages = [] } = useStages();
  const q = useQuery({ queryKey: ['dashboard', filterString], queryFn: () => api.get<DashboardData>(`/dashboard?${filterString}`) });

  // Tiles open the customer list with the dashboard's filters plus one more, so the totals match.
  const listLink = (extra: Record<string, string>) => {
    const p = new URLSearchParams(filterQuery);
    for (const [k, v] of Object.entries(extra)) {
      p.delete(k);
      p.append(k, v);
    }
    return `/customers?${p.toString()}`;
  };

  return (
    <div className="mx-auto max-w-[1600px]">
      <PageHeader title="Dashboard" subtitle={q.data ? `As of ${fmtDate(q.data.today)} · Amber window ${q.data.warnDays} days` : undefined} />
      <FilterBar customers={q.data?.customers} />
      {q.error && <ErrorBox error={q.error} />}
      {q.isLoading && <Spinner />}
      {q.data && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Tile label="Total customers" value={q.data.total} to={listLink({})} Icon={Users} tone="slate" />
            <Tile label="Delayed (Red)" value={q.data.byRag.RED} to={listLink({ rag: 'RED' })} Icon={OctagonAlert} tone="red" />
            <Tile label="At risk (Amber)" value={q.data.byRag.AMBER} to={listLink({ rag: 'AMBER' })} Icon={TriangleAlert} tone="amber" />
            <Tile label="Actions overdue" value={q.data.actionsOverdue} to={listLink({ action: 'overdue', sort: 'nextActionDue' })} Icon={AlarmClock} tone="red" />
            <Tile label={`Actions due in ${q.data.dueSoonDays} days`} value={q.data.actionsDueSoon} to={listLink({ action: 'dueSoon', sort: 'nextActionDue' })} Icon={CalendarClock} tone="amber" />
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Card title="Customers by status" className="xl:col-span-2" bodyClassName="p-0">
              <table className="w-full">
                <caption className="sr-only">Customers per stage, with average days in current stage</caption>
                <thead>
                  <tr>
                    <Th>Status</Th>
                    <Th className="w-1/2">Funnel</Th>
                    <Th className="text-right">Customers</Th>
                    <Th className="text-right">Avg days in stage</Th>
                  </tr>
                </thead>
                <tbody>
                  {q.data.byStage.map((s) => {
                    const max = Math.max(1, ...q.data.byStage.map((x) => x.count));
                    return (
                      <tr key={s.stageId} className="border-t border-slate-100">
                        <Td>
                          <Link to={listLink({ stage: String(s.stageId) })} className="inline-flex items-center gap-2 font-medium hover:text-brand-600 hover:underline">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
                            {s.name}
                          </Link>
                        </Td>
                        <Td>
                          <div className="h-4 rounded bg-slate-100" aria-hidden>
                            <div className="h-4 rounded" style={{ width: `${(s.count / max) * 100}%`, backgroundColor: '#257de0', minWidth: s.count ? 6 : 0 }} />
                          </div>
                        </Td>
                        <Td className="text-right font-semibold tabular-nums">{s.count}</Td>
                        <Td className="text-right tabular-nums text-slate-600">{s.avgDaysInCurrentStage ?? '—'}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>

            <Card title="RAG distribution">
              <ul className="space-y-2.5">
                {(['RED', 'AMBER', 'GREEN', 'DONE', 'CLOSED'] as Rag[]).map((r) => {
                  const n = q.data.byRag[r];
                  const pct = q.data.total ? Math.round((n / q.data.total) * 100) : 0;
                  return (
                    <li key={r}>
                      <Link to={listLink({ rag: r })} className="grid grid-cols-[88px_1fr_56px] items-center gap-2 rounded hover:bg-slate-50">
                        <RagBadge rag={r} />
                        <span className="h-3 rounded bg-slate-100" aria-hidden>
                          <span className="block h-3 rounded" style={{ width: `${pct}%`, backgroundColor: RAG_BAR[r], minWidth: n ? 6 : 0 }} />
                        </span>
                        <span className="text-right text-sm tabular-nums">
                          <span className="font-semibold">{n}</span> <span className="text-xs text-slate-500">{pct}%</span>
                        </span>
                        <span className="sr-only">
                          {RAG_LABEL[r]}: {n} customers, {pct}%
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>

          <Card title="Needs attention" actions={<span className="text-xs text-slate-500">{q.data.needsAttention.length} Red and Amber customers · scroll inside the box</span>} bodyClassName="p-0">
            {q.data.needsAttention.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">Nothing needs attention. 🎉</p>
            ) : (
              <div className="attention-scroll max-h-[420px] overflow-auto" tabIndex={0} role="region" aria-label="Customers needing attention">
                <table className="w-full min-w-[900px]">
                  <thead className="sticky top-0 z-10 bg-white shadow-[0_1px_0_#e2e8f0]">
                    <tr>
                      <Th>Customer</Th>
                      <Th>Status</Th>
                      <Th>RAG</Th>
                      <Th>Why</Th>
                      <Th>Next action</Th>
                      <Th>Due</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data.needsAttention.map((c) => (
                      <tr key={c.id} className="border-t border-slate-100 hover:bg-slate-50">
                        <Td>
                          <Link to={`/customers/${c.id}`} className="font-medium text-brand-700 hover:underline">
                            {c.name}
                          </Link>
                          <span className="block text-xs text-slate-500">{c.internalOwner?.name}</span>
                        </Td>
                        <Td>{c.stage.name}</Td>
                        <Td>
                          <RagBadge rag={c.rag} />
                        </Td>
                        <Td className="min-w-[220px] text-xs text-slate-600">{c.ragReasons.join('; ')}</Td>
                        <Td>
                          {c.nextAction ?? '—'}
                          {c.nextActionOwner && <span className="block text-xs text-slate-500">{c.nextActionOwner}</span>}
                        </Td>
                        <Td className="whitespace-nowrap">{fmtDate(c.nextActionDue)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Pipeline board" actions={<span className="text-xs text-slate-500">Drag a card to change its stage (Editors, own customers)</span>}>
            <KanbanBoard customers={q.data.customers} stages={stages} />
          </Card>

          <div className="grid gap-5 lg:grid-cols-3">
            {(() => {
              const byStage = q.data.byStage.map((s) => ({ label: s.name, value: s.count }));
              const spent = q.data.byStage.filter((s) => s.kind === 'ACTIVE').map((s) => ({ label: s.name, value: s.avgDaysSpent, hint: 'Average of completed spells (from stage history)' }));
              const months = q.data.completionsByMonth.map((m) => ({ label: `${MONTHS[Number(m.month.slice(5)) - 1]} ${m.month.slice(2, 4)}`, value: m.count }));
              return (
                <>
                  <ChartCard title="Customers by stage" rows={byStage} valueLabel="Customers">
                    <SimpleBarChart data={byStage} unit="customers" horizontal />
                  </ChartCard>
                  <ChartCard title="Average days spent per stage" rows={spent} valueLabel="Days" empty={spent.every((s) => s.value === null)}>
                    <SimpleBarChart data={spent} unit="days" horizontal />
                  </ChartCard>
                  <ChartCard title="Completions by month" rows={months} valueLabel="Completed">
                    <SimpleBarChart data={months} unit="completed" />
                  </ChartCard>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
