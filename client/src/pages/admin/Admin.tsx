import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { cn, PageHeader } from '../../components/ui';
import { UsersAdmin } from './Users';
import { ModulesAdmin, SettingsAdmin, StagesAdmin } from './Config';
import { ImportAdmin } from './Import';
import { AuditAdmin, DeletedAdmin } from './Audit';

const SECTIONS = [
  ['users', 'Users'],
  ['stages', 'Stages'],
  ['modules', 'Modules'],
  ['settings', 'RAG & notifications'],
  ['import', 'Excel import'],
  ['audit', 'Audit log'],
  ['deleted', 'Deleted records'],
] as const;

export default function AdminPage() {
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader title="Admin" />
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200 scroll-thin" aria-label="Admin sections">
        {SECTIONS.map(([to, label]) => (
          <NavLink
            key={to}
            to={`/admin/${to}`}
            className={({ isActive }) =>
              cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium', isActive ? 'border-brand-700 text-brand-700' : 'border-transparent text-slate-600 hover:text-slate-900')
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<Navigate to="users" replace />} />
        <Route path="users" element={<UsersAdmin />} />
        <Route path="stages" element={<StagesAdmin />} />
        <Route path="modules" element={<ModulesAdmin />} />
        <Route path="settings" element={<SettingsAdmin />} />
        <Route path="import" element={<ImportAdmin />} />
        <Route path="audit" element={<AuditAdmin />} />
        <Route path="deleted" element={<DeletedAdmin />} />
      </Routes>
    </div>
  );
}
