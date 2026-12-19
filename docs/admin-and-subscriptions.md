# POS owner accounts and subscription reminders

## Owner controls

- Email/password self-sign-up is disabled in the Amplify backend. Customers cannot create their own accounts or shops.
- `platform_admins` stores the platform owner list. It is read-only to signed-in users and never permits users to grant themselves admin access.
- The owner panel creates customer sign-ins, shops, memberships, and subscriptions; edits plans and renewal dates; records permission for subscription service emails; and activates or suspends logins.
- Customer accounts see the plan, renewal date, days remaining, unread reminders, and an admin-provided upgrade link. Bill creation stops after expiry.
- The owner API validates the signed-in JWT against `platform_admins` before elevated actions. Its AWS role is limited to the production Amplify branch and its database token permission.

## Email reminders

A daily EventBridge rule can generate in-app notifications and SES emails 7 days and 1 day before expiry, on expiry, and one day after expiry. Reminder records are unique per shop and subscription end date, and email sending uses a short claim to reduce duplicate sends. Email is sent only when the owner panel has recorded the shop owner's agreement to receive subscription service messages; unchecking the consent control stops future emails while preserving in-app reminders.

The API stack is live with its reminder schedule disabled. `sdmanoj365@gmail.com` is verified in `ap-south-1` (identity ARN `arn:aws:ses:ap-south-1:707685523615:identity/sdmanoj365@gmail.com`). The SES account remains in the sandbox and the production access case is pending customer action. AWS requests expected volume, the source of recipient permission, bounce/complaint handling, and a sample email. Account-level suppression is enabled for both bounces and complaints; SES suppresses affected addresses and the SES dashboard provides send/bounce/complaint metrics. The user must provide an honest volume estimate and confirm the opt-in process before replying to AWS. The schedule should remain disabled until SES approves production access.

To enable the daily in-app reminder schedule after launch approval, update `EnableReminders=true`. SES email permission is separately added only when sender email and exact identity ARN are supplied; only that SES identity receives `ses:SendEmail` permission. Keep the schedule disabled while the account is sandboxed.

## Deployment

- `services/admin-api/artifacts-bucket.yaml` defines the encrypted, private S3 bucket used to package the Lambda.
- `services/admin-api/sam-template.yaml` defines the HTTP API, Lambda, restricted IAM role, and optional reminder schedule.
- `scripts/bootstrap-platform-admin.mjs` adds the selected existing POS sign-in account to `platform_admins` after the migration is deployed. The email is supplied at runtime and is not committed.
- `VITE_POS_ADMIN_API_URL` is the public API endpoint used by the frontend build. It contains no credentials.
