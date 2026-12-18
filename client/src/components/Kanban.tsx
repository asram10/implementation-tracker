import { useState } from 'react';
import { Link } from 'react-router-dom';
import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { CalendarClock, GripVertical, MapPin, User } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';
import type { Customer, Stage } from '../lib/types';
import { cn, ProgressBar, RagBadge } from './ui';
import { StageChangeDialog } from './StageChangeDialog';

function Card({ c, draggable }: { c: Customer; draggable: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: c.id, disabled: !draggable, data: { stageId: c.stage.id } });
  return (
    <article
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      className={cn('rounded-md border border-slate-200 bg-white p-3 shadow-sm', isDragging && 'z-10 opacity-80 shadow-lg ring-2 ring-brand-500')}
    >
      <div className="flex items-start gap-1">
        {draggable && (
          <button
            {...listeners}
            {...attributes}
            className="-ml-1 mt-0.5 cursor-grab rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing"
            aria-label={`Move ${c.name} to another stage`}
          >
            <GripVertical className="h-4 w-4" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <Link to={`/customers/${c.id}`} className="block truncate text-sm font-semibold text-slate-900 hover:text-brand-600 hover:underline">
            {c.name}
          </Link>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span>{c.code}</span>
            {c.location && (
              <span className="inline-flex items-center gap-0.5">
                <MapPin className="h-3 w-3" aria-hidden />
                {c.location}
              </span>
            )}
          </div>
        </div>
        <RagBadge rag={c.rag} title={c.ragReasons.join('; ')} />
      </div>
      <ProgressBar value={c.progress} className="mt-2" />
      {c.internalOwner && (
        <p className="mt-2 flex items-center gap-1 text-xs text-slate-600">
          <User className="h-3 w-3" aria-hidden /> {c.internalOwner.name}
        </p>
      )}
      {c.nextAction && (
        <p className={cn('mt-1 text-xs', c.nextActionOverdue ? 'text-red-700' : 'text-slate-700')}>
          <span className="font-medium">Next:</span> {c.nextAction}
          {c.nextActionDue && (
            <span className="ml-1 inline-flex items-center gap-0.5 whitespace-nowrap">
              <CalendarClock className="h-3 w-3" aria-hidden /> {fmtDate(c.nextActionDue)}
              {c.nextActionOverdue && <span className="font-semibold"> (overdue)</span>}
            </span>
          )}
        </p>
      )}
    </article>
  );
}

function Column({ stage, items, canDrag }: { stage: Stage; items: Customer[]; canDrag: (c: Customer) => boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: `stage-${stage.id}`, data: { stageId: stage.id } });
  return (
    <section
      ref={setNodeRef}
      aria-label={`${stage.name}: ${items.length} customers`}
      className={cn('flex w-72 shrink-0 flex-col rounded-lg border bg-slate-100/70', isOver ? 'border-brand-500 bg-brand-50' : 'border-slate-200')}
    >
      <header className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: stage.color }} aria-hidden />
          {stage.name}
        </span>
        <span className="rounded-full bg-white px-2 text-xs font-semibold text-slate-600">{items.length}</span>
      </header>
      <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto p-2 scroll-thin">
        {items.map((c) => (
          <Card key={c.id} c={c} draggable={canDrag(c)} />
        ))}
        {!items.length && <p className="px-2 py-4 text-center text-xs text-slate-400">No customers</p>}
      </div>
    </section>
  );
}

export function KanbanBoard({ customers, stages }: { customers: Customer[]; stages: Stage[] }) {
  const { isEditor } = useAuth();
  const [move, setMove] = useState<{ customer: Customer; toStageId: number } | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );
  const cols = stages.filter((s) => s.active || customers.some((c) => c.stage.id === s.id));
  const onDragEnd = (e: DragEndEvent) => {
    const toStageId = e.over?.data.current?.stageId as number | undefined;
    const c = customers.find((x) => x.id === e.active.id);
    if (c && toStageId && toStageId !== c.stage.id) setMove({ customer: c, toStageId });
  };
  return (
    <>
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="flex gap-3 overflow-x-auto pb-2 scroll-thin">
          {cols.map((s) => (
            <Column key={s.id} stage={s} items={customers.filter((c) => c.stage.id === s.id)} canDrag={(c) => isEditor && c.canEdit} />
          ))}
        </div>
      </DndContext>
      {move && <StageChangeDialog customer={move.customer} initialStageId={move.toStageId} open={!!move} onOpenChange={(o) => !o && setMove(null)} />}
    </>
  );
}
