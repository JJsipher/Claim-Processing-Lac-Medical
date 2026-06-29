begin;

alter table public.claims
  add column if not exists claim_title text;

create index if not exists idx_claims_claim_title
  on public.claims(claim_title);

notify pgrst, 'reload schema';

commit;
