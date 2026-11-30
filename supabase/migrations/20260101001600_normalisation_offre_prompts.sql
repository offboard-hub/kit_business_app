-- ============================================================================
--  NORMALISATION — offre « Prompts IA » : `prompt` → `prompts`
--
--  Les tunnels SasPay et YouCan Pay inséraient `prompt` (singulier) dans
--  `book_orders.offre`, alors que la contrainte attend `prompts` (pluriel) :
--  l'achat des prompts seuls échouait à l'enregistrement de la commande.
--  Le code est corrigé via `offreBook()` ; cette migration répare les
--  éventuelles lignes déjà présentes et réaffirme les contraintes.
-- ============================================================================

update public.book_orders set offre = 'prompts' where offre = 'prompt';
update public.book_products set type = 'prompts' where type = 'prompt';

alter table public.book_orders drop constraint if exists book_orders_offre_check;
alter table public.book_orders add constraint book_orders_offre_check
  check (offre in ('livre', 'prompts', 'sheet', 'site', 'pack'));

alter table public.book_products drop constraint if exists book_products_type_check;
alter table public.book_products add constraint book_products_type_check
  check (type in ('livre', 'prompts', 'sheet', 'site'));
