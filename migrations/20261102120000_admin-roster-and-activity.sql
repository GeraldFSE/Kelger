-- Expand the server-owned admin allow-list and expose a bounded operational
-- roster to those admins only. No participant telemetry is added here.
-- Verification path: apply this migration to the Kelger backend, then sign in
-- separately as each allow-listed account and call studio_identity(); each
-- must return is_admin=true. A different verified account must return false.
-- Confirm studio_admin_overview returns at most 50 rows per list and rejects
-- non-admin callers, then check that /admin redirects a non-admin to /studio.

create or replace function public.studio_identity() returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare u auth.users; allowed boolean;
begin
  select * into u from auth.users where id = auth.uid();
  if u.id is null then raise exception 'Authentication required' using errcode='42501'; end if;
  allowed := coalesce(u.email_verified, false) and lower(u.email) in (
    'tkl48leon@gmail.com',
    'elkanchua@gmail.com',
    'fongshaoen53@gmail.com'
  );
  insert into public.studio_profiles(user_id,is_admin) values(u.id,allowed)
  on conflict(user_id) do update set is_admin=excluded.is_admin;
  return jsonb_build_object('user_id',u.id,'is_admin',allowed);
end $$;

create or replace function public.studio_is_admin() returns boolean language sql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
  select exists(
    select 1 from public.studio_profiles p
    join auth.users u on u.id=p.user_id
    where p.user_id=auth.uid() and p.is_admin and u.email_verified
      and lower(u.email) in (
        'tkl48leon@gmail.com',
        'elkanchua@gmail.com',
        'fongshaoen53@gmail.com'
      )
  );
$$;

create or replace function public.studio_admin_overview(user_offset integer default 0, project_offset integer default 0)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, auth, pg_temp as $$
declare
  result jsonb;
  account_rows jsonb;
  project_rows jsonb;
begin
  if not public.studio_is_admin() then
    raise exception 'Admin required' using errcode='42501';
  end if;

  select jsonb_build_object(
    'accounts', (select count(*) from auth.users),
    'projects', (select count(*) from public.studio_projects),
    'active_projects_7d', (select count(*) from public.studio_projects where updated_at >= now() - interval '7 days'),
    'model_changes', (select count(*) from public.studio_model_operations),
    'active_editors_7d', (select count(distinct actor_id) from public.studio_model_operations where occurred_at >= now() - interval '7 days'),
    'recorded_simulations', (select count(*) from public.studio_research_events where event_type='simulation'),
    'simulations_with_errors', (select count(*) from public.studio_research_events where event_type='simulation' and error_count > 0)
  ) into result;

  select coalesce(jsonb_agg(to_jsonb(account_page)), '[]'::jsonb) into account_rows
  from (
    select
      u.id,
      u.email,
      left(coalesce(nullif(btrim(u.profile ->> 'name'), ''), nullif(btrim(u.metadata ->> 'name'), ''), pp.display_name, 'Kelger user'), 80) as display_name,
      pp.avatar,
      u.created_at,
      (select count(*) from public.studio_projects p where p.owner_id=u.id) as project_count,
      greatest(
        (select max(op.occurred_at) from public.studio_model_operations op where op.actor_id=u.id),
        (select max(e.occurred_at) from public.studio_research_events e join public.studio_projects p on p.id=e.session_id where p.owner_id=u.id)
      ) as last_activity
    from auth.users u
    left join public.studio_public_profiles pp on pp.user_id=u.id
    order by last_activity desc nulls last, u.created_at desc
    limit 50 offset greatest(coalesce(user_offset, 0), 0)
  ) account_page;

  select coalesce(jsonb_agg(to_jsonb(project_page)), '[]'::jsonb) into project_rows
  from (
    select
      p.id, p.owner_id, p.title, p.privacy, p.condition, p.task_version,
      p.research_consent, p.revision, p.created_at, p.updated_at,
      owner_user.email as owner_email,
      left(coalesce(nullif(btrim(owner_user.profile ->> 'name'), ''), nullif(btrim(owner_user.metadata ->> 'name'), ''), owner_profile.display_name, 'Kelger user'), 80) as owner_name,
      (select count(distinct op.actor_id) from public.studio_model_operations op where op.session_id=p.id) as editor_count,
      coalesce((select max(op.occurred_at) from public.studio_model_operations op where op.session_id=p.id), p.updated_at) as last_activity,
      editor_user.email as last_editor_email,
      left(coalesce(nullif(btrim(editor_user.profile ->> 'name'), ''), nullif(btrim(editor_user.metadata ->> 'name'), ''), editor_profile.display_name), 80) as last_editor_name
    from public.studio_projects p
    join auth.users owner_user on owner_user.id=p.owner_id
    left join public.studio_public_profiles owner_profile on owner_profile.user_id=p.owner_id
    left join lateral (
      select op.actor_id from public.studio_model_operations op
      where op.session_id=p.id order by op.occurred_at desc, op.server_revision desc limit 1
    ) latest_editor on true
    left join auth.users editor_user on editor_user.id=latest_editor.actor_id
    left join public.studio_public_profiles editor_profile on editor_profile.user_id=latest_editor.actor_id
    order by p.updated_at desc, p.id
    limit 50 offset greatest(coalesce(project_offset, 0), 0)
  ) project_page;

  return result || jsonb_build_object('users', account_rows, 'project_rows', project_rows);
end $$;

revoke all on function public.studio_admin_overview(integer, integer) from public, anon;
grant execute on function public.studio_admin_overview(integer, integer) to authenticated;
