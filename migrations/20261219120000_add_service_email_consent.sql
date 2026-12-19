-- Subscription lifecycle emails are sent only for shop owners who agreed to receive them.
alter table public.subscriptions
  add column if not exists service_email_consent_at timestamptz;
