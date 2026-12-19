# Shared shop data

Momo Counter uses AWS Amplify Gen 3 managed PostgreSQL, email/password sign-in, and a publishable-key client. The app never sends a database password or unrestricted server key to the browser.

## Tenant isolation

Each shop has one owner account and a `shop_memberships` row. Menu items and sales carry a `shop_id`; PostgreSQL row-level security checks membership for each read and write. Owners/admins can manage menu items. Shop members can read sales and create tickets attributed to their own signed-in user. The client cannot update or delete saved tickets.

The schema is in `migrations/`. `sales_daily_summary` aggregates each shop's ticket count and total by payment mode and India business date, so the dashboard does not download every ticket to calculate daily totals. The dashboard shows the eight latest tickets and the complete daily totals.

## Ticket behavior

Cash, UPI, and Swiggy are labels only; no payment integration is called. A ticket is one database write with a JSON snapshot of its line items. Offline tickets are queued in that browser and retried when the connection returns. The app caches the current shop menu and dashboard locally so it can reopen in offline mode after a successful sign-in on that device. Device-only tickets from before cloud setup remain in that browser and are not imported automatically.

## Environments

Preview and production each have their own database and sign-in users. Preview has the deployed schema and has been checked with two isolated QA shops. The production environment must be deployed separately; preview users and records do not copy into production.

The GitHub Pages workflow reads the production backend's public URL and publishable key from repository Actions variables named `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY`. The GitHub Pages origin `https://manoj-s-d.github.io` is included in the backend sign-in trusted origins.

## Operations and limits

The configured database starts at one backend capacity unit. Check current Amplify plan limits and usage in AWS before marketing a ticket-per-hour guarantee. The POS keeps ticket writes small and reads a daily summary plus the latest tickets, but real capacity depends on the backend plan and actual usage.

Each shop can create its own account and shop. Staff invitation and cross-account shop membership management are not included yet.
