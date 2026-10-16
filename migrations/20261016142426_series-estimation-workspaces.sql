-- Version 2 associates parameter drafts and compact fitted values with observation IDs.
-- Legacy rows remain readable until the application upgrades them in a revision-checked save.
alter table public.studio_estimation_workspaces add column scope_version integer not null default 1 check(scope_version in (1,2));
alter table public.studio_estimation_series add column last_fit jsonb check(last_fit is null or (jsonb_typeof(last_fit)='object' and octet_length(last_fit::text)<=65536));
create table public.studio_estimation_series_parameters (
  account_id uuid not null, project_id text not null, series_id text not null,
  id text not null check(length(id) between 1 and 100), position integer not null,
  start_value text not null, min_value text not null, max_value text not null,
  primary key(account_id,project_id,series_id,id),
  foreign key(account_id,project_id,series_id) references public.studio_estimation_series on delete cascade
);
alter table public.studio_estimation_series_parameters enable row level security;
revoke all on public.studio_estimation_series_parameters from public,anon,authenticated;
grant select on public.studio_estimation_series_parameters to authenticated;
create policy personal_estimation_series_parameters_read on public.studio_estimation_series_parameters for select to authenticated using(account_id=(select auth.uid()) and public.studio_can_read(project_id));

create function public.studio_load_estimation_workspace_v2(target_project text) returns jsonb
language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare workspace public.studio_estimation_workspaces;
begin
  if auth.uid() is null or not public.studio_can_read(target_project) then raise exception 'Project unavailable' using errcode='42501'; end if;
  select * into workspace from public.studio_estimation_workspaces where account_id=auth.uid() and project_id=target_project;
  if not found then return null; end if;
  if workspace.scope_version=1 then return public.studio_load_estimation_workspace(target_project); end if;
  return jsonb_build_object('revision',workspace.revision,'document',jsonb_build_object(
    'format','kelger-estimation','version',2,'options',workspace.options,'legacyLastFit',workspace.last_fit,
    'series',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'targetId',s.target_id,'measurement',s.measurement,'units',s.units,'weight',s.weight,'scale',s.scale,'lastFit',s.last_fit,
      'rows',coalesce((select jsonb_agg(jsonb_build_object('time',o.time,'end',o.end_time,'value',o.value) order by o.position) from public.studio_estimation_observations o where o.account_id=s.account_id and o.project_id=s.project_id and o.series_id=s.id),'[]'::jsonb),
      'parameters',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'start',p.start_value,'min',p.min_value,'max',p.max_value) order by p.position) from public.studio_estimation_series_parameters p where p.account_id=s.account_id and p.project_id=s.project_id and p.series_id=s.id),'[]'::jsonb)
    ) order by s.position) from public.studio_estimation_series s where s.account_id=auth.uid() and s.project_id=target_project),'[]'::jsonb)
  ));
end $$;

create function public.studio_save_estimation_workspace_v2(target_project text, expected_revision integer, save_id uuid, document jsonb) returns integer
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare account uuid:=auth.uid(); workspace public.studio_estimation_workspaces; item jsonb; parameter jsonb; field text; next_revision integer;
begin
  if account is null or not public.studio_can_read(target_project) then raise exception 'Project unavailable' using errcode='42501'; end if;
  if save_id is null or expected_revision is null or expected_revision<0 then raise exception 'Invalid estimation save'; end if;
  if document is null or jsonb_typeof(document)<>'object' or document->>'format' is distinct from 'kelger-estimation' or document->>'version' is distinct from '2'
    or jsonb_typeof(document->'series') is distinct from 'array' or jsonb_typeof(document->'options') is distinct from 'object' or octet_length(document::text)>2000000 then raise exception 'Invalid estimation document'; end if;
  if jsonb_array_length(document->'series')>100 then raise exception 'Estimation limits exceeded'; end if;
  for item in select value from jsonb_array_elements(document->'series') loop
    if jsonb_typeof(item->'parameters') is distinct from 'array' or jsonb_array_length(item->'parameters')>30 then raise exception 'Use at most 30 parameters per series'; end if;
    for parameter in select value from jsonb_array_elements(item->'parameters') loop
      foreach field in array array['id','start','min','max'] loop
        if jsonb_typeof(parameter->field) is distinct from 'string' or length(parameter->>field)>100 then raise exception 'Invalid estimation parameter'; end if;
      end loop;
    end loop;
    if nullif(item->'lastFit','null'::jsonb) is not null and (jsonb_typeof(item->'lastFit')<>'object' or octet_length((item->'lastFit')::text)>65536 or item->'lastFit'->>'seriesId' is distinct from item->>'id') then raise exception 'Fitted result belongs to another series'; end if;
  end loop;
  insert into public.studio_estimation_workspaces(account_id,project_id,options) values(account,target_project,document->'options') on conflict do nothing;
  select * into workspace from public.studio_estimation_workspaces where account_id=account and project_id=target_project for update;
  if workspace.last_save_id=save_id then return workspace.revision; end if;
  next_revision := public._studio_save_estimation_workspace_v1(target_project,expected_revision,save_id,
    jsonb_build_object('format','kelger-estimation','version',1,'options',document->'options','series',document->'series','parameters','[]'::jsonb,'lastFit',document->'legacyLastFit'));
  insert into public.studio_estimation_series_parameters(account_id,project_id,series_id,id,position,start_value,min_value,max_value)
    select account,target_project,series.item->>'id',parameters.item->>'id',parameters.position::integer,parameters.item->>'start',parameters.item->>'min',parameters.item->>'max'
    from jsonb_array_elements(document->'series') as series(item) cross join lateral jsonb_array_elements(series.item->'parameters') with ordinality as parameters(item,position);
  for item in select value from jsonb_array_elements(document->'series') loop
    update public.studio_estimation_series set last_fit=nullif(item->'lastFit','null'::jsonb) where account_id=account and project_id=target_project and id=item->>'id';
  end loop;
  update public.studio_estimation_workspaces set scope_version=2 where account_id=account and project_id=target_project;
  return next_revision;
exception when serialization_failure then
  raise exception 'ESTIMATION_REVISION_CONFLICT: newer estimation work exists. Export this setup before loading the saved cloud setup.';
end $$;

-- An old open tab cannot overwrite series-scoped data with a workspace-wide save.
create or replace function public.studio_save_estimation_workspace(target_project text, expected_revision integer, save_id uuid, document jsonb) returns integer
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare workspace public.studio_estimation_workspaces;
begin
  if auth.uid() is null or not public.studio_can_read(target_project) then raise exception 'Project unavailable' using errcode='42501'; end if;
  select * into workspace from public.studio_estimation_workspaces where account_id=auth.uid() and project_id=target_project for update;
  if workspace.scope_version=2 then raise exception 'Estimation setup was upgraded. Reload this page before saving.'; end if;
  return public._studio_save_estimation_workspace_v1(target_project,expected_revision,save_id,document);
exception when serialization_failure then
  raise exception 'ESTIMATION_REVISION_CONFLICT: newer estimation work exists. Export this setup before loading the saved cloud setup.';
end $$;
revoke all on function public.studio_load_estimation_workspace_v2(text) from public,anon;
revoke all on function public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb) from public,anon;
grant execute on function public.studio_load_estimation_workspace_v2(text) to authenticated;
grant execute on function public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb) to authenticated;
