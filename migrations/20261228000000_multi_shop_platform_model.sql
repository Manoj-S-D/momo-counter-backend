-- Multi-shop access, subscriptions, notifications, payment history, and audit support.
-- Existing shop data is preserved. Legacy subscriptions stay accessible until an owner sets a
-- payment state or the existing end date passes; access checks use the configured grace period.

alter table public.shops
  add column if not exists account_status text not null default 'active'
    check (account_status in ('pending_approval', 'active', 'suspended', 'closed')),
  add column if not exists closed_at timestamptz;

alter table public.shop_memberships
  add column if not exists permissions jsonb not null default '{}'::jsonb
    check (jsonb_typeof(permissions) = 'object');

alter table public.menu_items
  add column if not exists is_active boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

alter table public.sales
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists order_status text not null default 'confirmed'
    check (order_status in ('draft', 'confirmed', 'cancelled'));

alter table public.subscriptions
  add column if not exists fee_amount numeric(12,2) not null default 499 check (fee_amount >= 0),
  add column if not exists currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  add column if not exists billing_interval text not null default 'monthly'
    check (billing_interval in ('monthly', 'annual', 'custom')),
  add column if not exists payment_status text not null default 'untracked'
    check (payment_status in ('paid', 'due', 'overdue', 'trial', 'cancelled', 'untracked')),
  add column if not exists grace_days integer not null default 0 check (grace_days between 0 and 90),
  add column if not exists trial_ends_at date,
  add column if not exists service_email_consent_at timestamptz;

create or replace function public.has_shop_permission(target_shop_id uuid, required_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1
    from public.shop_memberships m
    join public.shops s on s.id = m.shop_id
    join public.subscriptions sub on sub.shop_id = s.id
    where m.shop_id = target_shop_id
      and m.user_id = (select auth.uid())
      and s.account_status = 'active'
      and sub.status = 'active'
      and sub.payment_status <> 'cancelled'
      and ((now() at time zone 'Asia/Kolkata')::date) >= sub.starts_at
      and (
        (sub.payment_status = 'trial' and ((now() at time zone 'Asia/Kolkata')::date) <= coalesce(sub.trial_ends_at, sub.ends_at))
        or (sub.payment_status <> 'trial' and ((now() at time zone 'Asia/Kolkata')::date) <= sub.ends_at + sub.grace_days)
      )
      and (m.role = 'owner' or coalesce((m.permissions ->> required_permission)::boolean, false))
  );
$$;
revoke all on function public.has_shop_permission(uuid, text) from public;
grant execute on function public.has_shop_permission(uuid, text) to authenticated;

create or replace function public.can_use_shop_pos(target_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1
    from public.shop_memberships m
    join public.shops s on s.id = m.shop_id
    join public.subscriptions sub on sub.shop_id = s.id
    where m.shop_id = target_shop_id
      and m.user_id = (select auth.uid())
      and s.account_status = 'active'
      and sub.status = 'active'
      and sub.payment_status <> 'cancelled'
      and ((now() at time zone 'Asia/Kolkata')::date) >= sub.starts_at
      and (
        (sub.payment_status = 'trial' and ((now() at time zone 'Asia/Kolkata')::date) <= coalesce(sub.trial_ends_at, sub.ends_at))
        or (sub.payment_status <> 'trial' and ((now() at time zone 'Asia/Kolkata')::date) <= sub.ends_at + sub.grace_days)
      )
  );
$$;
revoke all on function public.can_use_shop_pos(uuid) from public;
grant execute on function public.can_use_shop_pos(uuid) to authenticated;

create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 80),
  fee_amount numeric(12,2) not null check (fee_amount >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  billing_interval text not null default 'monthly' check (billing_interval in ('monthly', 'annual', 'custom')),
  trial_days integer not null default 0 check (trial_days between 0 and 365),
  grace_days integer not null default 0 check (grace_days between 0 and 90),
  active boolean not null default true,
  terms text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.subscription_plans enable row level security;
drop policy if exists "platform_admin_manage_plans" on public.subscription_plans;
create policy "platform_admin_manage_plans" on public.subscription_plans
  for all to authenticated
  using (exists (select 1 from public.platform_admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.platform_admins a where a.user_id = (select auth.uid())));
grant select, insert, update, delete on public.subscription_plans to authenticated;
insert into public.subscription_plans (name, fee_amount, currency, billing_interval, trial_days, grace_days, terms)
values ('Basic', 499, 'INR', 'monthly', 0, 3, 'Monthly POS subscription. Renewal is managed by the platform owner.')
on conflict (name) do nothing;

create table if not exists public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  paid_at timestamptz not null default now(),
  period_start date,
  period_end date,
  payment_method text not null default 'manual',
  reference text,
  notes text not null default '',
  recorded_by_user_id text references auth."user"(id),
  created_at timestamptz not null default now()
);
create index if not exists subscription_payments_shop_paid_idx
  on public.subscription_payments(shop_id, paid_at desc);
