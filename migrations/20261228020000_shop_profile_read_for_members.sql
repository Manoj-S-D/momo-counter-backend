-- Keep a tenant's own shop profile readable so owners can see subscription status,
-- including when billing is missing or access has been suspended. POS data stays
-- protected by has_shop_permission and can_use_shop_pos policies.
drop policy if exists "shop_member_read" on public.shops;
create policy "shop_member_read" on public.shops for select to authenticated
  using (exists (
    select 1 from public.shop_memberships m
    where m.shop_id = shops.id and m.user_id = (select auth.uid())
  ));
