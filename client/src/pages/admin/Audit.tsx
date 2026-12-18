import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { useUsers } from '../../lib/hooks';
import { fmtDateTime } from '../../lib/format';
import type { AuditRow } from '../../lib/types';
import { Button, Card, Empty, Select, Spinner, Td, Th } from '../../components/ui';
import { useToast } from '../../components/toast';

const ENTITY_TYPES = ['Customer', 'CustomerModule', 'Contact', 'Task', 'Issue', 'StatusUpdate', 'Document', 'Comment', 'User', 'Stage', 'Module', 'Setting', 'ImportJob'];

export function AuditAdmin() {
  const { data: users = [] } = useUsers();
  const [filters, setFilters] = useState({ entityType: '', userId: '', page: 1 });
  const qs = new URLSearchParams({ page: String(filters.page), limit: '100', ...(filters.entityType ? { entityType: filters.entityType } : {}), ...(filters.userId ? { userId: filters.userId } : {}) });
  const q = useQuery({ queryKey: ['audit', qs.toString()], queryFn: () => api.get<{ total: number; page: number; pageSize: number; rows: AuditRow[] }>(`/admin/audit?${qs}`) });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  return (
    <Card
      title="Audit log"
      actions={
        <>
          <Select aria-label="Record type" className="h-8 w-44" value={filters.entityType} onChange={(e) => setFilters({ ...filters, entityType: e.target.value, page: 1 })}>
            <option value="">All record types</option>
            {ENTITY_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
          <Select aria-label="User" className="h-8 w-44" value={filters.userId} onChange={(e) => setFilters({ ...filters, userId: e.target.value, page: 1 })}>
            <option value="">All users</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </>
      }
      bodyClassName="p-0"
    >
      {q.isLoading && <Spinner />}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px]">
          <thead>
            <tr>
              <Th>When</Th>
              <Th>Who</Th>
              <Th>Action</Th>
              <Th>Record</Th>
              <Th>Field</Th>
              <Th>Old value</Th>
              <Th>New value</Th>
            </tr>
          </thead>
          <tbody>
            {q.data?.rows.map((a) => (
              <tr key={a.id} className="border-t border-slate-100 align-top">
                <Td className="whitespace-nowrap text-xs">{fmtDateTime(a.createdAt)}</Td>
                <Td>{a.user?.name ?? 'System'}</Td>
                <Td className="text-xs font-medium">{a.action}</Td>
                <Td className="text-xs">
                  {a.customerId ? (
                    <Link to={`/customers/${a.customerId}?tab=activity`} className="text-brand-700 hover:underline">
                      {a.entityType} #{a.entityId}
                    </Link>
                  ) : (
                    `${a.entityType} ${a.entityId}`
                  )}
                </Td>
                <Td className="text-xs">{a.field}</Td>
                <Td className="max-w-[240px] break-words text-xs text-slate-600">{a.oldValue}</Td>
                <Td className="max-w-[240px] break-words text-xs">{a.newValue}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 text-sm">
        <span className="text-slate-500">{q.data?.total ?? 0} entries</span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>
            Previous
          </Button>
          <span>
            Page {filters.page} of {pages}
          </span>
          <Button size="sm" variant="outline" disabled={filters.page >= pages} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>
            Next
          </Button>
        </div>
      </div>
    </Card>
  );
}

type Deleted = {
  customers: { id: number; code: string; name: string; deletedAt: string }[];
  tasks: { id: number; title: string; deletedAt: string; customer: { id: number; name: string } }[];
  issues: { id: number; title: string; deletedAt: string; customer: { id: number; name: string } }[];
  updates: { id: number; summary: string; deletedAt: string; customer: { id: number; name: string } }[];
  documents: { id: number; title: string; deletedAt: string; customer: { id: number; name: string } }[];
};

export function DeletedAdmin() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['deleted'], queryFn: () => api.get<Deleted>('/admin/deleted') });
  const restore = useMutation({
    mutationFn: ({ type, id }: { type: string; id: number }) => (type === 'customer' ? api.post(`/customers/${id}/restore`) : api.post(`/admin/restore/${type}/${id}`)),
    onSuccess: () => {
      toast('Restored');
      void qc.invalidateQueries();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (q.isLoading || !q.data) return <Spinner />;
  const d = q.data;
  const sections: [string, string, { id: number; label: string; customer?: { id: number; name: string }; deletedAt: string }[]][] = [
    ['Customers', 'customer', d.customers.map((x) => ({ id: x.id, label: `${x.code} ${x.name}`, deletedAt: x.deletedAt }))],
    ['Tasks', 'task', d.tasks.map((x) => ({ id: x.id, label: x.title, customer: x.customer, deletedAt: x.deletedAt }))],
    ['Issues', 'issue', d.issues.map((x) => ({ id: x.id, label: x.title, customer: x.customer, deletedAt: x.deletedAt }))],
    ['Status updates', 'update', d.updates.map((x) => ({ id: x.id, label: x.summary.slice(0, 80), customer: x.customer, deletedAt: x.deletedAt }))],
    ['Documents', 'document', d.documents.map((x) => ({ id: x.id, label: x.title, customer: x.customer, deletedAt: x.deletedAt }))],
  ];
  const total = sections.reduce((a, s) => a + s[2].length, 0);
  return (
    <div className="space-y-4">
      {total === 0 && <Empty>Nothing has been deleted.</Empty>}
      {sections
        .filter((s) => s[2].length)
        .map(([title, type, rows]) => (
          <Card key={type} title={title} bodyClassName="p-0">
            <table className="w-full">
              <thead>
                <tr>
                  <Th>Record</Th>
                  <Th>Customer</Th>
                  <Th>Deleted</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100">
                    <Td>{r.label}</Td>
                    <Td>{r.customer && <Link to={`/customers/${r.customer.id}`} className="text-brand-700 hover:underline">{r.customer.name}</Link>}</Td>
                    <Td className="text-xs">{fmtDateTime(r.deletedAt)}</Td>
                    <Td className="text-right">
                      <Button size="sm" variant="outline" onClick={() => restore.mutate({ type, id: r.id })}>
                        <RotateCcw className="h-4 w-4" /> Restore
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ))}
    </div>
  );
}
