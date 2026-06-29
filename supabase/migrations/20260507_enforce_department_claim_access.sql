begin;

create table if not exists public.user_department_assignments (
  id uuid default gen_random_uuid() primary key,
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  department text not null,
  created_at timestamp default now(),
  unique(user_id, department)
);

alter table public.claim_groups
  add column if not exists department text;

alter table public.claims
  add column if not exists department text;

insert into public.user_department_assignments (user_id, department)
select
  profiles.id,
  trim(profiles.department)
from public.user_profiles as profiles
where coalesce(trim(profiles.department), '') <> ''
on conflict (user_id, department) do nothing;

update public.claim_groups as claim_groups
set department = coalesce(nullif(trim(claim_groups.department), ''), nullif(trim(profiles.department), ''), 'Others')
from public.user_profiles as profiles
where profiles.email = claim_groups.employee_email
  and (claim_groups.department is null or trim(claim_groups.department) = '');

update public.claim_groups
set department = 'Others'
where department is null or trim(department) = '';

update public.claims as claims
set department = claim_groups.department
from public.claim_groups as claim_groups
where claim_groups.id = claims.claim_group_id
  and (claims.department is null or trim(claims.department) = '');

update public.claims as claims
set department = nullif(trim(profiles.department), '')
from public.user_profiles as profiles
where profiles.email = claims.employee_email
  and (claims.department is null or trim(claims.department) = '');

update public.claims
set department = 'Others'
where department is null or trim(department) = '';

alter table public.claim_groups
  alter column department set not null;

alter table public.claims
  alter column department set not null;

create index if not exists idx_user_department_assignments_user_id
  on public.user_department_assignments(user_id);

create index if not exists idx_user_department_assignments_department
  on public.user_department_assignments(department);

create index if not exists idx_claim_groups_department
  on public.claim_groups(department);

create index if not exists idx_claims_department
  on public.claims(department);

alter table public.user_department_assignments enable row level security;

drop policy if exists "Users can view their own department assignments"
  on public.user_department_assignments;

create policy "Users can view their own department assignments"
  on public.user_department_assignments
  for select
  using (auth.uid() = user_id);

drop policy if exists "Employees can view their own claim groups"
  on public.claim_groups;

drop policy if exists "Super admins can view all claim groups"
  on public.claim_groups;

drop policy if exists "Assigned users can view department claim groups"
  on public.claim_groups;

create policy "Assigned users can view department claim groups"
  on public.claim_groups
  for select
  using (
    exists (
      select 1
      from public.user_department_assignments
      where user_department_assignments.user_id = auth.uid()
        and user_department_assignments.department = claim_groups.department
    )
  );

drop policy if exists "Employees can view their own claims"
  on public.claims;

drop policy if exists "Super admins can view all claims"
  on public.claims;

drop policy if exists "Assigned users can view department claims"
  on public.claims;

create policy "Assigned users can view department claims"
  on public.claims
  for select
  using (
    exists (
      select 1
      from public.user_department_assignments
      where user_department_assignments.user_id = auth.uid()
        and user_department_assignments.department = claims.department
    )
  );

drop policy if exists "Employees can insert their own claims"
  on public.claims;

drop policy if exists "Employees can insert department claims"
  on public.claims;

create policy "Employees can insert department claims"
  on public.claims
  for insert
  with check (
    auth.uid() in (
      select id
      from public.user_profiles
      where email = claims.employee_email
    )
    and exists (
      select 1
      from public.user_department_assignments
      where user_department_assignments.user_id = auth.uid()
        and user_department_assignments.department = claims.department
    )
  );

drop policy if exists "Super admins can update all claims"
  on public.claims;

drop policy if exists "Department super admins can update claims"
  on public.claims;

create policy "Department super admins can update claims"
  on public.claims
  for update
  using (
    exists (
      select 1
      from public.user_profiles
      join public.user_department_assignments
        on user_department_assignments.user_id = user_profiles.id
      where user_profiles.id = auth.uid()
        and user_profiles.role = 'super_admin'
        and user_department_assignments.department = claims.department
    )
  )
  with check (
    exists (
      select 1
      from public.user_profiles
      join public.user_department_assignments
        on user_department_assignments.user_id = user_profiles.id
      where user_profiles.id = auth.uid()
        and user_profiles.role = 'super_admin'
        and user_department_assignments.department = claims.department
    )
  );

notify pgrst, 'reload schema';

commit;
