-- Platform administration and shop subscription metadata.
-- Admin membership is provisioned only by an operator through the signed server admin path.
create table public.platform_admins (
  user_id text primary key references auth."user"(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
create policy "platform_admin_read_self" on public.platform_admins
  for select to authenticated using (user_id = (select auth.uid()));
grant select on public.platform_admins to authenticated;

create table public.subscriptions (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  plan text not null default 'Basic' check (length(trim(plan)) between 1 and 80),
  status text not null default 'active' check (status in ('active', 'suspended', 'expired')),
  starts_at date not null default current_date,
  ends_at date not null,
  upgrade_url text,
  updated_at timestamptz not null default now(),
  check (ends_at >= starts_at)
);
alter table public.subscriptions enable row level security;
create policy "subscription_members_read" on public.subscriptions
  for select to authenticated using (
    exists (
      select 1 from public.shop_memberships m
      where m.shop_id = subscriptions.shop_id and m.user_id = (select auth.uid())
    )
  );
grant select on public.subscriptions to authenticated;

create table public.subscription_notifications (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  reminder_key text not null,
  title text not null,
  message text not null,
  due_at timestamptz not null default now(),
  read_at timestamptz,
  email_sent_at timestamptz,
  email_claimed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (shop_id, reminder_key)
);
create index subscription_notifications_shop_due_idx
  on public.subscription_notifications(shop_id, due_at desc);
alter table public.subscription_notifications enable row level security;
create policy "subscription_notifications_members_read" on public.subscription_notifications
  for select to authenticated using (
    exists (
      select 1 from public.shop_memberships m
      where m.shop_id = subscription_notifications.shop_id and m.user_id = (select auth.uid())
    )
  );
create policy "subscription_notifications_members_mark_read" on public.subscription_notifications
  for update to authenticated
  using (
    exists (
      select 1 from public.shop_memberships m
      where m.shop_id = subscription_notifications.shop_id and m.user_id = (select auth.uid())
    )
  )
  with check (
    read_at is not null and exists (
      select 1 from public.shop_memberships m
      where m.shop_id = subscription_notifications.shop_id and m.user_id = (select auth.uid())
    )
  );
grant select, update (read_at) on public.subscription_notifications to authenticated;

-- Customer shops and memberships are provisioned through the platform admin API.
drop policy if exists "shop_owner_create" on public.shops;
revoke insert on public.shops from authenticated;
drop policy if exists "owner_add_self" on public.shop_memberships;
revoke insert on public.shop_memberships from authenticated;
