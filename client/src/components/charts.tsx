import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Table2, BarChart3 } from 'lucide-react';
import { Card, Td, Th } from './ui';

// Chart colours (dataviz reference palette): one hue for single-series magnitude.
export const SERIES_1 = '#257de0';
const GRID = '#e5e7eb';
const AXIS_TEXT = '#666666';

export interface BarDatum {
  label: string;
  value: number | null;
  hint?: string;
}

/** Card with a chart, and a table view of the same numbers (accessibility). */
export function ChartCard({ title, rows, valueLabel, children, empty }: { title: string; rows: BarDatum[]; valueLabel: string; children: ReactNode; empty?: boolean }) {
  const [table, setTable] = useState(false);
  return (
    <Card
      title={title}
      actions={
        <button
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
          onClick={() => setTable((t) => !t)}
          aria-pressed={table}
        >
          {table ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
          {table ? 'Chart' : 'Table'}
        </button>
      }
    >
      {empty ? (
        <p className="py-10 text-center text-sm text-slate-500">No data yet</p>
      ) : table ? (
        <table className="w-full">
          <thead>
            <tr>
              <Th />
              <Th className="text-right">{valueLabel}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-slate-100">
                <Td>{r.label}</Td>
                <Td className="text-right tabular-nums">{r.value ?? '—'}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        children
      )}
    </Card>
  );
}

function TooltipBox({ active, payload, label, unit }: { active?: boolean; payload?: { value: number; payload: BarDatum }[]; label?: string; unit: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-md">
      <div className="font-semibold text-slate-800">{label}</div>
      <div className="text-slate-600">
        {p.value} {unit}
      </div>
      {p.payload.hint && <div className="text-slate-500">{p.payload.hint}</div>}
    </div>
  );
}

/** Thin single-series column chart with rounded data ends, recessive grid and a hover tooltip. */
export function SimpleBarChart({ data, unit, height = 220, horizontal = false }: { data: BarDatum[]; unit: string; height?: number; horizontal?: boolean }) {
  const label = data.map((d) => `${d.label}: ${d.value ?? 'no data'} ${unit}`).join(', ');
  if (horizontal) {
    // Long category names (e.g. stage names) read on the left instead of colliding under the bars.
    const longest = Math.max(0, ...data.map((d) => d.label.length));
    const labelWidth = Math.min(170, Math.max(70, longest * 6.6));
    return (
      <div style={{ height: Math.max(height, data.length * 34 + 30) }} role="img" aria-label={label}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }} barCategoryGap="24%">
            <CartesianGrid horizontal={false} stroke={GRID} />
            <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={false} />
            <YAxis type="category" dataKey="label" width={labelWidth} tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={{ stroke: GRID }} interval={0} />
            <Tooltip cursor={{ fill: '#f1f5f9' }} content={<TooltipBox unit={unit} />} />
            <Bar dataKey="value" fill={SERIES_1} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }
  return (
    <div style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={{ stroke: GRID }} interval={0} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={false} width={44} />
          <Tooltip cursor={{ fill: '#f1f5f9' }} content={<TooltipBox unit={unit} />} />
          <Bar dataKey="value" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
