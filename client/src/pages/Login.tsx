import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { errorMessage } from '../lib/api';
import { Button, ErrorBox, Field, Input } from '../components/ui';

export function LoginPage() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const [form, setForm] = useState({ login: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={user.mustChangePassword ? '/change-password' : (loc.state?.from ?? '/')} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = await login(form.login.trim(), form.password);
      nav(u.mustChangePassword ? '/change-password' : (loc.state?.from ?? '/'), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-brand-700 to-brand-800 px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-xl bg-white p-6 shadow-2xl sm:p-8">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="h-10 w-10" />
          <div>
            <h1 className="text-lg font-semibold text-slate-900">BP App - Implementation Tracker</h1>
            <p className="text-xs text-slate-500">PapyrusBP / Papyrus360 customers</p>
          </div>
        </div>
        {error && <ErrorBox error={new Error(error)} />}
        <Field label="Username or email" htmlFor="login">
          <Input id="login" autoComplete="username" autoFocus required value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <Button type="submit" className="w-full" loading={busy}>
          Sign in
        </Button>
        <p className="text-center text-xs text-slate-500">Forgot your password? Ask an Admin to reset it.</p>
      </form>
    </div>
  );
}
