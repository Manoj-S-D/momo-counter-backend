# Shared shop data

This repository is being prepared for AWS Amplify Gen 3 managed PostgreSQL.

## Data isolation

Each shop has a row in `shops`. A signed-in shop owner has a `shop_memberships` row. Every menu and ticket record carries that shop's ID. PostgreSQL row-level security checks membership on every read or write, so the browser cannot choose another shop's data. The browser uses only Amplify's publishable key; it never receives a database password or an unrestricted server key.

A ticket stores its line items as a JSON snapshot in one sale row. Saving a ticket is one Data API write. No payment processor or external integration is called. Reports read the ticket rows and group them by payment mode.

## Current state

The POS uses shared storage only when the deployed app has Amplify backend settings. Otherwise it keeps the existing browser-only mode. The migration and client code in this branch describe the backend but do not create AWS resources. Existing browser-only tickets stay in that browser's local storage; they are not automatically imported into the shared database.

The Basic plan currently has a 1 BCU maximum backend capacity, 100 BCU-hours per backend per month and 1 GB database storage per backend. Reaching an allowance can pause backend service. Review current limits on the [AWS Amplify pricing page](https://aws.amazon.com/amplify/pricing/) before enabling the backend.

## Provisioning

After reviewing this branch, the existing Amplify app still needs its backend added and the migration deployed to its preview environment before this POS can use shared sign-in/data. That step creates an actual database and authentication service in AWS. For GitHub Pages, the repository also needs Actions variables named `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` (both are public values; the key is intended for browser use). Production should wait until access rules have been reviewed in preview.

## Shop owner onboarding

The first account signs up, creates a shop and receives the owner membership. Menu edits are restricted to shop owners/admins. Ticket rows can be created and read by a shop member and are immutable through the client API. Staff invitations are not included yet.
