# POS owner accounts and subscription reminders

## Owner controls

- Email/password self-sign-up is disabled in the Amplify backend. Customers cannot create their own accounts or shops.
- `platform_admins` stores the platform owner list. It is read-only to signed-in users and never permits users to grant themselves admin access.
- The owner panel creates customer sign-ins, shops, memberships, and subscriptions; edits plans and renewal dates; records permission for subscription service emails; and activates or suspends logins.
- Customer accounts see the plan, renewal date, days remaining, unread reminders, and an admin-provided upgrade link. Bill creation stops after expiry.
- The owner API validates the signed-in JWT against `platform_admins` before elevated actions. Its AWS role is limited to the production Amplify branch and its database token permission.

## Email reminders

A daily EventBridge rule can generate in-app notifications and SES emails 7 days and 1 day before expiry, on expiry, and one day after expiry. Reminder records are unique per shop and subscription end date, and email sending uses a short claim to reduce duplicate sends. Email is sent only when the owner panel has recorded the shop owner's agreement to receive subscription service messages; unchecking the consent control stops future emails while preserving in-app reminders.

The owner API stack is not deployed yet; the live owner panel reports that its secure service is not connected. `sdmanoj365@gmail.com` is verified in `ap-south-1` (identity ARN `arn:aws:ses:ap-south-1:707685523615:identity/sdmanoj365@gmail.com`). SES remains sandboxed. The previous production-access case (179768276500838) is resolved. A Service Quotas request for a 250-email daily sending quota was submitted on 19 December 2026 and is awaiting review. The planned volume is up to 25 shops and about 100 reminders/month. Each shop owner's express agreement will be obtained before enabling subscription emails; the owner panel records consent and suppresses future email when consent is withdrawn. Account-level suppression is enabled for both bounces and complaints. Keep the reminder schedule disabled until the owner API is deployed, required database migrations and admin bootstrap are complete, and SES production sending is approved. AWS currently reports account verification in progress and will not start CloudShell until verification finishes.

To enable the daily in-app reminder schedule after launch approval, update `EnableReminders=true`. SES email permission is separately added only when sender email and exact identity ARN are supplied; only that SES identity receives `ses:SendEmail` permission. Keep the schedule disabled while the account is sandboxed.

## Deployment

- `services/admin-api/artifacts-bucket.yaml` defines the encrypted, private S3 bucket used to package the Lambda.
- `services/admin-api/sam-template.yaml` defines the HTTP API, Lambda, restricted IAM role, and optional reminder schedule.
- `scripts/bootstrap-platform-admin.mjs` adds the selected existing POS sign-in account to `platform_admins` after the migration is deployed. The email is supplied at runtime and is not committed.
- `VITE_POS_ADMIN_API_URL` is the public API endpoint used by the frontend build. It contains no credentials.
