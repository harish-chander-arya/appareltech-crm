# Existing Google Sheets migration

The original Apps Script references these worksheet tabs (exact names):

1. OWNER DASHBOARD
2. SALESPERSON PERFORMANCE
3. MASTER CUSTOMER DATABASE
4. LEAD MANAGEMENT
5. SALES TRANSACTIONS
6. FOLLOW-UP TRACKER
7. REPEAT CUSTOMERS
8. VIP CUSTOMERS
9. VIP INACTIVE CUSTOMERS
10. CATEGORY-WISE SALES
11. SETTINGS & CONFIGURATION
12. USER ACCOUNTS
13. DEVICE APPROVALS
14. ACTIVITY LOGS
15. ACTIVE SESSIONS

## Export

In the source Google Spreadsheet, export each tab individually as CSV. Put the files in a folder named `migration-data/` at the project root, preserving the exact tab names as filenames, e.g. `LEAD MANAGEMENT.csv`. Do not share a public spreadsheet link or commit exports containing customer or employee information to Git.

## Import

1. Create a PostgreSQL database and set `DATABASE_URL`.
2. Run `npm install`.
3. Run `npx prisma db push`.
4. Put the CSV exports in `migration-data/`.
5. Run `npm run import:sheets`.
6. Verify row counts, totals, permissions, date filters, and the VIP/repeat classifications against the source workbook before switching users over.

The importer upserts Users, Leads, Customers, Transactions, Follow-ups and salesperson targets, and stores a raw JSON snapshot for each imported worksheet. The snapshots retain the original dashboard formula outputs, sales performance, repeat/VIP/inactive customer tables, category sales, devices, logs and sessions for reconciliation. Formula-driven tabs are not recalculated by PostgreSQL: their imported values are retained as source snapshots. Rebuild and verify each formula/calculation against the original spreadsheet before retiring it.

### Credential migration

The legacy backend stores SHA-256(salt + password). The importer retains the salt/hash only to support a controlled first login. On a successful sign-in the hash is upgraded to bcrypt. Never copy the old plaintext setup passwords into this project, Git, Vercel environment variables, or seed data. If a user row lacks a usable hash, issue a reset rather than inventing a password.

### Cutover

Freeze edits in the old spreadsheet during the final export/import, or schedule a final delta export. Reconcile all 15 tabs, verify a Super Admin, Manager and Salesperson account separately, test device approval/revocation, and only then update the team to the Vercel URL. Keep a read-only backup of the original workbook.
