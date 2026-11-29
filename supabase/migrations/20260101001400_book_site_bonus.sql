-- ============================================================================
--  BONUS PACK — site vitrine HTML généré.
-- ============================================================================

alter table public.book_products drop constraint if exists book_products_type_check;
alter table public.book_products add constraint book_products_type_check
  check (type in ('livre', 'prompts', 'sheet', 'site'));
