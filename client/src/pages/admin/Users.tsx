import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, KeyRound, Lock, Pencil, Plus, Upload } from 'lucide-react';
import { api, download, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDateTime, ROLE_LABEL } from '../../lib/format';
import type { Role } from '../../lib/types';
import { Badge, Button, Card, Dialog, ErrorBox, Field, Input, Notice, Select, Spinner, Td, Th } from '../../components/ui';
import { useToast } from '../../components/toast';

interface AdminUser {
  id: number;
  name: string;
  username: string;
  email: string | null;
  role: Role;
  active: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
}

function PasswordReveal({ name, password, onClose }: { name: string; password: string; onClose: () => void }) {
  const toast = useToast();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Temporary password" footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-3">
        <p className="text-sm">
          Give this temporary password to <strong>{name}</strong>. They must change it when they first sign in. It will not be shown again.
        </p>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-md bg-slate-100 px-3 py-2 font-mono text-lg">{password}</code>
          <Button
            variant="outline"
            onClick={() => {
              void navigator.clipboard?.writeText(password);
              toast('Copied');
            }}
          >
            <Copy className="h-4 w-4" /> Copy
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function UsersAdmin() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin-users'], queryFn: () => api.get<AdminUser[]>('/admin/users') });
  const [edit, setEdit] = useState<AdminUser | 'new' | null>(null);
  const [f, setF] = useState({ name: '', username: '', email: '', role: 'VIEWER' as Role, active: true });
  const [reveal, setReveal] = useState<{ name: string; password: string } | null>(null);
  const [bulkResults, setBulkResults] = useState<{ row: number; username: string; status: string; message?: string; temporaryPassword?: string }[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-users'] });
    void qc.invalidateQueries({ queryKey: ['users'] });
  };

  const openEdit = (u: AdminUser | 'new') => {
    setEdit(u);
    setF(u === 'new' ? { name: '', username: '', email: '', role: 'VIEWER', active: true } : { name: u.name, username: u.username, email: u.email ?? '', role: u.role, active: u.active });
  };
  const save = useMutation({
    mutationFn: async () => {
      if (edit === 'new') {
        const r = await api.post<{ user: AdminUser; temporaryPassword: string }>('/admin/users', { name: f.name, username: f.username, email: f.email || null, role: f.role });
        setReveal({ name: r.user.name, password: r.temporaryPassword });
      } else {
        await api.patch(`/admin/users/${(edit as AdminUser).id}`, { name: f.name, email: f.email || null, role: f.role, active: f.active });
      }
    },
    onSuccess: () => {
      toast('User saved');
      setEdit(null);
      refresh();
    },
  });
  const reset = useMutation({
    mutationFn: (u: AdminUser) => api.post<{ temporaryPassword: string }>(`/admin/users/${u.id}/reset-password`).then((r) => ({ u, r })),
    onSuccess: ({ u, r }) => {
      setReveal({ name: u.name, password: r.temporaryPassword });
      refresh();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const unlock = useMutation({
    mutationFn: (id: number) => api.post(`/admin/users/${id}/unlock`),
    onSuccess: () => {
      toast('Account unlocked');
      refresh();
    },
  });
  const bulk = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return api.post<{ results: NonNullable<typeof bulkResults> }>('/admin/users/bulk', fd);
    },
    onSuccess: (r) => {
      setBulkResults(r.results);
      refresh();
      if (fileRef.current) fileRef.current.value = '';
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const locked = (u: AdminUser) => !!u.lockedUntil && new Date(u.lockedUntil) > new Date();

  return (
    <div className="space-y-4">
      <Card
        title="Users"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void download('/admin/users/template')}>
              <Download className="h-4 w-4" /> Bulk template
            </Button>
            <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => e.target.files?.[0] && bulk.mutate(e.target.files[0])} />
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} loading={bulk.isPending}>
              <Upload className="h-4 w-4" /> Bulk upload
            </Button>
            <Button size="sm" onClick={() => openEdit('new')}>
              <Plus className="h-4 w-4" /> Add user
            </Button>
          </>
        }
        bodyClassName="p-0"
      >
        {q.isLoading && <Spinner />}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Username</Th>
                <Th>Email</Th>
                <Th>Role</Th>
                <Th>Status</Th>
                <Th>Last sign-in</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {q.data?.map((u) => (
                <tr key={u.id} className="border-t border-slate-100">
                  <Td className="font-medium">{u.name}</Td>
                  <Td>{u.username}</Td>
                  <Td>{u.email}</Td>
                  <Td>
                    <Badge tone={u.role === 'ADMIN' ? 'purple' : u.role === 'EDITOR' ? 'blue' : 'slate'}>{ROLE_LABEL[u.role]}</Badge>
                  </Td>
                  <Td className="space-x-1">
                    {!u.active && <Badge tone="red">Inactive</Badge>}
                    {locked(u) && <Badge tone="amber">Locked</Badge>}
                    {u.mustChangePassword && u.active && <Badge>Must change password</Badge>}
                    {u.active && !locked(u) && !u.mustChangePassword && <Badge tone="green">Active</Badge>}
                  </Td>
                  <Td className="text-xs">{fmtDateTime(u.lastLoginAt) || 'Never'}</Td>
                  <Td className="whitespace-nowrap text-right">
                    {locked(u) && (
                      <Button size="sm" variant="ghost" onClick={() => unlock.mutate(u.id)}>
                        <Lock className="h-4 w-4" /> Unlock
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => confirm(`Reset password for ${u.name}? They will be signed out.`) && reset.mutate(u)}>
                      <KeyRound className="h-4 w-4" /> Reset password
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`Edit ${u.name}`} onClick={() => openEdit(u)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {bulkResults && (
        <Card title="Bulk upload result" actions={<Button size="sm" variant="ghost" onClick={() => setBulkResults(null)}>Close</Button>}>
          <Notice tone="warn">Copy the temporary passwords now. They are not stored and will not be shown again.</Notice>
          <table className="mt-3 w-full">
            <thead>
              <tr>
                <Th>Row</Th>
                <Th>Username</Th>
                <Th>Result</Th>
                <Th>Temporary password</Th>
              </tr>
            </thead>
            <tbody>
              {bulkResults.map((r) => (
                <tr key={r.row} className="border-t border-slate-100">
                  <Td>{r.row}</Td>
                  <Td>{r.username}</Td>
                  <Td>{r.status === 'created' ? <Badge tone="green">Created</Badge> : <span className="text-sm text-red-700">{r.message}</span>}</Td>
                  <Td className="font-mono">{r.temporaryPassword}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Dialog
        open={edit !== null}
        onOpenChange={(o) => !o && setEdit(null)}
        title={edit === 'new' ? 'Add user' : 'Edit user'}
        footer={
          <>
            <Button variant="outline" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!f.name.trim() || !f.username.trim()}>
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
          <Field label="Full name" htmlFor="u-name" required>
            <Input id="u-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Username" htmlFor="u-user" required hint={edit === 'new' ? 'Used to sign in and for @mentions' : 'Cannot be changed'}>
            <Input id="u-user" value={f.username} disabled={edit !== 'new'} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase() })} />
          </Field>
          <Field label="Email (optional)" htmlFor="u-email">
            <Input id="u-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Role" htmlFor="u-role" hint="Viewer: read-only. Editor: updates own customers. Admin: everything.">
            <Select id="u-role" value={f.role} disabled={edit !== 'new' && (edit as AdminUser)?.id === me?.id} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
              <option value="VIEWER">Viewer</option>
              <option value="EDITOR">Editor</option>
              <option value="ADMIN">Admin</option>
            </Select>
          </Field>
          {edit !== 'new' && (edit as AdminUser)?.id !== me?.id && (
            <Field label="Account" htmlFor="u-active">
              <Select id="u-active" value={f.active ? 'yes' : 'no'} onChange={(e) => setF({ ...f, active: e.target.value === 'yes' })}>
                <option value="yes">Active</option>
                <option value="no">Inactive (cannot sign in)</option>
              </Select>
            </Field>
          )}
        </div>
      </Dialog>
      {reveal && <PasswordReveal {...reveal} onClose={() => setReveal(null)} />}
    </div>
  );
}
