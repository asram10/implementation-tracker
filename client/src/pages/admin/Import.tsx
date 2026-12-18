import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, Upload, XCircle } from 'lucide-react';
import { api, download, errorMessage } from '../../lib/api';
import { useModules, useUsers } from '../../lib/hooks';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { Badge, Button, Card, Checkbox, cn, ErrorBox, Notice, Select, Spinner, Td, Th } from '../../components/ui';
import { useToast } from '../../components/toast';

interface TrackerRow {
  rowNo: number;
  code: string | null;
  name: string | null;
  status: string | null;
  location: string | null;
  actionOwner: string | null;
  accountOwner: string | null;
  modules: string[];
  dates: Record<string, string | null>;
  errors: string[];
  warnings: string[];
  existingId: number | null;
}
interface Preview {
  jobId: number;
  fileName: string;
  sheetsFound: string[];
  tracker: TrackerRow[];
  history: { rowNo: number; date: string | null; code: string | null; oldStatus: string | null; newStatus: string | null; updatedBy: string | null; errors: string[] }[];
  users: { name: string; suggestedUserId: number | null }[];
  modules: { name: string; suggestedModuleId: number | null }[];
  rules: { stage: string; stageId: number | null; progress: number | null; entryCriteria: string | null; exitCriteria: string | null; differs: boolean }[];
  amberDays: number | null;
  summary: { rows: number; valid: number; withErrors: number; toCreate: number; existing: number; historyRows: number; historyErrors: number };
}
interface Result {
  created: number;
  updated: number;
  skipped: number;
  errors: { row: number; message: string }[];
  skippedRows: { row: number; reason: string }[];
  historyImported: number;
  historySkipped: number;
  usersCreated: { name: string; username: string; temporaryPassword?: string }[];
  modulesCreated: string[];
  rulesApplied: boolean;
}

