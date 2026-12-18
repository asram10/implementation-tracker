# Customer Implementation Tracker

Internal web app for tracking PapyrusBP / Papyrus360 customer implementations: stage pipeline, calculated RAG, tasks, issues, weekly updates, documents, reports and Excel import. It replaces `PapyrusBP Customer Implementation Tracker.xlsx`.

- **Front end:** React, TypeScript, Vite, Tailwind, Radix UI, dnd-kit, Recharts
- **Back end:** Node.js, Express 5, TypeScript, REST with OpenAPI docs at `/api/docs`
- **Database:** PostgreSQL 16 through Prisma
- **Sign-in:** local accounts (bcrypt), httpOnly session cookie, forced password change, lockout. No SSO, no email, no cloud services.

Guides: [docs/USER_GUIDE.md](docs/USER_GUIDE.md) · [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md)

## Folder layout

```
server/   API, Prisma schema + migrations, seed, tests
client/   React app (built into client/dist and served by the API in production)
deploy/   nginx.conf, make-cert.sh, backup.sh, backup.ps1
docs/     user and admin guides
```

## Run it for development (Windows or Linux)

Needs Node.js 22 or later and PostgreSQL 16.

1. Create a database role and two databases (one for the app, one for tests):
   ```sql
   CREATE ROLE tracker_app LOGIN PASSWORD 'choose-a-password';
   CREATE DATABASE implementation_tracker OWNER tracker_app;
   CREATE DATABASE implementation_tracker_test OWNER tracker_app;
   ```
2. Copy the manual-install section of `.env.example` into `server/.env` and fill it in.
3. Install, migrate and seed:
   ```
   npm install
   npm run db:deploy
   npm run db:seed        # stages, modules, admin user, and 10 demo customers
   ```
4. Start the API and the front end in two terminals:
   ```
   npm run dev:server     # http://localhost:4000
   npm run dev:client     # http://localhost:5173  (open this one)
   ```
5. Sign in as `admin` / `Admin@12345` (or your `SEED_ADMIN_PASSWORD`). You will be asked to set a new password.

Demo users (only if sample data was seeded): `priya.raman`, `arjun.mehta`, `kavya.nair` (Editors), `rahul.verma`, `sneha.iyer` (Viewers). Their password is `Welcome@123`, and each must change it at first sign-in. Set `SEED_SAMPLE_DATA=false` to skip the demo data.

### Tests

```
npm test
```

- **Unit tests:** the RAG rules, stage-change rules, permissions and password policy.
- **API tests:** run against `TEST_DATABASE_URL`. Setup applies the migrations, **empties every table** and reseeds the database.
- **Safety check:** setup refuses to run unless the database name ends in `_test`.

## Deploy on the company server with Docker (recommended)

Needs Docker with Compose on a Linux server inside the company network.

```
cp .env.example .env                       # set DB_PASSWORD, JWT_SECRET (openssl rand -hex 32)
./deploy/make-cert.sh tracker.company.local 10.0.0.25
docker compose up -d --build
```

- **Containers:** PostgreSQL, the app (it applies database migrations at start-up) and Nginx with HTTPS on ports 80 and 443.
- **Certificates:** you can replace the self-signed certificate with one from the internal CA. Save it as `deploy/certs/tracker.crt` and `tracker.key`, then run `docker compose restart nginx`.
- **Upgrades:** `git pull && docker compose up -d --build`. Migrations run automatically.
- **Backups:** add `deploy/backup.sh` to cron (see [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md)).

## Manual install (without Docker)

1. Install Node.js 22 LTS and PostgreSQL 16. Create the role and database as in the development steps.
2. Put the production settings in `server/.env`:
   - `NODE_ENV=production`
   - `DATABASE_URL`
   - `JWT_SECRET`
   - `UPLOAD_DIR`: an absolute path that is backed up
   - `COOKIE_SECURE=true`
   - `SEED_SAMPLE_DATA=false`
3. Build and prepare the database:
   ```
   npm ci
   npm run build
   npm run db:deploy
   node server/dist/prisma/seed.js
   ```
   Run the seed from inside `server/` so `.env` is found.
4. Start the app from `server/`: `node dist/src/index.js`. Keep it running as a service, for example with NSSM on Windows, systemd on Linux, or pm2.
5. Put a reverse proxy in front for HTTPS. `deploy/nginx.conf` works if you change `proxy_pass` to `http://127.0.0.1:4000`. IIS with URL Rewrite + ARR also works.
6. Schedule `deploy/backup.ps1` on Windows, or an equivalent `pg_dump` job on Linux.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | none (required) | PostgreSQL connection string |
| `JWT_SECRET` | none (required) | Secret that signs session cookies. Use a long random value. |
| `PORT` | 4000 | API port |
| `UPLOAD_DIR` | `../uploads` | Where uploaded documents and logos are stored |
| `CLIENT_DIST` | `../client/dist` | Built front end, served if present |
| `COOKIE_SECURE` | `true` in production | Send the cookie over HTTPS only |
| `SESSION_HOURS` | 12 | Session length |
| `MAX_UPLOAD_MB` | 25 | Maximum document size |
| `SEED_ADMIN_PASSWORD` | `Admin@12345` | Password for the first `admin` user, used only when no `admin` user exists |
| `SEED_SAMPLE_DATA` | true | Add demo users and customers when the database has no customers |
| `TEST_DATABASE_URL` | none | Database for `npm test`. Its name must end in `_test`. |

## Decisions worth knowing

- **RAG is calculated, never typed.** It follows the Excel rules with one fix: a blank date means "no deadline", whereas the Excel formula showed Amber.
- **Stage rules are configurable.** Stages, their progress %, entry/exit criteria, the RAG target date and the date gates are all set in Admin → Stages.
- **Stage history is append-only.** Customers and items are soft-deleted only, and Admins can restore them.
- **Changing stage resets the progress override.** Any manual "% complete" override is cleared when the stage changes.
- **Only Editors and Admins comment.** Viewers are strictly read-only.
- **New customers get a team member.** An Editor who creates a customer becomes its team member, so they can keep editing it.
- **Notifications are in-app only:** stage changes, @mentions, and overdue or due-soon next actions. They are checked hourly.
