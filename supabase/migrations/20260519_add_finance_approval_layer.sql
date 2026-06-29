begin;

alter table public.claims
  add column if not exists department_reviewed_by text,
  add column if not exists department_reviewed_at timestamp,
  add column if not exists finance_reviewed_by text,
  add column if not exists finance_reviewed_at timestamp;
          
alter table public.claims
  drop constraint if exists claims_status_check;

alter table public.claims
  alter column status set default 'Pending Department Approval';

update public.claims
set status = 'Pending Department Approval'
where status = 'Pending';

update public.claims
set
  department_reviewed_by = coalesce(department_reviewed_by, reviewed_by),
  department_reviewed_at = coalesce(department_reviewed_at, updated_at, date_submitted)
where reviewed_by is not null
  and status in ('Pending Finance Approval', 'Rejected', 'Approved');

update public.claims
set
  finance_reviewed_by = coalesce(finance_reviewed_by, reviewed_by),
  finance_reviewed_at = coalesce(finance_reviewed_at, updated_at, date_submitted)
where reviewed_by is not null
  and status = 'Approved';

alter table public.claims
  add constraint claims_status_check
  check (
    status in (
      'Pending Department Approval',
      'Pending Finance Approval',
      'Approved',
      'Rejected'
    )
  );

drop policy if exists "Department super admins can update claims" on public.claims;

notify pgrst, 'reload schema';

commit;
