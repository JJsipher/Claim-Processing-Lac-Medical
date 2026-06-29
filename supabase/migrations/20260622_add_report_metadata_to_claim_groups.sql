begin;

alter table public.claim_groups
  add column if not exists report_name text,
  add column if not exists report_purpose text,
  add column if not exists report_status text default 'draft';

alter table public.claim_drafts
  add column if not exists claim_group_id uuid references public.claim_groups(id) on delete cascade;

update public.claim_groups as claim_groups
set
  report_name = coalesce(nullif(trim(claim_groups.report_name), ''), claim_groups.claim_id),
  report_purpose = coalesce(claim_groups.report_purpose, ''),
  report_status = case
    when exists (
      select 1
      from public.claims
      where claims.claim_group_id = claim_groups.id
    ) then 'submitted'
    else coalesce(nullif(trim(claim_groups.report_status), ''), 'draft')
  end
where
  claim_groups.report_name is null
  or trim(claim_groups.report_name) = ''
  or claim_groups.report_purpose is null
  or claim_groups.report_status is null
  or trim(claim_groups.report_status) = '';

alter table public.claim_groups
  drop constraint if exists claim_groups_report_status_check;

alter table public.claim_groups
  add constraint claim_groups_report_status_check
  check (report_status in ('draft', 'submitted'));

create index if not exists idx_claim_groups_report_status
  on public.claim_groups(report_status);

create index if not exists idx_claim_groups_report_name
  on public.claim_groups(report_name);

create index if not exists idx_claim_drafts_claim_group_id
  on public.claim_drafts(claim_group_id);

notify pgrst, 'reload schema';

commit;
