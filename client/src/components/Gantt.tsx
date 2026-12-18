import { Link } from 'react-router-dom';
import { Flag } from 'lucide-react';
import { addDays, diffDays, fmtDate, todayIST } from '../lib/format';
import type { Customer } from '../lib/types';

// Categorical slots 1-3 of the reference palette (validated all-pairs for 3 series).
export const PHASES = [
  { key: 'discussion', label: 'Discussion → Approval', color: '#257de0' },
  { key: 'approval', label: 'Approval → Impl. start', color: '#f47230' },
  { key: 'impl', label: 'Implementation → Completion', color: '#00b894' },
] as const;

interface Span {
  start: string;
  end: string;
  open?: boolean;
}
interface Phase {
  key: (typeof PHASES)[number]['key'];
  planned: Span | null;
  actual: Span | null;
}
export interface GanttRow {
  id: number;
  label: string;
  sub?: string;
  phases: Phase[];
  completion: string | null;
}

const span = (start: string | null, end: string | null, openEnd?: string | null): Span | null => {
  if (!start) return null;
  if (end) return end >= start ? { start, end } : null;
  if (openEnd) return { start, end: openEnd, open: true };
  return null;
};

/** Planned vs actual phases for one customer. Actual bars of the current phase run to today. */
export function customerToRow(c: Customer): GanttRow {
  const today = todayIST();
  const active = c.stage.kind === 'ACTIVE';
  const inStage = (n: string) => active && c.stage.name === n;
  return {
    id: c.id,
    label: c.name,
    sub: `${c.code} · ${c.stage.name}`,
    completion: c.completionActual,
    phases: [
      { key: 'discussion', planned: span(c.discussionStarted, c.approvalPlanned), actual: span(c.discussionStarted, c.approvalActual, inStage('Discussion') ? today : null) },
      { key: 'approval', planned: span(c.approvalPlanned, c.implStartPlanned), actual: span(c.approvalActual, c.implStartActual, inStage('Approval Confirmed') ? today : null) },
      { key: 'impl', planned: span(c.implStartPlanned, c.completionPlanned), actual: span(c.implStartActual, c.completionActual, inStage('Implementation Started') ? today : null) },
    ],
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function Gantt({ rows, linkRows }: { rows: GanttRow[]; linkRows?: boolean }) {
  const today = todayIST();
  const dates = rows.flatMap((r) => [...r.phases.flatMap((p) => [p.planned?.start, p.planned?.end, p.actual?.start, p.actual?.end]), r.completion]).filter((d): d is string => !!d);
  if (!dates.length) return <p className="py-8 text-center text-sm text-slate-500">No dates entered yet, so there is nothing to draw.</p>;
  dates.push(today);
  const min = dates.reduce((a, b) => (a < b ? a : b));
  const max = dates.reduce((a, b) => (a > b ? a : b));
  const start = `${min.slice(0, 7)}-01`;
  const endMonth = new Date(Date.UTC(Number(max.slice(0, 4)), Number(max.slice(5, 7)), 1)).toISOString().slice(0, 10); // first of next month
  const total = Math.max(diffDays(start, endMonth), 1);
  const pct = (d: string) => (diffDays(start, d) / total) * 100;
  const months: { label: string; left: number; width: number }[] = [];
  for (let m = start; m < endMonth; ) {
    const next = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 10);
    months.push({ label: `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`, left: pct(m), width: pct(next) - pct(m) });
    m = next;
  }
  const minWidth = Math.max(720, months.length * 64);

  const bar = (s: Span, color: string, planned: boolean, title: string) => (
    <div
      className="absolute rounded-sm"
      title={title}
      style={{
        left: `${pct(s.start)}%`,
        width: `max(4px, ${pct(addDays(s.end, 1)) - pct(s.start)}%)`,
        top: planned ? 4 : 15,
        height: planned ? 8 : 10,
        backgroundColor: planned ? `${color}33` : color,
        border: planned ? `1.5px dashed ${color}` : undefined,
        backgroundImage: !planned && s.open ? 'repeating-linear-gradient(135deg, rgba(255,255,255,.45) 0 3px, transparent 3px 7px)' : undefined,
      }}
    />
  );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        {PHASES.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm" style={{ backgroundColor: p.color }} aria-hidden />
            {p.label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-sm border-[1.5px] border-dashed border-slate-500 bg-slate-200" aria-hidden /> Planned (dashed, top)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-sm bg-slate-500" aria-hidden /> Actual (solid, below; striped = still running)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Flag className="h-3.5 w-3.5 text-green-700" aria-hidden /> Completed
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-red-500" aria-hidden /> Today
        </span>
      </div>
      <div className="overflow-x-auto scroll-thin">
        <div style={{ minWidth }} className="relative">
          <div className="grid grid-cols-[200px_1fr] border-b border-slate-200 text-xs text-slate-500">
            <div className="px-2 py-1 font-semibold">Customer</div>
            <div className="relative h-6">
              {months.map((m) => (
                <div key={m.label} className="absolute top-0 h-full border-l border-slate-200 px-1 leading-6" style={{ left: `${m.left}%`, width: `${m.width}%` }}>
                  {m.label}
                </div>
              ))}
            </div>
          </div>
          {rows.map((r) => (
            <div key={r.id} className="grid grid-cols-[200px_1fr] border-b border-slate-100 hover:bg-slate-50">
              <div className="truncate px-2 py-1.5 text-sm">
                {linkRows ? (
                  <Link to={`/customers/${r.id}`} className="font-medium text-brand-700 hover:underline">
                    {r.label}
                  </Link>
                ) : (
                  <span className="font-medium">{r.label}</span>
                )}
                {r.sub && <span className="block truncate text-xs text-slate-500">{r.sub}</span>}
              </div>
              <div className="relative h-11">
                {months.map((m) => (
                  <div key={m.label} className="absolute top-0 h-full border-l border-slate-100" style={{ left: `${m.left}%` }} aria-hidden />
                ))}
                {r.phases.map((p) => {
                  const ph = PHASES.find((x) => x.key === p.key)!;
                  return (
                    <div key={p.key}>
                      {p.planned && bar(p.planned, ph.color, true, `${ph.label} planned: ${fmtDate(p.planned.start)} to ${fmtDate(p.planned.end)}`)}
                      {p.actual && bar(p.actual, ph.color, false, `${ph.label} actual: ${fmtDate(p.actual.start)} to ${p.actual.open ? 'today (running)' : fmtDate(p.actual.end)}`)}
                    </div>
                  );
                })}
                {r.completion && (
                  <span className="absolute top-1" style={{ left: `calc(${pct(r.completion)}% - 7px)` }} title={`Completed ${fmtDate(r.completion)}`}>
                    <Flag className="h-4 w-4 fill-green-600 text-green-800" aria-label={`Completed ${fmtDate(r.completion)}`} />
                  </span>
                )}
                <div className="absolute top-0 h-full w-0.5 bg-red-500" style={{ left: `${pct(today)}%` }} aria-hidden />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