alter table public.subscription_payments enable row level security;
drop policy if exists "subscription_payments_read_own_shop_or_platform_admin" on public.subscription_payments;
create policy "subscription_payments_read_own_shop_or_platform_admin" on public.subscription_payments
  for select to authenticated using (
    exists (select 1 from public.shop_memberships m where m.shop_id = subscription_payments.shop_id and m.user_id = (select auth.uid()))
    or exists (select 1 from public.platform_admins a where a.user_id = (select auth.uid()))
  );
grant select on public.subscription_payments to authenticated;

alter table public.sales drop constraint if exists sales_payment_mode_check;

create table if not exists public.shop_payment_modes (
  shop_id uuid not null references public.shops(id) on delete cascade,
  mode text not null check (length(trim(mode)) between 1 and 40),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (shop_id, mode)
);
alter table public.shop_payment_modes enable row level security;
drop policy if exists "shop_payment_modes_members_read" on public.shop_payment_modes;
create policy "shop_payment_modes_members_read" on public.shop_payment_modes
  for select to authenticated using (
    exists (select 1 from public.shop_memberships m where m.shop_id = shop_payment_modes.shop_id and m.user_id = (select auth.uid()))
  );
drop policy if exists "shop_payment_modes_manage" on public.shop_payment_modes;
create policy "shop_payment_modes_manage" on public.shop_payment_modes
  for all to authenticated
  using (public.has_shop_permission(shop_id, 'manage_payment_modes'))
  with check (public.has_shop_permission(shop_id, 'manage_payment_modes'));
grant select, insert, update, delete on public.shop_payment_modes to authenticated;
insert into public.shop_payment_modes (shop_id, mode)
select s.id, modes.mode
from public.shops s
cross join (values ('Cash'), ('UPI'), ('Card'), ('Swiggy')) as modes(mode)
on conflict (shop_id, mode) do nothing;

