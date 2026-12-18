import { useEffect, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ChevronDown, Search, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { FILTER_KEYS, useFilterParams, useModules, useStages, useUsers } from '../lib/hooks';
import { RAG_LABEL } from '../lib/format';
import { DATE_FIELDS, DATE_LABELS, type Customer, type Rag } from '../lib/types';
import { Button, cn, Input, Select } from './ui';

interface Opt {
  value: string;
  label: ReactNode;
}

function MultiSelect({ label, options, selected, onChange }: { label: string; options: Opt[]; selected: string[]; onChange: (v: string[]) => void }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        className={cn(
          'inline-flex h-10 items-center gap-1 rounded-md border px-3 text-sm',
          selected.length ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
        )}
      >
        {label}
        {selected.length > 0 && <span className="rounded bg-brand-700 px-1.5 text-xs font-semibold text-white">{selected.length}</span>}
        <ChevronDown className="h-4 w-4" aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} className="z-50 max-h-80 w-64 overflow-y-auto rounded-md border border-slate-200 bg-white p-1 shadow-lg">
          {options.length === 0 && <p className="px-2 py-2 text-sm text-slate-500">No options</p>}
          {options.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-slate-50">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-700"
                checked={selected.includes(o.value)}
                onChange={(e) => onChange(e.target.checked ? [...selected, o.value] : selected.filter((s) => s !== o.value))}
              />
              {o.label}
            </label>
          ))}
          {selected.length > 0 && (
            <button className="mt-1 w-full rounded px-2 py-1.5 text-left text-xs font-medium text-brand-600 hover:bg-slate-50" onClick={() => onChange([])}>
              Clear
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Filters live in the URL, so the dashboard, customer list and reports share them and links keep them. */
export function FilterBar({ customers, extra }: { customers?: Customer[]; extra?: ReactNode }) {
  const { params, setParams } = useFilterParams();
  const { data: stages = [] } = useStages();
  const { data: users = [] } = useUsers();
  const { data: modules = [] } = useModules();
  const { isAdmin } = useAuth();
  const [q, setQ] = useState(params.get('q') ?? '');

  useEffect(() => setQ(params.get('q') ?? ''), [params]);
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('q') ?? '') !== q) update('q', q ? [q] : []);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  function update(key: string, values: string[]) {
    const next = new URLSearchParams(params);
    next.delete(key);
    for (const v of values) next.append(key, v);
    setParams(next, { replace: true });
  }
  const list = (k: string) => params.getAll(k);

  const states = [...new Set((customers ?? []).flatMap((c) => c.locations.map((l) => l.state).filter((s): s is string => !!s)))].sort();
  const cities = [...new Set((customers ?? []).flatMap((c) => c.locations.map((l) => l.city)))].sort();
  const segments = [...new Set((customers ?? []).map((c) => c.segment).filter((s): s is string => !!s))].sort();
  const active = FILTER_KEYS.some((k) => params.getAll(k).some(Boolean));

  return (
    <div className="no-print mb-4 flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-64">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <Input aria-label="Search by customer name or code" placeholder="Search name or code" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <MultiSelect label="Stage" options={stages.map((s) => ({ value: String(s.id), label: s.name }))} selected={list('stage')} onChange={(v) => update('stage', v)} />
      <MultiSelect label="RAG" options={(['RED', 'AMBER', 'GREEN', 'DONE', 'CLOSED'] as Rag[]).map((r) => ({ value: r, label: RAG_LABEL[r] }))} selected={list('rag')} onChange={(v) => update('rag', v)} />
      <MultiSelect label="Owner" options={[{ value: 'me', label: 'Me' }, ...users.map((u) => ({ value: String(u.id), label: u.name }))]} selected={list('owner')} onChange={(v) => update('owner', v)} />
      <MultiSelect label="Module" options={modules.map((m) => ({ value: String(m.id), label: m.name }))} selected={list('module')} onChange={(v) => update('module', v)} />
      {states.length > 0 && <MultiSelect label="State" options={states.map((s) => ({ value: s, label: s }))} selected={list('state')} onChange={(v) => update('state', v)} />}
      {cities.length > 0 && <MultiSelect label="City" options={cities.map((s) => ({ value: s, label: s }))} selected={list('city')} onChange={(v) => update('city', v)} />}
      {segments.length > 0 && <MultiSelect label="Segment" options={segments.map((s) => ({ value: s, label: s }))} selected={list('segment')} onChange={(v) => update('segment', v)} />}
      <Popover.Root>
        <Popover.Trigger
          className={cn(
            'inline-flex h-10 items-center gap-1 rounded-md border px-3 text-sm',
            params.get('dateField') ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
          )}
        >
          Dates <ChevronDown className="h-4 w-4" aria-hidden />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="start" sideOffset={4} className="z-50 w-72 space-y-2 rounded-md border border-slate-200 bg-white p-3 shadow-lg">
            <label className="block text-xs font-medium text-slate-600" htmlFor="flt-df">
              Date
            </label>
            <Select id="flt-df" value={params.get('dateField') ?? ''} onChange={(e) => update('dateField', e.target.value ? [e.target.value] : [])}>
              <option value="">— Choose a date —</option>
              {DATE_FIELDS.map((d) => (
                <option key={d} value={d}>
                  {DATE_LABELS[d]}
                </option>
              ))}
              <option value="nextActionDue">Action due</option>
            </Select>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-slate-600" htmlFor="flt-from">
                  From
                </label>
                <Input id="flt-from" type="date" value={params.get('dateFrom') ?? ''} onChange={(e) => update('dateFrom', e.target.value ? [e.target.value] : [])} />
              </div>
              <div>
                <label className="block text-xs text-slate-600" htmlFor="flt-to">
                  To
                </label>
                <Input id="flt-to" type="date" value={params.get('dateTo') ?? ''} onChange={(e) => update('dateTo', e.target.value ? [e.target.value] : [])} />
              </div>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {isAdmin && (
        <Select aria-label="Deleted customers" className="h-10 w-auto" value={params.get('deleted') ?? ''} onChange={(e) => update('deleted', e.target.value ? [e.target.value] : [])}>
          <option value="">Active customers</option>
          <option value="include">Include deleted</option>
          <option value="only">Deleted only</option>
        </Select>
      )}
      {params.get('action') && (
        <button
          className="inline-flex h-10 items-center gap-1 rounded-md border border-brand-500 bg-brand-50 px-3 text-sm text-brand-700"
          onClick={() => update('action', [])}
          aria-label="Remove next action filter"
        >
          Next action: {params.get('action') === 'overdue' ? 'overdue' : 'due soon'} <X className="h-4 w-4" />
        </button>
      )}
      {active && (
        <Button
          variant="ghost"
          onClick={() => {
            const next = new URLSearchParams(params);
            for (const k of FILTER_KEYS) next.delete(k);
            setQ('');
            setParams(next, { replace: true });
          }}
        >
          <X className="h-4 w-4" /> Clear filters
        </Button>
      )}
      {extra}
    </div>
  );
}
