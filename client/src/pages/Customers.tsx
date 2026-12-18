import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Popover from '@radix-ui/react-popover';
import * as DM from '@radix-ui/react-dropdown-menu';
import { ArrowDown, ArrowUp, Bookmark, ChevronDown, Columns3, Download, FileUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, download, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { FILTER_KEYS, useFilterParams } from '../lib/hooks';
import { fmtDate, fmtMoney, MODULE_STATUS_LABEL } from '../lib/format';
import type { Customer, CustomerDetail } from '../lib/types';
import { Button, cn, ErrorBox, Input, PageHeader, ProgressBar, RagBadge, Spinner, StageBadge, Td, Th } from '../components/ui';
import { FilterBar } from '../components/FilterBar';
import { CustomerFormDialog } from '../components/CustomerForm';
import { useToast } from '../components/toast';

interface ColumnDef {
  key: string;
  label: string;
  kind?: string;
}
interface SavedFilter {
  id: number;
  name: string;
  query: { filters: Record<string, string[]>; sort?: string; dir?: string; columns?: string[] };
}

const COLS_KEY = 'cit.columns';

function cell(c: Customer, key: string) {
  switch (key) {
    case 'code':
      return <span className="text-slate-500">{c.code}</span>;
    case 'name':
      return (
        <Link to={`/customers/${c.id}`} className="font-medium text-brand-700 hover:underline">
          {c.name}
        </Link>
      );
    case 'stage':
      return <StageBadge name={c.stage.name} color={c.stage.color} />;
    case 'rag':
      return <RagBadge rag={c.rag} title={c.ragReasons.join('; ')} />;
    case 'progress':
      return <ProgressBar value={c.progress} className="w-28" />;
    case 'daysInStage':
      return <span className="tabular-nums">{c.daysInStage ?? '—'}</span>;
    case 'nextActionOwner':
      return c.nextActionOwner?.name ?? c.nextActionOwnerText ?? '';
    case 'nextActionDue':
      return <span className={cn('whitespace-nowrap', c.nextActionOverdue && 'font-semibold text-red-700')}>{fmtDate(c.nextActionDue)}{c.nextActionOverdue ? ' ⚠' : ''}</span>;
    case 'internalOwner':
      return c.internalOwner?.name ?? '';
    case 'salesOwner':
      return c.salesOwner?.name ?? '';
    case 'modules':
      return <span className="text-xs">{c.modules.map((m) => `${m.name} (${MODULE_STATUS_LABEL[m.status]})`).join(', ')}</span>;
    case 'dealValue':
      return <span className="whitespace-nowrap tabular-nums">{fmtMoney(c.dealValue, c.currency)}</span>;
    case 'latestUpdate':
      return c.latestUpdate ? <span className="text-xs">{fmtDate(c.latestUpdate.date)}: {c.latestUpdate.summary}</span> : '';
    case 'remarks':
    case 'nextAction':
      return <span className="line-clamp-2 min-w-[180px]">{(c as unknown as Record<string, string | null>)[key]}</span>;
    default: {
      const v = (c as unknown as Record<string, unknown>)[key];
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return <span className="whitespace-nowrap">{fmtDate(v)}</span>;
      return v == null ? '' : String(v);
    }
  }
}

export function CustomersPage() {
  const { isEditor, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [editId, setEditId] = useState<number | null>(null);
  // Load the full record (locations, owners, dates) before opening the edit form.
  const editing = useQuery({ queryKey: ['customer', editId], queryFn: () => api.get<CustomerDetail>(`/customers/${editId}`), enabled: editId !== null, refetchOnWindowFocus: false, staleTime: 60_000 });
  const toast = useToast();
  const qc = useQueryClient();
  const { params, setParams, filterString } = useFilterParams();
  const sort = params.get('sort') ?? 'name';
  const dir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  const [adding, setAdding] = useState(false);

  const colsQ = useQuery({ queryKey: ['columns'], queryFn: () => api.get<{ columns: ColumnDef[]; defaults: string[] }>('/customers/columns'), staleTime: Infinity });
  const [columns, setColumns] = useState<string[] | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(COLS_KEY) ?? 'null');
    } catch {
      return null;
    }
  });
  const visible = columns ?? colsQ.data?.defaults ?? [];
  useEffect(() => {
    if (columns) localStorage.setItem(COLS_KEY, JSON.stringify(columns));
  }, [columns]);

  const listQs = `${filterString}${filterString ? '&' : ''}sort=${sort}&dir=${dir}`;
  const q = useQuery({ queryKey: ['customers', listQs], queryFn: () => api.get<{ items: Customer[]; total: number }>(`/customers?${listQs}`) });

  const saved = useQuery({ queryKey: ['saved-filters'], queryFn: () => api.get<SavedFilter[]>('/me/saved-filters') });
  const [filterName, setFilterName] = useState('');
  const saveFilter = useMutation({
    mutationFn: () => {
      const filters: Record<string, string[]> = {};
      for (const k of FILTER_KEYS) if (params.getAll(k).length) filters[k] = params.getAll(k);
      return api.post('/me/saved-filters', { name: filterName.trim(), query: { filters, sort, dir, columns: visible } });
    },
    onSuccess: () => {
      toast(`Filter "${filterName}" saved`);
      setFilterName('');
      void qc.invalidateQueries({ queryKey: ['saved-filters'] });
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const deleteFilter = useMutation({
    mutationFn: (id: number) => api.del(`/me/saved-filters/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['saved-filters'] }),
  });
  const applyFilter = (f: SavedFilter) => {
    const next = new URLSearchParams();
    for (const [k, vs] of Object.entries(f.query.filters ?? {})) for (const v of vs) next.append(k, v);
    if (f.query.sort) next.set('sort', f.query.sort);
    if (f.query.dir) next.set('dir', f.query.dir);
    setParams(next);
    if (f.query.columns?.length) setColumns(f.query.columns);
  };

  const setSort = (key: string) => {
    const next = new URLSearchParams(params);
    next.set('sort', key);
    next.set('dir', sort === key && dir === 'asc' ? 'desc' : 'asc');
    setParams(next, { replace: true });
  };

  const exportAs = async (format: 'xlsx' | 'csv') => {
    try {
      await download(`/customers/export?${listQs}&format=${format}&columns=${visible.join(',')}`);
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const allCols = colsQ.data?.columns ?? [];
  const label = (k: string) => allCols.find((c) => c.key === k)?.label ?? k;
  const items = q.data?.items ?? [];

  return (
    <div className="mx-auto max-w-[1600px]">
      <PageHeader
        title="Customers"
        subtitle={q.data ? `${q.data.total} customer${q.data.total === 1 ? '' : 's'} shown` : undefined}
        actions={
          <>
            <DM.Root>
              <DM.Trigger asChild>
                <Button variant="outline">
                  <Bookmark className="h-4 w-4" /> Saved filters <ChevronDown className="h-4 w-4" />
                </Button>
              </DM.Trigger>
              <DM.Portal>
                <DM.Content align="end" sideOffset={4} className="z-50 w-72 rounded-md border border-slate-200 bg-white p-2 shadow-lg">
                  {saved.data?.length === 0 && <p className="px-2 py-1 text-sm text-slate-500">No saved filters yet</p>}
                  {saved.data?.map((f) => (
                    <div key={f.id} className="flex items-center gap-1">
                      <DM.Item className="flex-1 cursor-pointer rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-slate-100" onSelect={() => applyFilter(f)}>
                        {f.name}
                      </DM.Item>
                      <button className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete saved filter ${f.name}`} onClick={() => deleteFilter.mutate(f.id)}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <DM.Separator className="my-2 h-px bg-slate-100" />
                  <form
                    className="flex gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (filterName.trim()) saveFilter.mutate();
                    }}
                  >
                    <Input aria-label="Name for this filter" placeholder="Save current view as…" className="h-8" value={filterName} onChange={(e) => setFilterName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                    <Button size="sm" type="submit" disabled={!filterName.trim()} loading={saveFilter.isPending}>
                      Save
                    </Button>
                  </form>
                </DM.Content>
              </DM.Portal>
            </DM.Root>
            <Popover.Root>
              <Popover.Trigger asChild>
                <Button variant="outline">
                  <Columns3 className="h-4 w-4" /> Columns
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content align="end" sideOffset={4} className="z-50 max-h-96 w-64 overflow-y-auto rounded-md border border-slate-200 bg-white p-2 shadow-lg">
                  {allCols.map((c) => (
                    <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-slate-50">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-brand-700"
                        checked={visible.includes(c.key)}
                        disabled={c.key === 'name'}
                        onChange={(e) =>
                          setColumns(e.target.checked ? allCols.map((x) => x.key).filter((k) => k === c.key || visible.includes(k)) : visible.filter((k) => k !== c.key))
                        }
                      />
                      {c.label}
                    </label>
                  ))}
                  <button className="mt-1 w-full rounded px-2 py-1 text-left text-xs font-medium text-brand-600 hover:bg-slate-50" onClick={() => setColumns(colsQ.data?.defaults ?? null)}>
                    Reset to default
                  </button>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <DM.Root>
              <DM.Trigger asChild>
                <Button variant="outline">
                  <Download className="h-4 w-4" /> Export
                </Button>
              </DM.Trigger>
              <DM.Portal>
                <DM.Content align="end" sideOffset={4} className="z-50 min-w-[180px] rounded-md border border-slate-200 bg-white p-1 shadow-lg">
                  <DM.Item className="cursor-pointer rounded px-2 py-2 text-sm outline-none data-[highlighted]:bg-slate-100" onSelect={() => void exportAs('xlsx')}>
                    Excel (.xlsx)
                  </DM.Item>
                  <DM.Item className="cursor-pointer rounded px-2 py-2 text-sm outline-none data-[highlighted]:bg-slate-100" onSelect={() => void exportAs('csv')}>
                    CSV
                  </DM.Item>
                </DM.Content>
              </DM.Portal>
            </DM.Root>
            {isAdmin && (
              <Button variant="outline" onClick={() => navigate('/customers/import')}>
                <FileUp className="h-4 w-4" /> Import from Excel
              </Button>
            )}
            {isEditor && (
              <Button onClick={() => setAdding(true)}>
                <Plus className="h-4 w-4" /> Add customer
              </Button>
            )}
          </>
        }
      />
      <FilterBar customers={q.data?.items} />
      {q.error && <ErrorBox error={q.error} />}
      {q.isLoading && <Spinner />}

      {q.data && (
        <>
          {/* Phones: cards */}
          <ul className="space-y-2 md:hidden">
            {items.map((c) => (
              <li key={c.id}>
                <Link to={`/customers/${c.id}`} className="block rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{c.name}</p>
                      <p className="text-xs text-slate-500">
                        {c.code} · {c.location}
                      </p>
                    </div>
                    <RagBadge rag={c.rag} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <StageBadge name={c.stage.name} color={c.stage.color} />
                    <ProgressBar value={c.progress} className="w-28" />
                  </div>
                  {c.nextAction && (
                    <p className={cn('mt-2 text-xs', c.nextActionOverdue ? 'text-red-700' : 'text-slate-600')}>
                      Next: {c.nextAction} {c.nextActionDue && `· ${fmtDate(c.nextActionDue)}`}
                    </p>
                  )}
                </Link>
                {c.canEdit && !c.deletedAt && (
                  <Button size="sm" variant="outline" className="mt-1 w-full" onClick={() => setEditId(c.id)}>
                    <Pencil className="h-4 w-4" /> Edit {c.name}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {/* Desktop: table */}
          <div className="hidden overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm md:block">
            <table className="w-full">
              <thead>
                <tr>
                  {visible.map((k) => (
                    <Th key={k} aria-sort={sort === k ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                      <button className="inline-flex items-center gap-1 uppercase hover:text-slate-900" onClick={() => setSort(k)}>
                        {label(k)}
                        {sort === k && (dir === 'asc' ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />)}
                      </button>
                    </Th>
                  ))}
                  {isEditor && <Th className="w-px"><span className="sr-only">Actions</span></Th>}
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id} className={cn('border-t border-slate-100 hover:bg-slate-50', c.deletedAt && 'bg-red-50/50 text-slate-500')}>
                    {visible.map((k) => (
                      <Td key={k}>{cell(c, k)}</Td>
                    ))}
                    {isEditor && (
                      <Td className="whitespace-nowrap text-right">
                        {c.canEdit && !c.deletedAt && (
                          <Button size="sm" variant="ghost" aria-label={`Edit ${c.name}`} loading={editId === c.id && editing.data?.id !== c.id && !editing.error} onClick={() => setEditId(c.id)}>
                            <Pencil className="h-4 w-4" /> Edit
                          </Button>
                        )}
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {!items.length && <p className="px-4 py-8 text-center text-sm text-slate-500">No customers match these filters.</p>}
          </div>
        </>
      )}
      <CustomerFormDialog open={adding} onOpenChange={setAdding} />
      {editing.error && editId !== null && <ErrorBox error={editing.error} />}
      <CustomerFormDialog open={editId !== null && editing.data?.id === editId} onOpenChange={(o) => !o && setEditId(null)} customer={editing.data} />
    </div>
  );
}
