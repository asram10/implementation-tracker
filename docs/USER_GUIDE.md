# Implementation Tracker: user guide

## Signing in
- **Your password:** your Admin gives you a username and a temporary password. When you first sign in you must choose your own password: at least 8 characters, with letters and numbers.
- **Lockouts:** five wrong passwords lock your account for 15 minutes. An Admin can unlock it or reset your password.

## What you can do
| Role | Can |
|---|---|
| Viewer | See every customer, dashboard and report. Download exports. |
| Editor | Everything a Viewer can, plus: add customers, and update customers where you are the implementation manager, sales owner, next-action owner or a team member. Comment on any customer. |
| Admin | Everything, plus users, stages, modules, settings, Excel import, audit log and restoring deleted records. |

## Main screens
- **Dashboard:** totals, the stage funnel, RAG counts and a board of customers by stage. Drag a card to another column to change its stage. The **Needs attention** list shows customers that are Red, overdue or ageing.
- **Customers:** a searchable list.
  - **Filters:** filter by stage, RAG, owner ("Mine"), state, city, module, segment or dates, and save filters you use often.
  - **Columns:** choose which columns to show.
  - **Export:** download the list as Excel or CSV.
  - **Add:** **+ Add customer** adds one. Admins can also click **Import from Excel** to load many at once.
  - **Edit:** click **Edit** on a row to change that customer's details. It only appears on customers you're allowed to change.
- **Customer page:** the header shows the stage, RAG (with the reason), progress and key dates. It has these tabs:
  - *Overview:* next action, latest update, remarks, details, team.
  - *Timeline:* planned vs actual bar chart and the full stage history.
  - *Modules:* which modules are in scope and their status.
  - *Tasks:* tasks and milestones with owner, dates, priority and status.
  - *Issues:* issues, blockers and risks.
  - *Updates:* the weekly status log.
  - *Documents:* uploaded files (PDF, Word, Excel, images) or SharePoint/Drive links.
  - *Contacts:* customer-side people.
  - *Activity:* comments (type `@` to mention a colleague) and the change log.
- **Timeline:** planned vs actual bars for every customer.
- **Reports:**
  - Weekly status, stage ageing, and planned vs actual.
  - The filters above apply to every report.
  - Download each report as PDF or Excel.
- **Bell icon:** your notifications, which cover stage changes on customers you own or follow, @mentions, and next actions overdue or due soon.

## Changing a stage
Click **Change stage** on the customer page, or drag the card on the dashboard. Every change needs a note.

| Moving to | You also need |
|---|---|
| Approval Confirmed | Approval actual date (offered in the dialog) |
| Implementation Started | Approval actual date |
| Completed | Completion actual (sign-off) date |
| On Hold | Reason and agreed restart date |
| Dropped | Reason |
| An earlier stage | Reason |

- **Skipping a stage:** the dialog asks you to confirm.
- **Dates:** a change date cannot be in the future.
- **Corrections:** history is never edited; a correction is a new entry.

## RAG
| | Means |
|---|---|
| Red | The stage's target date, or the next-action due date, has passed |
| Amber | One of them is within 7 days (Admin can change this), or the customer is On Hold |
| Green | Neither is close |
| Done / Closed | Completed / Dropped |

A blank date is treated as "no deadline". Keep planned dates and the next action up to date.

## Weekly routine (about 5 minutes per customer)
1. Customers → Owner: **Mine**.
2. For each customer, log an update on **Updates** with a RAG, what happened and the next steps. Then refresh the **next action** and its due date (Edit).
3. Close finished tasks and resolved issues.
4. Reports → Weekly status → **PDF** for the review meeting.
