create table public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  owner_user_id text not null unique references auth."user"(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.shops enable row level security;
create policy "shop_owner_read" on public.shops for select to authenticated
  using (owner_user_id = (select auth.uid()));
create policy "shop_owner_create" on public.shops for insert to authenticated
  with check (owner_user_id = (select auth.uid()));
create policy "shop_owner_update" on public.shops for update to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));
grant select, insert, update on public.shops to authenticated;

create table public.shop_memberships (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id text not null references auth."user"(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'admin', 'cashier')),
  created_at timestamptz not null default now(),
  unique (shop_id, user_id)
);
create index shop_memberships_user_id_idx on public.shop_memberships(user_id);
alter table public.shop_memberships enable row level security;
create policy "members_read_self" on public.shop_memberships for select to authenticated
  using (user_id = (select auth.uid()));
create policy "owner_add_self" on public.shop_memberships for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and role = 'owner'
    and exists (
      select 1 from public.shops s
      where s.id = shop_id and s.owner_user_id = (select auth.uid())
    )
  );
grant select, insert on public.shop_memberships to authenticated;

create table public.menu_items (
  id text primary key,
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  category text not null,
  half_price numeric(10,2) not null check (half_price >= 0),
  full_price numeric(10,2) not null check (full_price >= 0),
  icon text not null default 'Leaf',
  created_at timestamptz not null default now(),
  unique (shop_id, name)
);
create index menu_items_shop_id_idx on public.menu_items(shop_id);
alter table public.menu_items enable row level security;
create policy "menu_members_read" on public.menu_items for select to authenticated
  using (exists (select 1 from public.shop_memberships m where m.shop_id = menu_items.shop_id and m.user_id = (select auth.uid())));
create policy "menu_admin_insert" on public.menu_items for insert to authenticated
  with check (exists (select 1 from public.shop_memberships m where m.shop_id = menu_items.shop_id and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin')));
create policy "menu_admin_update" on public.menu_items for update to authenticated
  using (exists (select 1 from public.shop_memberships m where m.shop_id = menu_items.shop_id and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin')))
  with check (exists (select 1 from public.shop_memberships m where m.shop_id = menu_items.shop_id and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin')));
create policy "menu_admin_delete" on public.menu_items for delete to authenticated
  using (exists (select 1 from public.shop_memberships m where m.shop_id = menu_items.shop_id and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin')));
grant select, insert, update, delete on public.menu_items to authenticated;

create table public.sales (
  id uuid primary key,
  shop_id uuid not null references public.shops(id) on delete cascade,
  bill_number text not null,
  created_by_user_id text not null references auth."user"(id),
  created_at timestamptz not null,
  customer text not null default 'Walk-in customer',
  payment_mode text not null check (payment_mode in ('Cash', 'UPI', 'Swiggy')),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  total numeric(12,2) not null check (total >= 0),
  unique (shop_id, bill_number)
);
create index sales_shop_created_at_idx on public.sales(shop_id, created_at desc);
create index sales_shop_payment_mode_idx on public.sales(shop_id, payment_mode);
alter table public.sales enable row level security;
create policy "sales_members_read" on public.sales for select to authenticated
  using (exists (select 1 from public.shop_memberships m where m.shop_id = sales.shop_id and m.user_id = (select auth.uid())));
create policy "sales_members_insert" on public.sales for insert to authenticated
  with check (
    created_by_user_id = (select auth.uid())
    and exists (select 1 from public.shop_memberships m where m.shop_id = sales.shop_id and m.user_id = (select auth.uid()))
  );
grant select, insert on public.sales to authenticated;