export function ImportAdmin() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: users = [] } = useUsers();
  const { data: modules = [] } = useModules();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [userMap, setUserMap] = useState<Record<string, string>>({});
  const [moduleMap, setModuleMap] = useState<Record<string, string>>({});
  const [opts, setOpts] = useState({ updateExisting: false, importHistory: true, applyRules: false });
  const [rowFilter, setRowFilter] = useState<'all' | 'errors' | 'warnings'>('all');
  const log = useQuery({ queryKey: ['import-jobs'], queryFn: () => api.get<{ id: number; fileName: string; status: string; result: Result | null; createdAt: string; user: { name: string } }[]>('/import/jobs') });

  const upload = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return api.post<Preview>('/import/preview', fd);
    },
    onSuccess: (p) => {
      setPreview(p);
      setResult(null);
      setUserMap(Object.fromEntries(p.users.map((u) => [u.name, u.suggestedUserId ? String(u.suggestedUserId) : ''])));
      setModuleMap(Object.fromEntries(p.modules.map((m) => [m.name, m.suggestedModuleId ? String(m.suggestedModuleId) : 'create'])));
      setOpts({ updateExisting: p.summary.existing > 0 ? false : false, importHistory: true, applyRules: false });
      void qc.invalidateQueries({ queryKey: ['import-jobs'] });
      if (fileRef.current) fileRef.current.value = '';
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const confirm = useMutation({
    mutationFn: () => {
      const toVal = (v: string) => (v === '' ? null : v === 'create' ? 'create' : Number(v));
      return api.post<Result>(`/import/jobs/${preview!.jobId}/confirm`, {
        ...opts,
        userMap: Object.fromEntries(Object.entries(userMap).map(([k, v]) => [k, toVal(v)])),
        moduleMap: Object.fromEntries(Object.entries(moduleMap).map(([k, v]) => [k, toVal(v)])),
      });
    },
    onSuccess: (r) => {
      setResult(r);
      setPreview(null);
      void qc.invalidateQueries();
      toast(`Import finished: ${r.created} created, ${r.updated} updated`);
    },
  });
  const cancel = useMutation({
    mutationFn: () => api.post(`/import/jobs/${preview!.jobId}/cancel`),
    onSuccess: () => {
      setPreview(null);
      void qc.invalidateQueries({ queryKey: ['import-jobs'] });
    },
  });

  const rows = (preview?.tracker ?? []).filter((r) => (rowFilter === 'errors' ? r.errors.length : rowFilter === 'warnings' ? r.warnings.length : true));
  const rulesDiffer = preview?.rules.some((r) => r.differs);

  return (
    <div className="space-y-4">
      <Card
        title="Import customers from the Excel tracker"
        actions={
          <Button variant="outline" size="sm" onClick={() => void download('/import/template')}>
            <Download className="h-4 w-4" /> Download blank template
          </Button>
        }
      >
        <div className="space-y-3 text-sm">
          <p>
            Upload <strong>PapyrusBP_Customer_Implementation_Tracker.xlsx</strong> (or the template). The <em>Tracker</em> sheet becomes customers, <em>History_</em> becomes stage history, and the <em>Rules</em> sheet can update stage
            settings. Progress, RAG and Days in stage are worked out by the app, so those columns are ignored. Nothing is saved until you confirm.
          </p>
          <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])} />
          <Button onClick={() => fileRef.current?.click()} loading={upload.isPending}>
            <Upload className="h-4 w-4" /> Choose .xlsx file
          </Button>
        </div>
      </Card>

      {result && (
        <Card title="Import result" actions={<Button size="sm" variant="ghost" onClick={() => setResult(null)}>Close</Button>}>
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge tone="green">{result.created} created</Badge>
              <Badge tone="blue">{result.updated} updated</Badge>
              <Badge>{result.skipped} skipped</Badge>
              <Badge tone={result.errors.length ? 'red' : 'slate'}>{result.errors.length} errors</Badge>
              <Badge>{result.historyImported} history rows imported</Badge>
              {result.rulesApplied && <Badge tone="purple">Rules applied</Badge>}
            </div>
            {result.usersCreated.length > 0 && (
              <Notice tone="warn">
                <p className="font-medium">New Editor accounts. Copy these temporary passwords now; they are not shown again:</p>
                <ul className="mt-1 font-mono text-xs">
                  {result.usersCreated.map((u) => (
                    <li key={u.username}>
                      {u.name}: {u.username} / {u.temporaryPassword}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
            {result.modulesCreated.length > 0 && <p>Modules added to the master: {result.modulesCreated.join(', ')}</p>}
            {result.errors.length > 0 && (
              <ul className="list-disc pl-5 text-red-700">
                {result.errors.map((e, i) => (
                  <li key={i}>
                    Row {e.row}: {e.message}
                  </li>
                ))}
              </ul>
            )}
            {result.skippedRows.length > 0 && (
              <ul className="list-disc pl-5 text-slate-600">
                {result.skippedRows.map((e, i) => (
                  <li key={i}>
                    Row {e.row}: {e.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      )}

      {preview && (
        <>
          <Card title={`Preview: ${preview.fileName}`}>
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge>{preview.summary.rows} rows</Badge>
              <Badge tone="green">{preview.summary.toCreate} new</Badge>
              <Badge tone="blue">{preview.summary.existing} already exist</Badge>
              <Badge tone={preview.summary.withErrors ? 'red' : 'slate'}>{preview.summary.withErrors} with errors (will be skipped)</Badge>
              <Badge>
                {preview.summary.historyRows} history rows{preview.summary.historyErrors ? `, ${preview.summary.historyErrors} with errors` : ''}
              </Badge>
              <span className="text-xs text-slate-500">Sheets: {preview.sheetsFound.join(', ')}</span>
            </div>
          </Card>

          <Card
            title="Tracker rows"
            actions={
              <Select aria-label="Show rows" className="h-8 w-40" value={rowFilter} onChange={(e) => setRowFilter(e.target.value as typeof rowFilter)}>
                <option value="all">All rows</option>
                <option value="errors">Errors only</option>
                <option value="warnings">Warnings only</option>
              </Select>
            }
            bodyClassName="p-0"
          >
            <div className="max-h-[480px] overflow-auto">
              <table className="w-full min-w-[900px]">
                <thead className="sticky top-0">
                  <tr>
                    <Th>Row</Th>
                    <Th>ID</Th>
                    <Th>Customer</Th>
                    <Th>Status</Th>
                    <Th>Location</Th>
                    <Th>Owners</Th>
                    <Th>Result</Th>
                    <Th>Problems</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.rowNo} className={cn('border-t border-slate-100', r.errors.length ? 'bg-red-50' : r.warnings.length ? 'bg-amber-50/50' : '')}>
                      <Td className="tabular-nums">{r.rowNo}</Td>
                      <Td>{r.code ?? <span className="text-slate-400">auto</span>}</Td>
                      <Td className="font-medium">{r.name}</Td>
                      <Td>{r.status}</Td>
                      <Td>{r.location}</Td>
                      <Td className="text-xs">{[r.accountOwner, r.actionOwner].filter(Boolean).join(' / ')}</Td>
                      <Td>
                        {r.errors.length ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700">
                            <XCircle className="h-4 w-4" aria-hidden /> Skip
                          </span>
                        ) : r.existingId ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700">{opts.updateExisting ? 'Update' : 'Exists, skip'}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700">
                            <CheckCircle2 className="h-4 w-4" aria-hidden /> Create
                          </span>
                        )}
                      </Td>
                      <Td className="text-xs">
                        {r.errors.map((e) => (
                          <p key={e} className="text-red-700">
                            {e}
                          </p>
                        ))}
                        {r.warnings.map((w) => (
                          <p key={w} className="flex items-start gap-1 text-amber-800">
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden /> {w}
                          </p>
                        ))}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Map people" bodyClassName="p-0">
              {preview.users.length === 0 ? (
                <p className="p-4 text-sm text-slate-500">No owner names in the file.</p>
              ) : (
                <table className="w-full">
                  <thead>
                    <tr>
                      <Th>Name in Excel</Th>
                      <Th>App user</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.users.map((u) => (
                      <tr key={u.name} className="border-t border-slate-100">
                        <Td>{u.name}</Td>
                        <Td>
                          <Select aria-label={`Map ${u.name}`} className="h-8" value={userMap[u.name] ?? ''} onChange={(e) => setUserMap({ ...userMap, [u.name]: e.target.value })}>
                            <option value="">Leave blank (keep name as text for action owner)</option>
                            <option value="create">Create new Editor account</option>
                            {users.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name}
                              </option>
                            ))}
                          </Select>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card title="Map modules" bodyClassName="p-0">
              {preview.modules.length === 0 ? (
                <p className="p-4 text-sm text-slate-500">No modules in the file.</p>
              ) : (
                <table className="w-full">
                  <thead>
                    <tr>
                      <Th>Name in Excel</Th>
                      <Th>Module</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.modules.map((m) => (
                      <tr key={m.name} className={cn('border-t border-slate-100', !m.suggestedModuleId && 'bg-amber-50/50')}>
                        <Td>{m.name}</Td>
                        <Td>
                          <Select aria-label={`Map module ${m.name}`} className="h-8" value={moduleMap[m.name] ?? ''} onChange={(e) => setModuleMap({ ...moduleMap, [m.name]: e.target.value })}>
                            <option value="">Ignore</option>
                            <option value="create">Add "{m.name}" to module master</option>
                            {modules.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name}
                              </option>
                            ))}
                          </Select>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>

          {preview.history.some((h) => h.errors.length) && (
            <Card title="History rows with problems">
              <ul className="list-disc pl-5 text-sm text-red-700">
                {preview.history
                  .filter((h) => h.errors.length)
                  .map((h) => (
                    <li key={h.rowNo}>
                      History_ row {h.rowNo}: {h.errors.join('; ')}
                    </li>
                  ))}
              </ul>
            </Card>
          )}

          {preview.rules.length > 0 && (
            <Card title="Rules sheet" bodyClassName="p-0">
              <table className="w-full">
                <thead>
                  <tr>
                    <Th>Status</Th>
                    <Th>Progress</Th>
                    <Th>Entry</Th>
                    <Th>Exit</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {preview.rules.map((r) => (
                    <tr key={r.stage} className="border-t border-slate-100">
                      <Td>{r.stage}</Td>
                      <Td>{r.progress ?? '—'}%</Td>
                      <Td className="text-xs">{r.entryCriteria}</Td>
                      <Td className="text-xs">{r.exitCriteria}</Td>
                      <Td>{!r.stageId ? <Badge tone="red">Unknown stage</Badge> : r.differs ? <Badge tone="amber">Differs from app</Badge> : <Badge tone="green">Same</Badge>}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.amberDays !== null && <p className="px-4 py-2 text-sm">Amber warning in file: {preview.amberDays} days</p>}
            </Card>
          )}

          <Card title="Confirm import">
            <div className="space-y-3">
              <Checkbox label={`Update the ${preview.summary.existing} customers that already exist (matched by ID)`} checked={opts.updateExisting} onChange={(v) => setOpts({ ...opts, updateExisting: v })} />
              <Checkbox label="Import the History_ sheet into stage history (identical rows are not duplicated)" checked={opts.importHistory} onChange={(v) => setOpts({ ...opts, importHistory: v })} />
              <Checkbox
                label={rulesDiffer ? 'Apply the Rules sheet to stage progress % and criteria, and the amber warning days' : 'Apply the Rules sheet (no differences found)'}
                checked={opts.applyRules}
                onChange={(v) => setOpts({ ...opts, applyRules: v })}
              />
              {confirm.error && <ErrorBox error={confirm.error} />}
              <div className="flex gap-2">
                <Button onClick={() => confirm.mutate()} loading={confirm.isPending}>
                  Import now
                </Button>
                <Button variant="outline" onClick={() => cancel.mutate()}>
                  Cancel
                </Button>
              </div>
            </div>
          </Card>
        </>
      )}

      <Card title="Import log" bodyClassName="p-0">
        {log.isLoading && <Spinner />}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr>
                <Th>When</Th>
                <Th>File</Th>
                <Th>By</Th>
                <Th>Status</Th>
                <Th>Result</Th>
              </tr>
            </thead>
            <tbody>
              {log.data?.map((j) => (
                <tr key={j.id} className="border-t border-slate-100">
                  <Td className="whitespace-nowrap text-xs">{fmtDateTime(j.createdAt)}</Td>
                  <Td>{j.fileName}</Td>
                  <Td>{j.user.name}</Td>
                  <Td>
                    <Badge tone={j.status === 'COMPLETED' ? 'green' : j.status === 'PREVIEW' ? 'blue' : 'slate'}>{j.status.toLowerCase()}</Badge>
                  </Td>
                  <Td className="text-xs">
                    {j.result
                      ? `${j.result.created} created, ${j.result.updated} updated, ${j.result.skipped} skipped, ${j.result.errors.length} errors, ${j.result.historyImported} history`
                      : '—'}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
          {log.data?.length === 0 && <p className="px-4 py-6 text-center text-sm text-slate-500">No imports yet.</p>}
        </div>
      </Card>
      <p className="text-xs text-slate-500">Dates in the file may be Excel dates or text like {fmtDate('2026-12-31')}, 31/12/2026 or 2026-12-31 (day first).</p>
    </div>
  );
}
