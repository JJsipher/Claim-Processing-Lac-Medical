begin;

create table if not exists public.claim_types (
  id uuid default gen_random_uuid() primary key,
  name text not null unique,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  price_threshold numeric(12,2),
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);

insert into public.claim_types (name, is_active, sort_order, price_threshold)
values
  ('Clinical & Others', true, 0, null),
  ('Courier', true, 1, null),
  ('Custom Duty', true, 2, null),
  ('Direct cost of sales-Others', true, 3, null),
  ('Entertaintment', true, 4, null),
  ('Flight / Transportation Charges', true, 5, null),
  ('Handphone', true, 6, null),
  ('Hospitalisation claims', true, 7, null),
  ('Indirect Cost of Sales -others', true, 8, null),
  ('Internet & Email Charges', true, 9, null),
  ('Low Value Assets Experts', true, 10, null),
  ('Marketing-others', true, 11, null),
  ('Meal Allowance', true, 12, null),
  ('Office expenses', true, 13, null),
  ('Outstation Allowance', true, 14, null),
  ('Parking', true, 15, null),
  ('Parking Klang Valley', true, 16, null),
  ('Petrol', true, 17, null),
  ('Photocopy Charges', true, 18, null),
  ('Printing', true, 19, null),
  ('Rental-Warehouse', true, 20, null),
  ('Sponsorship / Gifts', true, 21, null),
  ('Sports & Creation', true, 22, null),
  ('Staff & Accomodation', true, 23, null),
  ('Staff Cost Others', true, 24, null),
  ('Staff Wellfare', true, 25, null),
  ('Stationery', true, 26, null),
  ('Tender Fee', true, 27, null),
  ('Toll', true, 28, null),
  ('Toll-Klang Valley', true, 29, null),
  ('Training/Examination', true, 30, null),
  ('Travel local/outstation', true, 31, null),
  ('Travel overseas', true, 32, null),
  ('Upkeep & service of computer', true, 33, null),
  ('Upkeep & service of Telepehone/Office Equiment', true, 34, null),
  ('Upkeep of delivey of Vechicle -others', true, 35, null),
  ('Upkeep of delivey of Vechicle - petrol', true, 36, null),
  ('Upkeep of delivey of Vechicle -Repair & Maintainance', true, 37, null),
  ('Warehouse Expense', true, 38, null)
on conflict (name) do nothing;

create index if not exists idx_claim_types_is_active
  on public.claim_types(is_active);

create index if not exists idx_claim_types_sort_order
  on public.claim_types(sort_order);

notify pgrst, 'reload schema';

commit;
