begin;

create table if not exists public.departments (
  id uuid default gen_random_uuid() primary key,
  name text not null unique,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);

insert into public.departments (name, is_active, sort_order)
values
  ('Sales', true, 0),
  ('Project', true, 1),
  ('Equipment Service', true, 2),
  ('Healthcare IT Service', true, 3),
  ('HR & Admin', true, 4),
  ('Finance', true, 5),
  ('Procurement', true, 6),
  ('Logistic', true, 7),
  ('Sales Support', true, 8),
  ('Admin & Management', true, 9),
  ('Others', true, 10),
  ('CVS Medical', true, 11)
on conflict (name) do nothing;

create index if not exists idx_departments_is_active
  on public.departments(is_active);

create index if not exists idx_departments_sort_order
  on public.departments(sort_order);

notify pgrst, 'reload schema';

commit;
