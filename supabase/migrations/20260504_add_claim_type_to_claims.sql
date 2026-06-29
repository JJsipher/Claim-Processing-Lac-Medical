begin;

alter table public.claims
  add column if not exists claim_type text;

create index if not exists idx_claims_claim_type
  on public.claims(claim_type);

notify pgrst, 'reload schema';

commit;
