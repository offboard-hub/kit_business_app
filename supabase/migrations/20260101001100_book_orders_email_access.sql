-- ============================================================================
--  Accès « mon espace » pour les achats invités : un utilisateur connecté
--  retrouve aussi les commandes passées avec la même adresse email.
-- ============================================================================

drop policy if exists "book_orders_select_own" on public.book_orders;
create policy "book_orders_select_own" on public.book_orders
  for select to authenticated using (
    user_id = auth.uid()
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

drop policy if exists "book_products_select_own" on public.book_products;
create policy "book_products_select_own" on public.book_products
  for select to authenticated using (
    exists (
      select 1 from public.book_orders o
      where o.id = book_order_id
        and (
          o.user_id = auth.uid()
          or lower(o.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        )
    )
  );
