begin;

alter table public.user_profiles
  add column if not exists department text;

update public.user_profiles as profiles
set department = nullif(trim(auth_users.raw_user_meta_data ->> 'department'), '')
from auth.users as auth_users
where auth_users.id = profiles.id
  and (
    profiles.department is null
    or trim(profiles.department) = ''
  );

create index if not exists idx_user_profiles_department
  on public.user_profiles(department);

notify pgrst, 'reload schema';

commit;
