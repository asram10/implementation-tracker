import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import { AuthProvider, useAuth } from './lib/auth';
import { ToastProvider } from './components/toast';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { ApiError } from './lib/api';
import { LoginPage } from './pages/Login';
import { ChangePasswordPage } from './pages/ChangePassword';
import { DashboardPage } from './pages/Dashboard';
import { CustomersPage } from './pages/Customers';
import { CustomerDetailPage } from './pages/CustomerDetail';

const TimelinePage = lazy(() => import('./pages/Timeline'));
const ReportsPage = lazy(() => import('./pages/Reports'));
const AdminPage = lazy(() => import('./pages/admin/Admin'));
const HelpPage = lazy(() => import('./pages/Help'));
const CustomerImportPage = lazy(() => import('./pages/CustomerImport'));

const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
    },
  },
});

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (user.mustChangePassword && loc.pathname !== '/change-password') return <Navigate to="/change-password" replace />;
  return <>{children}</>;
}

function AdminOnly({ children }: { children: React.ReactNode }) {
  const { isAdmin } = useAuth();
  return isAdmin ? <>{children}</> : <Navigate to="/" replace />;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/change-password"
        element={
          <Protected>
            <ChangePasswordPage />
          </Protected>
        }
      />
      <Route
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="customers/import" element={<Suspense fallback={<Spinner />}><CustomerImportPage /></Suspense>} />
        <Route path="customers/:id" element={<CustomerDetailPage />} />
        <Route path="timeline" element={<Suspense fallback={<Spinner />}><TimelinePage /></Suspense>} />
        <Route path="reports" element={<Suspense fallback={<Spinner />}><ReportsPage /></Suspense>} />
        <Route path="help" element={<Suspense fallback={<Spinner />}><HelpPage /></Suspense>} />
        <Route
          path="admin/*"
          element={
            <AdminOnly>
              <Suspense fallback={<Spinner />}>
                <AdminPage />
              </Suspense>
            </AdminOnly>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <AuthProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
