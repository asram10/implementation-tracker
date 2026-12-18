import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { api, errorMessage } from '../lib/api';
import { Button, ErrorBox, Field, Input, Notice } from '../components/ui';
import { useToast } from '../components/toast';

export function ChangePasswordPage() {
  const { user, refresh, logout } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const forced = !!user?.mustChangePassword;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (f.next !== f.confirm) return setError('The new passwords do not match');
    setBusy(true);
    try {
      await api.post('/auth/change-password', { currentPassword: f.current, newPassword: f.next });
      await refresh();
      toast('Password changed');
      nav('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-lg font-semibold">Change password</h1>
        {forced && <Notice tone="warn">Please choose your own password before you continue.</Notice>}
        {error && <ErrorBox error={new Error(error)} />}
        <Field label={forced ? 'Temporary password' : 'Current password'} htmlFor="cur">
          <Input id="cur" type="password" autoComplete="current-password" required value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
        </Field>
        <Field label="New password" htmlFor="new" hint="At least 8 characters, with letters and numbers">
          <Input id="new" type="password" autoComplete="new-password" required minLength={8} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
        </Field>
        <Field label="Confirm new password" htmlFor="conf">
          <Input id="conf" type="password" autoComplete="new-password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" loading={busy} className="flex-1">
            Save password
          </Button>
          {forced ? (
            <Button type="button" variant="outline" onClick={() => void logout()}>
              Sign out
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={() => nav(-1)}>
              Cancel
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
