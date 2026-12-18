import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import * as Tabs from '@radix-ui/react-tabs';
import { FileDown, FileSpreadsheet, Printer } from 'lucide-react';
import { api, download, errorMessage } from '../lib/api';
import { useFilterParams, useSettings } from '../lib/hooks';
import { addDays, fmtDate, RAG_LABEL, titleCase, todayIST } from '../lib/format';
import type { Rag } from '../lib/types';
import { Button, Card, ErrorBox, Field, Input, PageHeader, RagBadge, Spinner, Td, Th } from '../components/ui';
import { FilterBar } from '../components/FilterBar';
import { useToast } from '../components/toast';

function ExportButtons({ path }: { path: string }) {
  const toast = useToast();
  const go = (format: 'pdf' | 'xlsx') => download(`${path}${path.includes('?') ? '&' : '?'}format=${format}`).catch((e) => toast(errorMessage(e), 'error'));
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => void go('pdf')}>
        <FileDown className="h-4 w-4" /> PDF
      </Button>
      <Button variant="outline" size="sm" onClick={() => void go('xlsx')}>
        <FileSpreadsheet className="h-4 w-4" /> Excel
      </Button>
      <Button variant="ghost" size="sm" onClick={() => window.print()}>
        <Printer className="h-4 w-4" /> Print
      </Button>
    </>
  );
}

interface Weekly {
  weekStart: string;
  weekEnd: string;
  summary: { total: number; byRag: Record<Rag, number>; byStage: { stage: string; count: number }[] };
  customers: { id: number; code: string; name: string; stageName: string; rag: Rag; progress: number; nextAction: string | null; nextActionOwner: string | null; nextActionDue: string | null; thisWeekUpdate: { summary: string; nextSteps: string | null; rag: Rag } | null; openIssues: number }[];
  stageChanges: { date: string; customer: string; from: string; to: string; by: string; note: string }[];
  openIssues: { customer: string; type: string; title: string; severity: string; owner: string; dueDate: string | null }[];
  tasksDue: { customer: string; title: string; owner: string; dueDate: string | null; status: string; overdue: boolean }[];
}

