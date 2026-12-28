-- Follow-up to 20261228000000_multi_shop_platform_model.
-- The initial migration has already been applied in production; keep it immutable.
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

-- Update tenant read rules and the India-time trial/grace checks without rewriting
-- the already-applied initial platform migration.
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

drop policy if exists "sales_members_read" on public.sales;
create policy "sales_members_read" on public.sales for select to authenticated
  using (
    public.has_shop_permission(shop_id, 'view_reports')
    or public.has_shop_permission(shop_id, 'manage_orders')
    or (public.has_shop_permission(shop_id, 'print_receipts') and created_by_user_id = (select auth.uid()))
  );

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

