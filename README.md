# APPARELTECH CRM — Next.js + PostgreSQL

A Next.js App Router rebuild of the existing Wholesale Printing & Machinery CRM. The source Apps Script backend and HTML frontend are retained in `legacy/` as the migration reference.

## Stack

- Next.js 15 / React 19 / TypeScript
- PostgreSQL + Prisma
- bcrypt password hashes, HttpOnly session cookie, 12-hour session expiry
- Tailwind CSS, Lucide icons, Recharts
- Vercel deployment

## Quick start

```bash
cp .env.example .env
# Set DATABASE_URL and AUTH_SECRET in .env
npm install
npx prisma db push
npm run dev
```

Open http://localhost:3000.

Each CRM section is also available at its own URL: `/dashboard`, `/pipeline`,
`/followups`, `/wholesalers`, `/team`, `/vip`, `/customers` and `/admin`.

Import existing accounts and CRM records using `MIGRATION.md` before enabling team access.

## Roles

- **Super Admin:** Full workspace, employee management, password administration and device approvals.
- **Manager:** Team-wide CRM visibility and permission to create Salesperson accounts only.
- **Salesperson:** Own leads, follow-ups, customers and transactions only; team and security areas are hidden.

Server routes enforce salesperson record ownership; hiding a navigation item is not the security boundary.

## Preserved workflow foundations

- Ten original lead stages and drag-and-drop stage changes.
- Leads, customer records, follow-ups and sales transactions.
- 12-hour sessions, one-time device approval per employee (covering pending and future devices), disabled-account checks, forced first-login password change and activity logging.
- Salesperson-specific data filtering and role-specific navigation.
- All 15 original worksheet tabs retained as importable snapshots for formula-driven dashboard, team performance, category sales, repeat/VIP customer and admin reconciliation.

## Important parity notes

The uploaded Apps Script uses Google Sheets formulas/ranges for several dashboard and classification calculations. The migration preserves their original tab values as snapshots, but formula logic must be validated against live workbook data before cutover.

This first project version provides the operational Next.js shell and normalized CRUD for core entities. Some original sheet-specific admin workflows (full employee edit/delete, salesperson settings edit/delete, date-filter presets, customer 360 transaction drilldown, VIP inactive workflow and detailed dashboard formulas) require parity QA before production sign-off.

Do not retire the original spreadsheet until those tests pass.

## Vercel

1. Push this folder to a private Git repository.
2. Import the repository in Vercel.
3. Add `DATABASE_URL`, `AUTH_SECRET` and `APP_TIMEZONE=Asia/Kolkata` to Production/Preview environments.
4. Use your existing managed PostgreSQL database (Neon).
5. Set the Vercel build command to `npm run build`. Apply production schema changes using Prisma migrations.
6. Deploy, import CSV data using a secure connection to the production database, verify and then invite users.

Never place Google service account credentials or customer CSV exports in client-side code or a public repository.