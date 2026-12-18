import { useAuth } from '../lib/auth';
import { useStages } from '../lib/hooks';
import { Card, PageHeader, RagBadge } from '../components/ui';

export default function HelpPage() {
  const { isAdmin } = useAuth();
  const { data: stages = [] } = useStages();
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="Help" subtitle="How the tracker works" />
      <Card title="Who can do what">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li><strong>Viewer:</strong> sees everything, changes nothing.</li>
          <li><strong>Editor:</strong> updates customers they own (implementation manager, sales owner or next-action owner) or are a team member of. Can add customers and comment anywhere.</li>
          <li><strong>Admin:</strong> everything, plus users, stages, modules, settings, Excel import, audit log and restoring deleted records.</li>
        </ul>
      </Card>
      <Card title="Stages">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500">
              <th className="py-1">Stage</th>
              <th className="py-1">Progress</th>
              <th className="py-1">Enter when</th>
              <th className="py-1">Leave when</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((s) => (
              <tr key={s.id} className="border-t border-slate-100 align-top">
                <td className="py-1.5 pr-2 font-medium">{s.name}</td>
                <td className="py-1.5 pr-2 tabular-nums">{s.progressPercent}%</td>
                <td className="py-1.5 pr-2">{s.entryCriteria}</td>
                <td className="py-1.5">{s.exitCriteria}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
          <li>Use <strong>Change stage</strong> (or drag a card on the dashboard board). A note is always required.</li>
          <li>Implementation Started needs the Approval actual date. Completed needs the Completion actual date (Admins may override with a reason).</li>
          <li>On Hold needs a reason and an agreed restart date. Dropped needs a reason.</li>
          <li>Skipping a stage asks you to confirm. Moving backwards needs a reason. History is never edited; corrections add a new entry.</li>
        </ul>
      </Card>
      <Card title="RAG status (worked out automatically)">
        <ul className="space-y-2 text-sm">
          <li className="flex items-start gap-2"><RagBadge rag="RED" /> The current stage's target date or the next-action due date has passed.</li>
          <li className="flex items-start gap-2"><RagBadge rag="AMBER" /> Either falls within the warning window (default 7 days), or the customer is On Hold.</li>
          <li className="flex items-start gap-2"><RagBadge rag="GREEN" /> Neither is close.</li>
          <li className="flex items-start gap-2"><RagBadge rag="DONE" /> Completed. <RagBadge rag="CLOSED" /> Dropped.</li>
        </ul>
        <p className="mt-2 text-sm text-slate-600">A blank date never turns a customer Amber. Keep planned dates filled in so RAG is meaningful.</p>
      </Card>
      <Card title="Weekly routine">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Open <strong>Customers</strong> and pick “Mine” under Owner.</li>
          <li>For each customer, log a status update on the <em>Updates</em> tab and refresh the next action and its due date.</li>
          <li>Close finished tasks and resolved issues.</li>
          <li>Reports → Weekly status → download PDF for the review meeting.</li>
        </ol>
      </Card>
      {isAdmin && (
        <Card title="Admin notes">
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>New users get a temporary password shown once. They must change it at first sign-in. Use Reset password if someone forgets theirs.</li>
            <li>After 5 wrong passwords an account locks for 15 minutes; Unlock it from Admin → Users.</li>
            <li>Excel import: download the template or upload the existing tracker, check the preview, map people and modules, then Import now.</li>
            <li>Deleted customers and items can be restored from Admin → Deleted records.</li>
            <li>See docs/ADMIN_GUIDE.md for backups and server tasks.</li>
          </ul>
        </Card>
      )}
    </div>
  );
}
