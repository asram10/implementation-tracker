# Implementation Tracker: admin guide

## First steps after installing
1. Sign in as `admin` with the seed password and set a new password.
2. **Admin → Modules:** check the module master, and add aliases for any names used in the old Excel tracker.
3. **Admin → Stages:** check progress %, entry/exit criteria and date rules (defaults match the Excel Rules sheet).
4. **Admin → Users:** add people one at a time, or download the **bulk template** and upload it. The template has columns name, username, email, role (Viewer/Editor/Admin).
   - **Temporary passwords:** they appear once. Copy them and hand them over in person or by chat; the app sends no email.
5. **Admin → Excel import:** load the existing tracker (below).

## Users
- **Reset password:** gives a new temporary password and signs the person out everywhere.
- **Unlock:** clears a lockout. A lockout happens after 5 wrong passwords and lasts 15 minutes.
- **Inactive:** blocks sign-in but keeps the person's history. Users are never deleted.
- **Roles:** changing someone's role, or making them inactive, signs them out at once. They sign in again with the new role.

## Excel import
1. Upload `PapyrusBP Customer Implementation Tracker.xlsx`, or the blank template from **Download blank template**.
2. **Check the preview:**
   - Rows with errors (missing name, unknown status, bad date, duplicate ID) are skipped.
   - Warnings are listed and do not block the import.
3. **Map people:**
   - Pick an existing user for each name in Action Owner / Account Owner, or choose **Create new Editor account**.
   - If you leave a name blank, the action owner is kept as text.
4. **Map modules:** each free-text module goes to a master module. Choose "Add to module master" or Ignore for any that don't match.
5. **Choose the options:**
   - *update existing customers* (matched by ID such as C001)
   - *import History_* (stage history, without duplicates)
   - *apply the Rules sheet* (stage % and criteria, and the amber days)
6. **Import now.** The result and the import log show created, updated, skipped and error rows. Temporary passwords for new accounts appear once.

Progress, RAG and Days in stage columns are ignored because the app calculates them.

## Settings
- **Amber window:** 7 days by default.
- **Stage ageing threshold:** 30 days by default.
- **Due-soon window:** 7 days by default.
- **Notification switches:** stage change, overdue, due soon and @mention. Reminders are checked hourly and each one is sent only once.

## Audit and recovery
- **Audit log:** records every create, change, stage move, delete, restore, sign-in-related admin action and import, with old and new values. Filter by record type or user.
- **Deleted records:** customers, tasks, issues, updates and documents are only soft-deleted. Restore them here. Uploaded files stay on disk.

## Backups (do this before go-live)
- **Docker:**
  - Schedule `deploy/backup.sh` nightly with cron. It writes `backups/db-*.dump` and `backups/uploads-*.tar.gz` and keeps 30 days.
  - Copy `backups/` to another machine or a network share.
- **Windows manual install:**
  - Schedule `deploy/backup.ps1` in Task Scheduler.
  - Store the DB password in `%APPDATA%\postgresql\pgpass.conf` for the account that runs the task.
- **Restore:** the commands are at the bottom of each backup script. Test a restore once on a spare machine.

## Server tasks
| Task | Docker | Manual |
|---|---|---|
| Start / stop | `docker compose up -d` / `down` | start/stop the service |
| Logs | `docker compose logs -f app` | service log / console |
| Upgrade | `git pull && docker compose up -d --build` | `npm ci && npm run build && npm run db:deploy`, restart |
| Certificate | replace `deploy/certs/tracker.crt` + `.key`, `docker compose restart nginx` | update the reverse proxy |
| API reference | `https://<server>/api/docs` (signed in) | same |

## Security notes
- Keep `.env` private. Do not change `JWT_SECRET` casually: changing it signs everyone out.
- Serve the app over HTTPS only (`COOKIE_SECURE=true`), and only inside the company network or VPN.
- Uploads are limited to PDF, Word, Excel and common image types, up to 25 MB.
