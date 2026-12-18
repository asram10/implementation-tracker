import { Link, Navigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Button, PageHeader } from '../components/ui';
import { ImportAdmin } from './admin/Import';

/** Excel import, reached from the Customers page. Admin only (the API enforces this too). */
export default function CustomerImportPage() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return <Navigate to="/customers" replace />;
  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        title="Import customers from Excel"
        subtitle="Upload the tracker workbook or the template, check the preview, then import. Nothing is saved until you click Import now."
        actions={
          <Link to="/customers">
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4" /> Back to customers
            </Button>
          </Link>
        }
      />
      <ImportAdmin />
    </div>
  );
}
