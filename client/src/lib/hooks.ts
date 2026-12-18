import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api } from './api';
import type { Module, Settings, Stage, UserRef } from './types';

export const useStages = () => useQuery({ queryKey: ['stages'], queryFn: () => api.get<Stage[]>('/lookups/stages'), staleTime: 60_000 });
export const useModules = () => useQuery({ queryKey: ['modules'], queryFn: () => api.get<Module[]>('/lookups/modules'), staleTime: 60_000 });
export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: () => api.get<UserRef[]>('/lookups/users'), staleTime: 60_000 });
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/lookups/settings'), staleTime: 60_000 });

/** Filter keys shared by the dashboard, customer list, timeline and reports (kept in the URL). */
export const FILTER_KEYS = ['q', 'stage', 'rag', 'owner', 'state', 'city', 'module', 'segment', 'dateField', 'dateFrom', 'dateTo', 'deleted', 'action'] as const;

export function useFilterParams() {
  const [params, setParams] = useSearchParams();
  const filterQuery = new URLSearchParams();
  for (const k of FILTER_KEYS) for (const v of params.getAll(k)) if (v) filterQuery.append(k, v);
  return { params, setParams, filterQuery, filterString: filterQuery.toString() };
}
