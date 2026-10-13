-- Minimal public identity for creators of shared projects. Never expose emails,
-- account metadata, or presence colours through the project library.
create table if not exists public.studio_public_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(display_name) between 1 and 80),
  avatar text not null check (avatar in (
    'person','woman','man','cat','dog','bear','fox','robot','alien','chicken',
    'dragon','frog','hedgehog','koala','lion','monkey','mouse','owl','panda',
    'penguin','rabbit','raccoon','sloth','tiger','turtle','unicorn'
  )),
  updated_at timestamptz not null default now()
);

alter table public.studio_public_profiles enable row level security;
revoke all on public.studio_public_profiles from anon, authenticated;
grant select, insert, update on public.studio_public_profiles to authenticated;

create policy studio_public_profile_read on public.studio_public_profiles
  for select to authenticated using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.studio_projects p
      where p.owner_id = studio_public_profiles.user_id
        and p.privacy = 'shared'
        and public.studio_can_read(p.id)
    )
  );
create policy studio_public_profile_insert_self on public.studio_public_profiles
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy studio_public_profile_update_self on public.studio_public_profiles
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Match the app's stable FNV-1a default avatar for older accounts that never
-- explicitly selected one, so their library avatar is consistent everywhere.
create function public.studio_default_presence_avatar(identity uuid)
returns text language plpgsql immutable
set search_path = pg_catalog, public as $$
declare
  hash_value bigint := 2166136261;
  avatar_ids text[] := array[
    'person','woman','man','cat','dog','bear','fox','robot','alien','chicken',
    'dragon','frog','hedgehog','koala','lion','monkey','mouse','owl','panda',
    'penguin','rabbit','raccoon','sloth','tiger','turtle','unicorn'
  ];
  index_value integer;
  character_index integer;
begin
  for character_index in 1..length(identity::text) loop
    hash_value := ((hash_value # ascii(substr(identity::text, character_index, 1))) * 16777619) % 4294967296;
  end loop;
  index_value := (hash_value % array_length(avatar_ids, 1))::integer + 1;
  return avatar_ids[index_value];
end;
$$;
revoke all on function public.studio_default_presence_avatar(uuid) from public, anon, authenticated;

-- Backfill existing shared-project creators immediately; do not make public
-- profile visibility depend on the owner signing in after this migration.
insert into public.studio_public_profiles (user_id, display_name, avatar)
select distinct on (u.id)
  u.id,
  left(coalesce(
    nullif(btrim(u.profile ->> 'name'), ''),
    nullif(btrim(u.metadata ->> 'name'), ''),
    'Kelger user'
  ), 80),
  case
    when coalesce(u.profile ->> 'presence_avatar', u.metadata ->> 'presence_avatar') in (
      'person','woman','man','cat','dog','bear','fox','robot','alien','chicken',
      'dragon','frog','hedgehog','koala','lion','monkey','mouse','owl','panda',
      'penguin','rabbit','raccoon','sloth','tiger','turtle','unicorn'
    ) then coalesce(u.profile ->> 'presence_avatar', u.metadata ->> 'presence_avatar')
    else public.studio_default_presence_avatar(u.id)
  end
from public.studio_projects p
join auth.users u on u.id = p.owner_id
where p.privacy = 'shared'
order by u.id, p.created_at desc
on conflict (user_id) do nothing;

drop function public.studio_default_presence_avatar(uuid);
