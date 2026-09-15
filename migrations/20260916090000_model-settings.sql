-- Time bounds chosen when a project is created (units for time, INITIAL TIME,
-- FINAL TIME, TIME STEP). Results are always saved every TIME STEP, so no
-- SAVEPER is stored. An empty object means "not chosen yet" and the client
-- falls back to its defaults.
alter table public.studio_projects add column model_settings jsonb not null default '{}'::jsonb
  check (jsonb_typeof(model_settings) = 'object' and length(model_settings::text) <= 400);

create or replace function public.studio_create_project(project_id text, project_title text, model_settings jsonb default '{}'::jsonb) returns text language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 insert into public.studio_projects(id,owner_id,title,model_settings) values(project_id,auth.uid(),project_title,coalesce(model_settings,'{}'::jsonb));
 return project_id;
end $$;

create or replace function public.studio_load_project(project_id text) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare result jsonb;
begin
 if not public.studio_can_read(project_id) then raise exception 'Project unavailable' using errcode='42501'; end if;
 select jsonb_build_object('sessionId',p.id,'title',p.title,'revision',p.revision,'updatedAt',p.updated_at,
 'privacy',p.privacy,'condition',p.condition,'taskVersion',p.task_version,'researchConsent',p.research_consent,
 'modelSettings',p.model_settings,
 'isOwner',p.owner_id=auth.uid(),'canEdit',public.studio_can_edit(p.id),
 'nodes',coalesce((select jsonb_agg(data order by id) from public.studio_nodes where session_id=project_id),'[]'::jsonb),
 'edges',coalesce((select jsonb_agg(data order by id) from public.studio_edges where session_id=project_id),'[]'::jsonb))
 into result from public.studio_projects p where id=project_id;
 return result;
end $$;

-- Editors (owner or shared-link collaborators) may change the time bounds; the
-- condition/task/privacy/consent branches keep their existing rules.
create or replace function public.studio_configure_project(project_id text, settings jsonb) returns void language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare p public.studio_projects;
begin
 select * into p from public.studio_projects where id=project_id for update;
 if p.id is null or auth.uid() is null then raise exception 'Forbidden' using errcode='42501'; end if;
 if settings ? 'condition' or settings ? 'task_version' then
   if not public.studio_is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
   if exists(select 1 from public.studio_research_events where session_id=project_id) or exists(select 1 from public.studio_outcomes where session_id=project_id) then raise exception 'Assignment is locked once study data exists'; end if;
   update public.studio_projects set condition=coalesce(settings->>'condition',condition),task_version=coalesce(settings->>'task_version',task_version),updated_at=now() where id=project_id;
 end if;
 if settings ? 'privacy' or settings ? 'research_consent' then
   if p.owner_id<>auth.uid() then raise exception 'Owner required' using errcode='42501'; end if;
   update public.studio_projects set privacy=coalesce(settings->>'privacy',privacy),research_consent=coalesce((settings->>'research_consent')::boolean,research_consent),
   consent_at=case when settings->>'research_consent'='true' then now() else consent_at end,updated_at=now() where id=project_id;
 end if;
 if settings ? 'model_settings' then
   if not public.studio_can_edit(project_id) then raise exception 'Editor required' using errcode='42501'; end if;
   if jsonb_typeof(settings->'model_settings') <> 'object' then raise exception 'model_settings must be an object'; end if;
   update public.studio_projects set model_settings=settings->'model_settings',updated_at=now() where id=project_id;
 end if;
end $$;
