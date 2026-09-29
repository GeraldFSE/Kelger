-- Owner-only atomic deletion. Existing project-scoped foreign keys cascade.
create function public.studio_delete_project(project_id text) returns boolean
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare deleted_id text;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  delete from public.studio_projects
  where id = project_id and owner_id = auth.uid()
  returning id into deleted_id;
  if deleted_id is null then
    raise exception 'Project not found or you are not its owner' using errcode = '42501';
  end if;
  perform realtime.publish('nodal:admin', 'study_changed', jsonb_build_object('changed', true));
  perform realtime.publish('studio:' || deleted_id, 'project_changed', jsonb_build_object('projectId', deleted_id, 'deleted', true));
  return true;
end;
$$;
revoke all on function public.studio_delete_project(text) from public, anon;
grant execute on function public.studio_delete_project(text) to authenticated;
