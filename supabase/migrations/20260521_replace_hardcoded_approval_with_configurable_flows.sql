begin;

create table if not exists public.claim_approval_flows (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  source_department text not null,
  is_active boolean default true,
  configured_by_email text not null,
  created_at timestamp default now(),
  updated_at timestamp default now()
);

create table if not exists public.claim_approval_flow_steps (
  id uuid default gen_random_uuid() primary key,
  flow_id uuid not null references public.claim_approval_flows(id) on delete cascade,
  step_order integer not null,
  approver_email text not null,
  approver_department text not null,
  created_at timestamp default now(),
  updated_at timestamp default now(),
  unique(flow_id, step_order)
);

alter table public.claims
  add column if not exists approval_flow_id uuid references public.claim_approval_flows(id) on delete set null,
  add column if not exists current_approval_step integer,
  add column if not exists current_approver_email text,
  add column if not exists current_approver_department text;

alter table public.claims
  drop constraint if exists claims_status_check;

alter table public.claims
  alter column status set default 'Pending Approval';

update public.claims
set status = 'Pending Approval'
where status in ('Pending', 'Pending Department Approval', 'Pending Finance Approval');

alter table public.claims
  add constraint claims_status_check
  check (
    status in (
      'Pending Approval',
      'Approved',
      'Rejected'
    )
  );

create index if not exists idx_claim_approval_flows_source_department
  on public.claim_approval_flows(source_department);

create index if not exists idx_claim_approval_flows_is_active
  on public.claim_approval_flows(is_active);

create unique index if not exists idx_claim_approval_flows_active_department
  on public.claim_approval_flows(source_department)
  where is_active = true;

create index if not exists idx_claim_approval_flow_steps_flow_id
  on public.claim_approval_flow_steps(flow_id);

create index if not exists idx_claim_approval_flow_steps_approver_email
  on public.claim_approval_flow_steps(approver_email);

create index if not exists idx_claims_approval_flow_id
  on public.claims(approval_flow_id);

create index if not exists idx_claims_current_approver_email
  on public.claims(current_approver_email);

create index if not exists idx_claims_current_approver_department
  on public.claims(current_approver_department);

alter table public.claim_approval_flows enable row level security;
alter table public.claim_approval_flow_steps enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'claims'
      and policyname = 'Current approvers can view routed claims'
  ) then
    create policy "Current approvers can view routed claims"
      on public.claims
      for select
      using (
        lower(coalesce(auth.jwt() ->> 'email', '')) = lower(claims.current_approver_email)
      );
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'claim_approval_flows'
      and policyname = 'Assigned users can view claim approval flows'
  ) then
    create policy "Assigned users can view claim approval flows"
      on public.claim_approval_flows
      for select
      using (
        exists (
          select 1
          from public.user_department_assignments
          where user_department_assignments.user_id = auth.uid()
            and user_department_assignments.department = claim_approval_flows.source_department
        )
      );
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'claim_approval_flow_steps'
      and policyname = 'Assigned users can view claim approval flow steps'
  ) then
    create policy "Assigned users can view claim approval flow steps"
      on public.claim_approval_flow_steps
      for select
      using (
        exists (
          select 1
          from public.claim_approval_flows
          join public.user_department_assignments
            on user_department_assignments.department = claim_approval_flows.source_department
          where claim_approval_flows.id = claim_approval_flow_steps.flow_id
            and user_department_assignments.user_id = auth.uid()
        )
      );
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