create table if not exists public.platform_notifications (
  id uuid primary key default gen_random_uuid(),
  broadcast_id uuid not null default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  kind text not null default 'service' check (kind in ('service', 'offer', 'subscription')),
  title text not null check (length(trim(title)) between 1 and 160),
  message text not null check (length(trim(message)) between 1 and 4000),
  created_by_user_id text references auth."user"(id),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists platform_notifications_shop_created_idx
  on public.platform_notifications(shop_id, created_at desc);
alter table public.platform_notifications enable row level security;
drop policy if exists "platform_notifications_shop_read" on public.platform_notifications;
create policy "platform_notifications_shop_read" on public.platform_notifications
  for select to authenticated using (
    exists (select 1 from public.shop_memberships m where m.shop_id = platform_notifications.shop_id and m.user_id = (select auth.uid()))
  );
drop policy if exists "platform_notifications_shop_mark_read" on public.platform_notifications;
create policy "platform_notifications_shop_mark_read" on public.platform_notifications
  for update to authenticated
  using (exists (select 1 from public.shop_memberships m where m.shop_id = platform_notifications.shop_id and m.user_id = (select auth.uid())))
  with check (read_at is not null and exists (select 1 from public.shop_memberships m where m.shop_id = platform_notifications.shop_id and m.user_id = (select auth.uid())));
grant select, update (read_at) on public.platform_notifications to authenticated;

create table if not exists public.platform_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id text references auth."user"(id),
  shop_id uuid references public.shops(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists platform_audit_log_shop_created_idx on public.platform_audit_log(shop_id, created_at desc);
alter table public.platform_audit_log enable row level security;
drop policy if exists "platform_admin_read_audit" on public.platform_audit_log;
create policy "platform_admin_read_audit" on public.platform_audit_log
  for select to authenticated using (exists (select 1 from public.platform_admins a where a.user_id = (select auth.uid())));
grant select on public.platform_audit_log to authenticated;

-- Shop details are visible to members of that tenant, but never to other shops.
drop policy if exists "shop_member_read" on public.shops;
drop policy if exists "shop_owner_read" on public.shops;
drop policy if exists "shop_owner_update" on public.shops;
create policy "shop_member_read" on public.shops for select to authenticated
  using (
    public.has_shop_permission(id, 'create_orders')
    or public.has_shop_permission(id, 'manage_menu')
    or public.has_shop_permission(id, 'view_reports')
    or public.has_shop_permission(id, 'manage_staff')
    or public.has_shop_permission(id, 'print_receipts')
    or public.has_shop_permission(id, 'manage_profile')
  );
create policy "shop_owner_or_manager_update" on public.shops for update to authenticated
  using (public.has_shop_permission(id, 'manage_profile'))
  with check (public.has_shop_permission(id, 'manage_profile'));
-- Membership managers can see the team in their own shop.
drop policy if exists "members_manage_staff_read" on public.shop_memberships;
create policy "members_manage_staff_read" on public.shop_memberships for select to authenticated
  using (public.has_shop_permission(shop_id, 'manage_staff'));

-- Replace broad role checks with named permissions and account status.
drop policy if exists "menu_members_read" on public.menu_items;
create policy "menu_members_read" on public.menu_items for select to authenticated
  using (public.has_shop_permission(shop_id, 'create_orders') or public.has_shop_permission(shop_id, 'manage_menu'));
drop policy if exists "menu_admin_insert" on public.menu_items;
create policy "menu_admin_insert" on public.menu_items for insert to authenticated
  with check (public.has_shop_permission(shop_id, 'manage_menu'));
drop policy if exists "menu_admin_update" on public.menu_items;
create policy "menu_admin_update" on public.menu_items for update to authenticated
  using (public.has_shop_permission(shop_id, 'manage_menu'))
  with check (public.has_shop_permission(shop_id, 'manage_menu'));
drop policy if exists "menu_admin_delete" on public.menu_items;
create policy "menu_admin_delete" on public.menu_items for delete to authenticated
  using (public.has_shop_permission(shop_id, 'manage_menu'));

drop policy if exists "sales_members_read" on public.sales;
create policy "sales_members_read" on public.sales for select to authenticated
  using (public.has_shop_permission(shop_id, 'view_reports') or public.has_shop_permission(shop_id, 'manage_orders') or (public.has_shop_permission(shop_id, 'print_receipts') and created_by_user_id = (select auth.uid())));
drop policy if exists "sales_members_insert" on public.sales;
create policy "sales_members_insert" on public.sales for insert to authenticated
  with check (
    created_by_user_id = (select auth.uid())
    and public.has_shop_permission(shop_id, 'create_orders')
    and public.can_use_shop_pos(shop_id)
  );
drop policy if exists "sales_members_update" on public.sales;
create policy "sales_members_update" on public.sales for update to authenticated
  using (public.has_shop_permission(shop_id, 'manage_orders') and public.can_use_shop_pos(shop_id))
  with check (public.has_shop_permission(shop_id, 'manage_orders') and public.can_use_shop_pos(shop_id));
grant update (bill_number, created_at, customer, payment_mode, items, total, order_status, updated_at) on public.sales to authenticated;

-- Prevent saving a disabled item into a new order when the client includes its stable menu id.
create or replace function public.validate_sale_items_and_payment_mode()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
declare
  item jsonb;
  item_id text;
begin
  if not exists (
    select 1 from public.shop_payment_modes pm
    where pm.shop_id = new.shop_id and pm.mode = new.payment_mode and pm.enabled
  ) then
    raise exception 'Payment mode is not enabled for this shop';
  end if;
  if tg_op = 'INSERT' then
    for item in select value from jsonb_array_elements(new.items)
    loop
      item_id := item ->> 'menuItemId';
      if item_id is not null and not exists (
        select 1 from public.menu_items mi
        where mi.shop_id = new.shop_id and mi.id = item_id and mi.is_active
      ) then
        raise exception 'An order item is unavailable or belongs to another shop';
      end if;
    end loop;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists sales_validate_items_and_payment_mode on public.sales;
create trigger sales_validate_items_and_payment_mode
before insert or update of payment_mode, items on public.sales
for each row execute function public.validate_sale_items_and_payment_mode();

create or replace view public.sales_daily_summary with (security_invoker = true) as
  select
    shop_id,
    (created_at at time zone 'Asia/Kolkata')::date as business_date,
    payment_mode,
    count(*)::bigint as bill_count,
    sum(total)::numeric(12,2) as total
  from public.sales
  where order_status <> 'cancelled'
  group by shop_id, (created_at at time zone 'Asia/Kolkata')::date, payment_mode;
grant select on public.sales_daily_summary to authenticated;

-- Seed payment choices for new shops created by the owner API via a trigger.
create or replace function public.seed_shop_payment_modes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set row_security = off
as $$
begin
  insert into public.shop_payment_modes (shop_id, mode)
  values (new.id, 'Cash'), (new.id, 'UPI'), (new.id, 'Card'), (new.id, 'Swiggy')
  on conflict (shop_id, mode) do nothing;
  return new;
end;
$$;
drop trigger if exists shops_seed_payment_modes on public.shops;
create trigger shops_seed_payment_modes after insert on public.shops
for each row execute function public.seed_shop_payment_modes();

-- New tenant helper permissions: owners get full access through role='owner'. Existing admin
-- memberships retain menu administration and reports; cashiers can create orders and print.
update public.shop_memberships
set permissions = case role
  when 'admin' then '{"manage_menu":true,"create_orders":true,"manage_orders":true,"view_reports":true,"print_receipts":true,"manage_staff":true,"manage_payment_modes":true}'::jsonb
  when 'cashier' then '{"create_orders":true,"print_receipts":true}'::jsonb
  else permissions
end
where permissions = '{}'::jsonb and role in ('admin', 'cashier');