function WeeklyReport() {
  const { filterString } = useFilterParams();
  const [weekEnding, setWeekEnding] = useState(todayIST());
  const path = `/reports/weekly?${filterString}${filterString ? '&' : ''}weekEnding=${weekEnding}`;
  const q = useQuery({ queryKey: ['report-weekly', path], queryFn: () => api.get<Weekly>(path) });
  const d = q.data;
  return (
    <Card
      title={d ? `Week ${fmtDate(d.weekStart)} to ${fmtDate(d.weekEnd)}` : 'Weekly status'}
      actions={
        <>
          <Field label="Week ending" htmlFor="wk-end" className="flex items-center gap-2 space-y-0">
            <Input id="wk-end" type="date" className="h-8 w-40" value={weekEnding} max={addDays(todayIST(), 7)} onChange={(e) => setWeekEnding(e.target.value)} />
          </Field>
          <ExportButtons path={path} />
        </>
      }
    >
      {q.error && <ErrorBox error={q.error} />}
      {q.isLoading && <Spinner />}
      {d && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2 text-sm">
            <span className="font-medium">{d.summary.total} customers:</span>
            {(['RED', 'AMBER', 'GREEN', 'DONE', 'CLOSED'] as Rag[]).map((r) => (
              <span key={r} className="inline-flex items-center gap-1">
                <RagBadge rag={r} /> {d.summary.byRag[r]}
              </span>
            ))}
          </div>
          <section>
            <h3 className="mb-2 text-sm font-semibold">Customers</h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[800px]">
                <thead>
                  <tr>
                    <Th>Customer</Th>
                    <Th>Status</Th>
                    <Th>RAG</Th>
                    <Th>%</Th>
                    <Th>Next action</Th>
                    <Th>This week</Th>
                  </tr>
                </thead>
                <tbody>
                  {d.customers.map((c) => (
                    <tr key={c.id} className="border-t border-slate-100">
                      <Td>
                        <Link to={`/customers/${c.id}`} className="font-medium text-brand-700 hover:underline">
                          {c.name}
                        </Link>
                      </Td>
                      <Td>{c.stageName}</Td>
                      <Td>
                        <RagBadge rag={c.rag} />
                      </Td>
                      <Td className="tabular-nums">{c.progress}</Td>
                      <Td className="text-xs">
                        {c.nextAction}
                        {c.nextActionDue && <span className="block text-slate-500">{[c.nextActionOwner, fmtDate(c.nextActionDue)].filter(Boolean).join(' · ')}</span>}
                      </Td>
                      <Td className="text-xs">{c.thisWeekUpdate ? c.thisWeekUpdate.summary : <span className="text-slate-400">No update this week</span>}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold">Stage changes this week</h3>
            {d.stageChanges.length === 0 ? (
              <p className="text-sm text-slate-500">None</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {d.stageChanges.map((s, i) => (
                  <li key={i}>
                    {fmtDate(s.date)} · <strong>{s.customer}</strong>: {s.from} → {s.to} ({s.by}) {s.note && <span className="text-slate-600">· {s.note}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold">Open issues, blockers and risks ({d.openIssues.length})</h3>
            <ul className="space-y-1 text-sm">
              {d.openIssues.map((i, n) => (
                <li key={n}>
                  <strong>{i.customer}</strong>: [{titleCase(i.type)}, {titleCase(i.severity)}] {i.title} {i.owner && `· ${i.owner}`} {i.dueDate && `· due ${fmtDate(i.dueDate)}`}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold">Tasks overdue or due in the next 7 days ({d.tasksDue.length})</h3>
            <ul className="space-y-1 text-sm">
              {d.tasksDue.map((t, n) => (
                <li key={n} className={t.overdue ? 'text-red-700' : undefined}>
                  <strong>{t.customer}</strong>: {t.title} · {t.owner} · {fmtDate(t.dueDate)} {t.overdue && '(overdue)'}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </Card>
  );
}

function AgeingReport() {
  const { filterString } = useFilterParams();
  const { data: settings } = useSettings();
  const [threshold, setThreshold] = useState<string>('');
  const t = threshold || settings?.ageingThresholdDays || '30';
  const path = `/reports/ageing?${filterString}${filterString ? '&' : ''}threshold=${t}`;
  const q = useQuery({
    queryKey: ['report-ageing', path],
    queryFn: () => api.get<{ threshold: number; rows: { id: number; code: string; name: string; stageName: string; daysInStage: number; overBy: number; rag: Rag; internalOwner: { name: string } | null; nextAction: string | null }[] }>(path),
  });
  return (
    <Card
      title="Customers stuck in a stage"
      actions={
        <>
          <Field label="Longer than (days)" htmlFor="age-t" className="flex items-center gap-2 space-y-0">
            <Input id="age-t" type="number" min={0} className="h-8 w-24" value={t} onChange={(e) => setThreshold(e.target.value)} />
          </Field>
          <ExportButtons path={path} />
        </>
      }
      bodyClassName="p-0"
    >
      {q.isLoading && <Spinner />}
      {q.data && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px]">
            <thead>
              <tr>
                <Th>Customer</Th>
                <Th>Status</Th>
                <Th className="text-right">Days in stage</Th>
                <Th className="text-right">Over by</Th>
                <Th>RAG</Th>
                <Th>Owner</Th>
                <Th>Next action</Th>
              </tr>
            </thead>
            <tbody>
              {q.data.rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <Td>
                    <Link to={`/customers/${r.id}`} className="font-medium text-brand-700 hover:underline">
                      {r.name}
                    </Link>
                  </Td>
                  <Td>{r.stageName}</Td>
                  <Td className="text-right tabular-nums">{r.daysInStage}</Td>
                  <Td className="text-right tabular-nums">{r.overBy}</Td>
                  <Td>
                    <RagBadge rag={r.rag} />
                  </Td>
                  <Td>{r.internalOwner?.name}</Td>
                  <Td className="text-xs">{r.nextAction}</Td>
                </tr>
              ))}
            </tbody>
          </table>
          {!q.data.rows.length && <p className="px-4 py-6 text-center text-sm text-slate-500">No customer has been in a stage longer than {t} days.</p>}
        </div>
      )}
    </Card>
  );
}

function VarianceReport() {
  const { filterString } = useFilterParams();
  const path = `/reports/variance?${filterString}`;
  const q = useQuery({
    queryKey: ['report-variance', path],
    queryFn: () => api.get<{ milestones: { key: string; label: string }[]; rows: Record<string, string | number | null>[] }>(path),
  });
  return (
    <Card title="Planned vs actual" actions={<ExportButtons path={path} />} bodyClassName="p-0">
      {q.isLoading && <Spinner />}
      {q.data && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px]">
            <thead>
              <tr>
                <Th>Customer</Th>
                <Th>Status</Th>
                {q.data.milestones.map((m) => (
                  <Th key={m.key}>{m.label}</Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.data.rows.map((r) => (
                <tr key={r.id as number} className="border-t border-slate-100">
                  <Td>
                    <Link to={`/customers/${r.id}`} className="font-medium text-brand-700 hover:underline">
                      {r.name}
                    </Link>
                  </Td>
                  <Td>{r.stageName}</Td>
                  {q.data.milestones.map((m) => {
                    const v = r[`${m.key}Variance`] as number | null;
                    const status = r[`${m.key}Status`] as string;
                    const late = typeof v === 'number' && v > 0;
                    return (
                      <Td key={m.key} className="text-xs">
                        <span className="block text-slate-500">
                          Plan {fmtDate(r[`${m.key}Planned`] as string) || '—'} · Actual {fmtDate(r[`${m.key}Actual`] as string) || '—'}
                        </span>
                        <span className={late ? 'font-semibold text-red-700' : 'text-slate-700'}>{status || '—'}</span>
                      </Td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function ReportsPage() {
  const [tab, setTab] = useState('weekly');
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader title="Reports" subtitle={`Filters below apply to every report · ${RAG_LABEL.RED} = delayed, ${RAG_LABEL.AMBER} = at risk`} />
      <FilterBar />
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List className="no-print mb-4 flex gap-1 border-b border-slate-200" aria-label="Reports">
          {[
            ['weekly', 'Weekly status'],
            ['ageing', 'Stage ageing'],
            ['variance', 'Planned vs actual'],
          ].map(([v, l]) => (
            <Tabs.Trigger key={v} value={v} className="border-b-2 border-transparent px-3 py-2 text-sm font-medium text-slate-600 data-[state=active]:border-brand-700 data-[state=active]:text-brand-700">
              {l}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="weekly">
          <WeeklyReport />
        </Tabs.Content>
        <Tabs.Content value="ageing">
          <AgeingReport />
        </Tabs.Content>
        <Tabs.Content value="variance">
          <VarianceReport />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
