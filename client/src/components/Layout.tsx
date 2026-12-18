import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import * as DM from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BarChart3, CalendarRange, FileText, KeyRound, LayoutDashboard, LogOut, Menu, Settings, Users, X, BookOpen } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { fmtDateTime, ROLE_LABEL } from '../lib/format';
import type { Notification } from '../lib/types';
import { cn } from './ui';

const NAV = [
  { to: '/', label: 'Dashboard', Icon: LayoutDashboard, end: true },
  { to: '/customers', label: 'Customers', Icon: Users },
  { to: '/timeline', label: 'Timeline', Icon: CalendarRange },
  { to: '/reports', label: 'Reports', Icon: BarChart3 },
];

export function Layout() {
  const { user, isAdmin, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();

  const links = (
    <>
      {NAV.map(({ to, label, Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) =>
            cn('flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium', isActive ? 'bg-white/15 text-white' : 'text-brand-100 hover:bg-white/10 hover:text-white')
          }
        >
          <Icon className="h-4 w-4" aria-hidden />
          {label}
        </NavLink>
      ))}
      {isAdmin && (
        <NavLink
          to="/admin"
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) => cn('flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium', isActive ? 'bg-white/15 text-white' : 'text-brand-100 hover:bg-white/10 hover:text-white')}
        >
          <Settings className="h-4 w-4" aria-hidden />
          Admin
        </NavLink>
      )}
      <NavLink
        to="/help"
        onClick={() => setMobileOpen(false)}
        className={({ isActive }) => cn('flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium', isActive ? 'bg-white/15 text-white' : 'text-brand-100 hover:bg-white/10 hover:text-white')}
      >
        <BookOpen className="h-4 w-4" aria-hidden />
        Help
      </NavLink>
    </>
  );

  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      {/* Desktop sidebar */}
      <aside className="no-print hidden w-56 shrink-0 flex-col bg-brand-700 px-3 py-4 lg:flex">
        <Link to="/" className="mb-6 flex items-center gap-2 px-2 text-white">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          <span className="text-sm font-semibold leading-tight">
            BP App
            <br />
            Implementation Tracker
          </span>
        </Link>
        <nav className="flex flex-col gap-1" aria-label="Main">
          {links}
        </nav>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-brand-700 px-3 py-4">
            <button className="mb-4 self-end rounded p-1 text-white hover:bg-white/10" aria-label="Close menu" onClick={() => setMobileOpen(false)}>
              <X className="h-5 w-5" />
            </button>
            <nav className="flex flex-col gap-1" aria-label="Main">
              {links}
            </nav>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-slate-200 bg-white px-3 sm:px-5">
          <button className="rounded p-2 text-slate-700 hover:bg-slate-100 lg:hidden" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
            <Menu className="h-5 w-5" />
          </button>
          <span className="truncate font-semibold text-brand-700 lg:hidden">BP App - Implementation Tracker</span>
          <div className="flex-1" />
          <NotificationBell />
          <DM.Root>
            <DM.Trigger className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-100" aria-label="Account menu">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
                {user?.name
                  .split(' ')
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join('')}
              </span>
              <span className="hidden text-left sm:block">
                <span className="block font-medium leading-tight">{user?.name}</span>
                <span className="block text-xs text-slate-500">{user ? ROLE_LABEL[user.role] : ''}</span>
              </span>
            </DM.Trigger>
            <DM.Portal>
              <DM.Content align="end" sideOffset={6} className="z-50 min-w-[200px] rounded-md border border-slate-200 bg-white p-1 shadow-lg">
                <DM.Item className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm outline-none data-[highlighted]:bg-slate-100" onSelect={() => navigate('/change-password')}>
                  <KeyRound className="h-4 w-4" /> Change password
                </DM.Item>
                {isAdmin && (
                  <DM.Item className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm outline-none data-[highlighted]:bg-slate-100" onSelect={() => window.open('/api/docs', '_blank')}>
                    <FileText className="h-4 w-4" /> API documentation
                  </DM.Item>
                )}
                <DM.Separator className="my-1 h-px bg-slate-100" />
                <DM.Item className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm text-red-700 outline-none data-[highlighted]:bg-red-50" onSelect={() => void logout()}>
                  <LogOut className="h-4 w-4" /> Sign out
                </DM.Item>
              </DM.Content>
            </DM.Portal>
          </DM.Root>
        </header>
        <main id="main" className="min-w-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5 sm:py-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function NotificationBell() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const count = useQuery({
    queryKey: ['notif-count'],
    queryFn: () => api.get<{ unread: number }>('/me/notifications/unread-count'),
    refetchInterval: 60_000,
  });
  const list = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ unread: number; items: Notification[] }>('/me/notifications'),
    enabled: open,
  });
  const markAll = useMutation({
    mutationFn: () => api.post('/me/notifications/read-all'),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      void qc.invalidateQueries({ queryKey: ['notif-count'] });
    },
  });
  const openOne = async (n: Notification) => {
    if (!n.readAt) await api.post(`/me/notifications/${n.id}/read`).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: ['notifications'] });
    void qc.invalidateQueries({ queryKey: ['notif-count'] });
    setOpen(false);
    if (n.link) navigate(n.link);
  };
  const unread = count.data?.unread ?? 0;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="relative rounded-md p-2 text-slate-700 hover:bg-slate-100" aria-label={`Notifications, ${unread} unread`}>
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[11px] font-semibold leading-[18px] text-white">{unread > 99 ? '99+' : unread}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} className="z-50 w-[min(92vw,380px)] rounded-lg border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
            <span className="text-sm font-semibold">Notifications</span>
            <button className="text-xs font-medium text-brand-600 hover:underline disabled:opacity-40" disabled={!unread} onClick={() => markAll.mutate()}>
              Mark all read
            </button>
          </div>
          <ul className="max-h-[60vh] overflow-y-auto">
            {list.isLoading && <li className="px-3 py-6 text-center text-sm text-slate-500">Loading…</li>}
            {list.data?.items.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">No notifications yet</li>}
            {list.data?.items.map((n) => (
              <li key={n.id}>
                <button onClick={() => void openOne(n)} className={cn('block w-full border-b border-slate-50 px-3 py-2 text-left hover:bg-slate-50', !n.readAt && 'bg-brand-50')}>
                  <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
                    {!n.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-label="Unread" />}
                    {n.title}
                  </span>
                  {n.body && <span className="mt-0.5 block text-xs text-slate-600 line-clamp-2">{n.body}</span>}
                  <span className="mt-0.5 block text-[11px] text-slate-400">{fmtDateTime(n.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
