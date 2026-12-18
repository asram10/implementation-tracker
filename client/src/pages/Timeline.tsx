import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useFilterParams } from '../lib/hooks';
import type { Customer } from '../lib/types';
import { Card, ErrorBox, PageHeader, Spinner } from '../components/ui';
import { FilterBar } from '../components/FilterBar';
import { Gantt, customerToRow } from '../components/Gantt';

export default function TimelinePage() {
  const { filterString } = useFilterParams();
  const qs = `${filterString}${filterString ? '&' : ''}sort=stage`;
  const q = useQuery({ queryKey: ['customers', qs], queryFn: () => api.get<{ items: Customer[] }>(`/customers?${qs}`) });
  return (
    <div className="mx-auto max-w-[1600px]">
      <PageHeader title="Portfolio timeline" subtitle="Planned vs actual for every customer. Hover a bar for its dates." />
      <FilterBar customers={q.data?.items} />
      {q.error && <ErrorBox error={q.error} />}
      {q.isLoading && <Spinner />}
      {q.data && (
        <Card>
          <Gantt rows={q.data.items.map(customerToRow)} linkRows />
        </Card>
      )}
    </div>
  );
}
