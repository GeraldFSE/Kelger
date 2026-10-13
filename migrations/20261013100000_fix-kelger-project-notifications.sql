-- Keep project writes and realtime invalidation in one successful transaction.
-- The product-level admin channel was renamed from nodal:admin to kelger:admin,
-- but this trigger function still referenced the retired channel. Since the
-- trigger runs on every project update, that stale publish could abort saves
-- before project_changed reached collaborators.
create or replace function public.studio_notify_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  perform realtime.publish('kelger:admin', 'study_changed', jsonb_build_object('changed', true));
  if tg_table_name = 'studio_projects' then
    perform realtime.publish(
      'studio:' || new.id,
      'project_changed',
      jsonb_build_object('projectId', new.id, 'revision', new.revision)
    );
  end if;
  return new;
end;
$$;
