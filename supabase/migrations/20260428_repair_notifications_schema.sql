begin;

create table if not exists public.notifications (
  id uuid default gen_random_uuid() primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null default 'claim_status',
  claim_id text not null,
  message text not null,
  is_read boolean default false,
  created_at timestamp default now()
);

alter table public.notifications
  add column if not exists type text default 'claim_status',
  add column if not exists claim_id text,
  add column if not exists message text,
  add column if not exists title text,
  add column if not exists body text,
  add column if not exists is_read boolean default false,
  add column if not exists created_at timestamp default now();

update public.notifications
set
  claim_id = coalesce(claim_id, 'LEGACY-' || id::text),
  message = coalesce(message, 'Legacy claim update'),
  title = coalesce(title, message, 'Claim update'),
  body = coalesce(body, message, title, 'Legacy claim update'),
  is_read = coalesce(is_read, false),
  created_at = coalesce(created_at, now())
where
  claim_id is null
  or message is null
  or title is null
  or body is null
  or is_read is null
  or created_at is null;

do $$
declare
  notifications_type_udt_schema text;
  notifications_type_udt_name text;
  notifications_type_is_enum boolean := false;
  notifications_type_fallback_value text;
  notifications_pending_value text;
  notifications_completed_value text;
  notifications_rejected_value text;
begin
  select c.udt_schema, c.udt_name
  into notifications_type_udt_schema, notifications_type_udt_name
  from information_schema.columns c
  where c.table_schema = 'public'
    and c.table_name = 'notifications'
    and c.column_name = 'type';

  if notifications_type_udt_name is null then
    return;
  end if;

  select exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    join pg_enum e on e.enumtypid = t.oid
    where n.nspname = notifications_type_udt_schema
      and t.typname = notifications_type_udt_name
  )
  into notifications_type_is_enum;

  if notifications_type_is_enum then
    select e.enumlabel
    into notifications_type_fallback_value
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    join pg_enum e on e.enumtypid = t.oid
    where n.nspname = notifications_type_udt_schema
      and t.typname = notifications_type_udt_name
    order by e.enumsortorder
    limit 1;

    if notifications_type_fallback_value is null then
      raise exception 'Could not find any values for enum %.%', notifications_type_udt_schema, notifications_type_udt_name;
    end if;

    select e.enumlabel
    into notifications_pending_value
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    join pg_enum e on e.enumtypid = t.oid
    where n.nspname = notifications_type_udt_schema
      and t.typname = notifications_type_udt_name
      and e.enumlabel = 'executive_approval'
    limit 1;

    select e.enumlabel
    into notifications_completed_value
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    join pg_enum e on e.enumtypid = t.oid
    where n.nspname = notifications_type_udt_schema
      and t.typname = notifications_type_udt_name
      and e.enumlabel = 'booking_completed'
    limit 1;

    select e.enumlabel
    into notifications_rejected_value
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    join pg_enum e on e.enumtypid = t.oid
    where n.nspname = notifications_type_udt_schema
      and t.typname = notifications_type_udt_name
      and e.enumlabel = 'request_rejected'
    limit 1;

    notifications_pending_value := coalesce(notifications_pending_value, notifications_type_fallback_value);
    notifications_completed_value := coalesce(notifications_completed_value, notifications_type_fallback_value);
    notifications_rejected_value := coalesce(notifications_rejected_value, notifications_type_fallback_value);

    execute format(
      $sql$
        update public.notifications
        set type = case
          when type is not null then type
          when message ilike '%%rejected%%' then %L::%I.%I
          when message ilike '%%approved%%' then %L::%I.%I
          else %L::%I.%I
        end
        where type is null
      $sql$,
      notifications_rejected_value,
      notifications_type_udt_schema,
      notifications_type_udt_name,
      notifications_completed_value,
      notifications_type_udt_schema,
      notifications_type_udt_name,
      notifications_pending_value,
      notifications_type_udt_schema,
      notifications_type_udt_name
    );

    execute format(
      'alter table public.notifications alter column type set default %L::%I.%I',
      notifications_pending_value,
      notifications_type_udt_schema,
      notifications_type_udt_name
    );
  else
    update public.notifications
    set type = coalesce(type, 'claim_status')
    where type is null;

    alter table public.notifications
      alter column type set default 'claim_status';
  end if;
end
$$;

alter table public.notifications
  alter column type set not null,
  alter column claim_id set not null,
  alter column message set not null,
  alter column is_read set default false,
  alter column is_read set not null,
  alter column created_at set default now(),
  alter column created_at set not null;

do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'notifications_user_id_fkey'
      and conrelid = 'public.notifications'::regclass
  ) then
    alter table public.notifications
      drop constraint notifications_user_id_fkey;
  end if;

  alter table public.notifications
    add constraint notifications_user_id_fkey
    foreign key (user_id) references auth.users(id) on delete cascade;
end
$$;

create index if not exists idx_notifications_user_id
  on public.notifications(user_id);

create index if not exists idx_notifications_created_at
  on public.notifications(created_at);

alter table public.notifications enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'notifications'
      and policyname = 'Users can view their own notifications'
  ) then
    create policy "Users can view their own notifications"
      on public.notifications
      for select
      using (auth.uid() = user_id);
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'notifications'
      and policyname = 'System can insert notifications'
  ) then
    create policy "System can insert notifications"
      on public.notifications
      for insert
      with check (true);
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'notifications'
      and policyname = 'Users can update their own notifications'
  ) then
    create policy "Users can update their own notifications"
      on public.notifications
      for update
      using (auth.uid() = user_id);
  end if;
end
$$;

do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
  ) then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'notifications'
    ) then
      execute 'alter publication supabase_realtime add table public.notifications';
    end if;

    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'claims'
    ) then
      execute 'alter publication supabase_realtime add table public.claims';
    end if;
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
