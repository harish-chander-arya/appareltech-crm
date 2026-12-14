# Production cutover checklist

- [ ] Provision PostgreSQL and configure Vercel environment variables.
- [ ] Apply the Prisma schema to the target database.
- [ ] Export and import all 15 source worksheet tabs using `MIGRATION.md`.
- [ ] Reconcile source and destination row counts and financial totals.
- [ ] Compare dashboard date presets, custom date range, revenue KPIs, order counts, customer counts, funnel, category sales and salesperson performance against the source workbook.
- [ ] Compare Repeat, VIP and VIP Inactive classifications against the source formulas.
- [ ] Test every role: Super Admin, Manager and Salesperson. Confirm a salesperson cannot read another salesperson's records via direct API requests.
- [ ] Test initial device approval, rejected/revoked devices, disabled users, forced password change and 12-hour expiry.
- [ ] Test lead create/edit/delete and every stage transition; follow-up create/edit/delete/outcome; transaction entry and pending amount; salesperson target edits; employee create/edit/status/delete; activity logs.
- [ ] Confirm customer 360° drilldown and WhatsApp/contact actions as used in the existing frontend.
- [ ] Train the team and announce the new URL only after acceptance testing.
- [ ] Keep the Google Sheet read-only and backed up until sign-off.
