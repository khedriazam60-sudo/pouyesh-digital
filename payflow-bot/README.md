# PAYFLOW-BOT

Standalone prototype UI for the PAYFLOW task-based rewards app.

## Current state
- Static responsive interface in `index.html`.
- Project-token style navigation and demo task submission flow.
- Separate principal and task-reward balances shown as illustrative values.
- 1% daily principal-return preview is explanatory only.
- No real deposits, withdrawals, token trading, task reward funding, or payment execution.
- No Supabase credentials or secrets are included.

## Next integration steps
1. Add Supabase Auth and user-scoped reads.
2. Connect project tokens and tasks to the database.
3. Add a server-side task review and reward-credit workflow.
4. Implement a daily principal-return ledger process with idempotency and audit logs.
5. Keep withdrawals disabled until funding, compliance, and admin approval workflows are complete.

All exposed tables must retain RLS. Never place service-role credentials in browser code.
