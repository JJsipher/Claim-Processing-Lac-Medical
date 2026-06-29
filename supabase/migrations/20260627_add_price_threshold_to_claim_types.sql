begin;

alter table if exists public.claim_types
  add column if not exists price_threshold numeric(12,2);

notify pgrst, 'reload schema';

commit;
