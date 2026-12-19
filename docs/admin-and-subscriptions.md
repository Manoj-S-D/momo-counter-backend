# POS owner accounts and subscription reminders

## Owner controls

- Email/password self-sign-up is disabled in the Amplify backend. Customers cannot create their own accounts or shops.
- `platform_admins` stores the platform owner list. It is read-only to signed-in users and never permits users to grant themselves admin access.
- The owner panel creates customer sign-ins, shops, memberships, and subscriptions; edits plans and renewal dates; and activates or suspends logins.
- Customer accounts see the plan, renewal date, days remaining, unread reminders, and an admin-provided upgrade link. Bill creation stops after expiry.
- The owner API validates the signed-in JWT against `platform_admins` before elevated actions. Its AWS role is limited to the production Amplify branch and its database token permission.

## Email reminders

A daily EventBridge rule can generate in-app notifications and SES emails 7 days and 1 day before expiry, on expiry, and one day after expiry. Reminder records are unique per shop and subscription end date, and email sending uses a short claim to reduce duplicate sends.

The API stack is live with reminder email scheduling disabled. AWS shows the SES production access request as pending review in `ap-south-1`; `SendingEnabled` is true but `ProductionAccessEnabled` remains false. The verified sender identity lookup returned no identities in that region. The SES sender address and identity ARN must be confirmed before email reminders can be enabled. Production access is region-specific, and SES still requires a verified sender identity even after approval.

To enable reminders after the sender is confirmed, update the stack parameters `EnableReminders=true`, `SesSenderEmail`, `SesIdentityArn`, and `SesRegion` using `services/admin-api/sam-template.yaml`. Only the exact identity ARN receives `ses:SendEmail` permission; the daily schedule is otherwise absent.

## Deployment

- `services/admin-api/artifacts-bucket.yaml` defines the encrypted, private S3 bucket used to package the Lambda.
- `services/admin-api/sam-template.yaml` defines the HTTP API, Lambda, restricted IAM role, and optional reminder schedule.
- `scripts/bootstrap-platform-admin.mjs` adds the selected existing POS sign-in account to `platform_admins` after the migration is deployed. The email is supplied at runtime and is not committed.
- `VITE_POS_ADMIN_API_URL` is the public API endpoint used by the frontend build. It contains no credentials.
