begin;

create table if not exists public.claim_drafts (
  id uuid default gen_random_uuid() primary key,
  employee_id text not null,
  employee_name text not null,
  employee_email text not null,
  department text not null,
  phone text not null,
  claim_title text not null,
  claim_type text not null,
  claim_date_text text not null,
  amount decimal(10, 2) not null,
  image_url text not null,
  raw_extracted_text text,
  created_at timestamp default now(),
  updated_at timestamp default now()
);

create index if not exists idx_claim_drafts_employee_email
  on public.claim_drafts(employee_email);

create index if not exists idx_claim_drafts_department
  on public.claim_drafts(department);

create index if not exists idx_claim_drafts_created_at
  on public.claim_drafts(created_at);

alter table public.claim_drafts enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'claim_drafts'
      and policyname = 'Employees can view their own claim drafts'
  ) then
    create policy "Employees can view their own claim drafts"
      on public.claim_drafts
      for select
      using (
        auth.uid() in (
          select id
          from public.user_profiles
          where email = claim_drafts.employee_email
        )
      );
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'claim_drafts'
      and policyname = 'Employees can insert their own claim drafts'
  ) then
    create policy "Employees can insert their own claim drafts"
      on public.claim_drafts
      for insert
      with check (
        auth.uid() in (
          select id
          from public.user_profiles
          where email = claim_drafts.employee_email
        )
      );
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'claim_drafts'
      and policyname = 'Employees can delete their own claim drafts'
  ) then
    create policy "Employees can delete their own claim drafts"
      on public.claim_drafts
      for delete
      using (
        auth.uid() in (
          select id
          from public.user_profiles
          where email = claim_drafts.employee_email
        )
      );
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
