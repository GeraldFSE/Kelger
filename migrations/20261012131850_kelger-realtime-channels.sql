-- Rename product-level realtime channels after the InsForge project rename.
-- The per-project studio:<id> channel is already product-neutral.
update realtime.channels
set pattern = case pattern
  when 'nodal:admin' then 'kelger:admin'
  when 'nodal:assistance' then 'kelger:assistance'
  else pattern
end
where pattern in ('nodal:admin', 'nodal:assistance');

alter policy nodal_admin_subscribe on realtime.channels rename to kelger_admin_subscribe;
alter policy nodal_project_subscribe on realtime.channels rename to studio_project_subscribe;
alter policy nodal_presence_publish on realtime.messages rename to studio_presence_publish;
alter policy assistance_status_subscribe on realtime.channels
  using (pattern = 'kelger:assistance' and (select auth.uid()) is not null);

create or replace function public.studio_delete_project(project_id text) returns boolean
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
  perform realtime.publish('kelger:admin', 'study_changed', jsonb_build_object('changed', true));
  perform realtime.publish('studio:' || deleted_id, 'project_changed', jsonb_build_object('projectId', deleted_id, 'deleted', true));
  return true;
end;
$$;

create or replace function public.studio_set_assistance(next_enabled boolean) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare previous boolean;
begin
 if not public.studio_is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
 if next_enabled is null then raise exception 'Enabled must be true or false'; end if;
 select enabled into previous from public.studio_assistance_settings where singleton for update;
 if not found then raise exception 'Assistance status unavailable'; end if;
 if previous is distinct from next_enabled then
   update public.studio_assistance_settings set enabled=next_enabled,updated_at=now(),updated_by=auth.uid() where singleton;
   insert into public.studio_assistance_audit(enabled,changed_by) values(next_enabled,auth.uid());
   perform realtime.publish('kelger:assistance','assistance_changed',jsonb_build_object('changed',true));
 end if;
 return public.studio_assistance_status();
end $$;
