begin;

create table if not exists public.claim_groups (
  id uuid default gen_random_uuid() primary key,
  claim_id text unique not null,
  employee_id text not null,
  employee_name text not null,
  employee_email text not null,
  created_at timestamp default now(),
  updated_at timestamp default now()
);

alter table public.claims
  add column if not exists claim_group_id uuid references public.claim_groups(id) on delete cascade,
  add column if not exists claim_item_number integer;

insert into public.claim_groups (
  claim_id,
  employee_id,
  employee_name,
  employee_email,
  created_at,
  updated_at
)
select
  grouped.claim_id,
  grouped.employee_id,
  grouped.employee_name,
  grouped.employee_email,
  grouped.created_at,
  grouped.updated_at
from (
  select distinct on (claims.claim_id)
    claims.claim_id,
    claims.employee_id,
    claims.employee_name,
    claims.employee_email,
    coalesce(claims.date_submitted, claims.created_at, now()) as created_at,
    coalesce(claims.updated_at, claims.date_submitted, claims.created_at, now()) as updated_at
  from public.claims as claims
  order by
    claims.claim_id,
    claims.date_submitted asc nulls last,
    claims.created_at asc nulls last,
    claims.id asc
) as grouped
on conflict (claim_id) do update
set
  employee_id = excluded.employee_id,
  employee_name = excluded.employee_name,
  employee_email = excluded.employee_email,
  updated_at = excluded.updated_at;

update public.claims as claims
set claim_group_id = claim_groups.id
from public.claim_groups as claim_groups
where claim_groups.claim_id = claims.claim_id
  and claims.claim_group_id is distinct from claim_groups.id;

with ranked_claims as (
  select
    claims.id,
    row_number() over (
      partition by claims.claim_id
      order by
        claims.date_submitted asc nulls last,
        claims.created_at asc nulls last,
        claims.id asc
    ) as next_item_number
  from public.claims as claims
)
update public.claims as claims
set claim_item_number = ranked_claims.next_item_number
from ranked_claims
where ranked_claims.id = claims.id
  and claims.claim_item_number is distinct from ranked_claims.next_item_number;

alter table public.claims
  alter column claim_group_id set not null,
  alter column claim_item_number set default 1,
  alter column claim_item_number set not null;

alter table public.claims
  drop constraint if exists claims_claim_id_key;

create index if not exists idx_claim_groups_employee_email
  on public.claim_groups(employee_email);

create index if not exists idx_claim_groups_updated_at
  on public.claim_groups(updated_at);

create index if not exists idx_claims_claim_group_id
  on public.claims(claim_group_id);

create index if not exists idx_claims_claim_id
  on public.claims(claim_id);

create unique index if not exists idx_claims_claim_id_item_number
  on public.claims(claim_id, claim_item_number);

alter table public.claim_groups enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'claim_groups'
      and policyname = 'Employees can view their own claim groups'
  ) then
    create policy "Employees can view their own claim groups"
      on public.claim_groups
      for select
      using (
        auth.uid() in (
          select id
          from public.user_profiles
          where email = claim_groups.employee_email
        )
      );
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'claim_groups'
      and policyname = 'Super admins can view all claim groups'
  ) then
    create policy "Super admins can view all claim groups"
      on public.claim_groups
      for select
      using (
        auth.uid() in (
          select id
          from public.user_profiles
          where role = 'super_admin'
        )
      );
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
