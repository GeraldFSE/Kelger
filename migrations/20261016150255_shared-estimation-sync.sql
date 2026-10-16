-- A project's owner workspace becomes the canonical collaborative estimation.
-- Other personal workspaces remain intact as recovery records.
alter table public.studio_estimation_workspaces add column collaborative boolean not null default false;
update public.studio_estimation_workspaces w set collaborative=true where account_id=(select owner_id from public.studio_projects p where p.id=w.project_id);
alter table public.studio_estimation_series add column result_metadata jsonb check(result_metadata is null or (jsonb_typeof(result_metadata)='object' and octet_length(result_metadata::text)<=4194304));
create table public.studio_estimation_result_chunks (
  account_id uuid not null, project_id text not null, series_id text not null,
  section text not null check(section in ('nodes','edges','times','baseline','fitted','observations','trendTimes','trendValues')),
  position integer not null check(position>=0), data jsonb not null check(jsonb_typeof(data)='array' and jsonb_array_length(data)<=128 and octet_length(data::text)<=262144),
  primary key(account_id,project_id,series_id,section,position),
  foreign key(account_id,project_id,series_id) references public.studio_estimation_series on delete cascade
);
alter table public.studio_estimation_result_chunks enable row level security;
revoke all on public.studio_estimation_result_chunks from public,anon,authenticated;
grant select on public.studio_estimation_result_chunks to authenticated;

create function public.studio_estimation_owner(target_project text) returns uuid language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select owner_id from public.studio_projects where id=target_project and public.studio_can_read(id)
$$;
revoke all on function public.studio_estimation_owner(text) from public,anon;
grant execute on function public.studio_estimation_owner(text) to authenticated;
alter policy personal_estimation_read on public.studio_estimation_workspaces using(public.studio_can_read(project_id) and (account_id=auth.uid() or account_id=public.studio_estimation_owner(project_id)));
alter policy personal_estimation_series_read on public.studio_estimation_series using(public.studio_can_read(project_id) and (account_id=auth.uid() or account_id=public.studio_estimation_owner(project_id)));
alter policy personal_estimation_observations_read on public.studio_estimation_observations using(public.studio_can_read(project_id) and (account_id=auth.uid() or account_id=public.studio_estimation_owner(project_id)));
alter policy personal_estimation_parameters_read on public.studio_estimation_parameters using(public.studio_can_read(project_id) and (account_id=auth.uid() or account_id=public.studio_estimation_owner(project_id)));
alter policy personal_estimation_series_parameters_read on public.studio_estimation_series_parameters using(public.studio_can_read(project_id) and (account_id=auth.uid() or account_id=public.studio_estimation_owner(project_id)));
create policy shared_estimation_results_read on public.studio_estimation_result_chunks for select to authenticated using(public.studio_can_read(project_id) and account_id=public.studio_estimation_owner(project_id));

create function public._studio_estimation_result(account uuid, target_project text, series text, metadata jsonb) returns jsonb
language sql stable set search_path=pg_catalog,public,pg_temp as $$
  with sections as (
    select section,jsonb_agg(item.value order by chunk.position,item.position) as data
    from public.studio_estimation_result_chunks chunk cross join lateral jsonb_array_elements(chunk.data) with ordinality item(value,position)
    where account_id=account and project_id=target_project and series_id=series group by section
  ), arrays as (select coalesce(jsonb_object_agg(section,data),'{}'::jsonb) as data from sections)
  select case when metadata is null then null else metadata || jsonb_build_object(
    'snapshot',metadata->'snapshot' || jsonb_build_object('nodes',coalesce(data->'nodes','[]'::jsonb),'edges',coalesce(data->'edges','[]'::jsonb)),
    'comparisons',jsonb_build_array(metadata->'comparisons'->0 || jsonb_build_object('times',data->'times','baseline',data->'baseline','observations',coalesce(data->'observations','[]'::jsonb))
      || case when data ? 'fitted' then jsonb_build_object('fitted',data->'fitted') else '{}'::jsonb end
      || case when jsonb_typeof(metadata#>'{comparisons,0,trend}')='object' then jsonb_build_object('trend',metadata#>'{comparisons,0,trend}' || jsonb_build_object('times',data->'trendTimes','values',data->'trendValues')) else '{}'::jsonb end)
  ) end from arrays
$$;
revoke all on function public._studio_estimation_result(uuid,text,text,jsonb) from public,anon,authenticated;

create function public.studio_load_estimation_workspace_v3(target_project text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare account uuid:=public.studio_estimation_owner(target_project); workspace public.studio_estimation_workspaces;
begin
  if account is null then raise exception 'Project unavailable' using errcode='42501'; end if;
  select * into workspace from public.studio_estimation_workspaces where account_id=account and project_id=target_project;
  if not found then return null; end if;
  if workspace.scope_version=1 then
    return jsonb_build_object('revision',workspace.revision,'document',jsonb_build_object('format','kelger-estimation','version',1,'options',workspace.options,'lastFit',workspace.last_fit,
      'series',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'targetId',s.target_id,'measurement',s.measurement,'units',s.units,'weight',s.weight,'scale',s.scale,'rows',coalesce((select jsonb_agg(jsonb_build_object('time',o.time,'end',o.end_time,'value',o.value) order by o.position) from public.studio_estimation_observations o where o.account_id=account and o.project_id=target_project and o.series_id=s.id),'[]'::jsonb)) order by s.position) from public.studio_estimation_series s where s.account_id=account and s.project_id=target_project),'[]'::jsonb),
      'parameters',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'start',p.start_value,'min',p.min_value,'max',p.max_value) order by p.position) from public.studio_estimation_parameters p where p.account_id=account and p.project_id=target_project),'[]'::jsonb)));
  end if;
  return jsonb_build_object('revision',workspace.revision,'document',jsonb_build_object('format','kelger-estimation','version',2,'options',workspace.options-'selectedSeriesId','legacyLastFit',workspace.last_fit,
    'legacyParameters',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'start',p.start_value,'min',p.min_value,'max',p.max_value) order by p.position) from public.studio_estimation_parameters p where p.account_id=account and p.project_id=target_project),'[]'::jsonb),
    'series',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'targetId',s.target_id,'measurement',s.measurement,'units',s.units,'weight',s.weight,'scale',s.scale,'lastFit',s.last_fit,
      'result',public._studio_estimation_result(account,target_project,s.id,s.result_metadata),
      'rows',coalesce((select jsonb_agg(jsonb_build_object('time',o.time,'end',o.end_time,'value',o.value) order by o.position) from public.studio_estimation_observations o where o.account_id=account and o.project_id=target_project and o.series_id=s.id),'[]'::jsonb),
      'parameters',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'start',p.start_value,'min',p.min_value,'max',p.max_value) order by p.position) from public.studio_estimation_series_parameters p where p.account_id=account and p.project_id=target_project and p.series_id=s.id),'[]'::jsonb)) order by s.position) from public.studio_estimation_series s where s.account_id=account and s.project_id=target_project),'[]'::jsonb)));
end $$;

create function public.studio_save_estimation_workspace_v3(target_project text, expected_revision integer, save_id uuid, document jsonb) returns integer
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare account uuid; workspace public.studio_estimation_workspaces; item jsonb; row_data jsonb; parameter jsonb; field text; report jsonb; comparison jsonb; metadata jsonb;
begin
  if not public.studio_can_edit(target_project) then raise exception 'Project unavailable' using errcode='42501'; end if;
  select owner_id into account from public.studio_projects where id=target_project for update;
  if save_id is null or expected_revision is null or expected_revision<0 then raise exception 'Invalid estimation save'; end if;
  if document is null or document->>'format' is distinct from 'kelger-estimation' or document->>'version' is distinct from '2' or jsonb_typeof(document->'series') is distinct from 'array' or jsonb_typeof(document->'options') is distinct from 'object' or octet_length(document::text)>16777216 then raise exception 'Invalid estimation document (limit 16 MB)'; end if;
  if jsonb_array_length(document->'series')>100 then raise exception 'Estimation limits exceeded'; end if;
  foreach field in array array['maxEvaluations','parameterTolerance','errorTolerance'] loop
    if jsonb_typeof(document->'options'->field) is distinct from 'string' or length(document->'options'->>field)>100 then raise exception 'Invalid fitting settings'; end if;
  end loop;
  for item in select value from jsonb_array_elements(document->'series') loop
    foreach field in array array['id','targetId','measurement','units','weight','scale'] loop
      if jsonb_typeof(item->field) is distinct from 'string' or length(item->>field)>100 then raise exception 'Invalid estimation series'; end if;
    end loop;
    if jsonb_typeof(item->'rows') is distinct from 'array' or jsonb_typeof(item->'parameters') is distinct from 'array' or jsonb_array_length(item->'parameters')>30 then raise exception 'Invalid series rows or parameters'; end if;
    for row_data in select value from jsonb_array_elements(item->'rows') loop
      foreach field in array array['time','end','value'] loop
        if jsonb_typeof(row_data->field) is distinct from 'string' or length(row_data->>field)>100 then raise exception 'Invalid observation row'; end if;
      end loop;
    end loop;
    for parameter in select value from jsonb_array_elements(item->'parameters') loop
      foreach field in array array['id','start','min','max'] loop
        if jsonb_typeof(parameter->field) is distinct from 'string' or length(parameter->>field)>100 then raise exception 'Invalid estimation parameter'; end if;
      end loop;
    end loop;
    if nullif(item->'lastFit','null'::jsonb) is not null and (jsonb_typeof(item->'lastFit')<>'object' or octet_length((item->'lastFit')::text)>65536 or item->'lastFit'->>'seriesId' is distinct from item->>'id') then raise exception 'Fitted result belongs to another series'; end if;
    report:=nullif(item->'result','null'::jsonb);
    if report is not null then
      if jsonb_typeof(report->'comparisons') is distinct from 'array' or jsonb_array_length(report->'comparisons')<>1 or report#>>'{comparisons,0,id}' is distinct from item->>'id' or report#>>'{comparisons,0,target,id}' is distinct from item->>'targetId' then raise exception 'Invalid result series'; end if;
      comparison:=report->'comparisons'->0;
      foreach field in array array['times','baseline','observations'] loop
        if jsonb_typeof(comparison->field) is distinct from 'array' or jsonb_array_length(comparison->field)>50001 then raise exception 'Invalid result samples'; end if;
      end loop;
      foreach field in array array['nodes','edges'] loop
        if jsonb_typeof(report->'snapshot'->field) is distinct from 'array' or jsonb_array_length(report->'snapshot'->field)>50001 then raise exception 'Invalid result snapshot'; end if;
      end loop;
      if jsonb_array_length(comparison->'times')<>jsonb_array_length(comparison->'baseline') or (comparison ? 'fitted' and (jsonb_typeof(comparison->'fitted')<>'array' or jsonb_array_length(comparison->'fitted')<>jsonb_array_length(comparison->'times'))) then raise exception 'Invalid fitted samples'; end if;
    end if;
  end loop;
  if (select coalesce(sum(jsonb_array_length(value->'rows')),0) from jsonb_array_elements(document->'series'))>10000 then raise exception 'Observation limit exceeded'; end if;
  insert into public.studio_estimation_workspaces(account_id,project_id,options,scope_version) values(account,target_project,document->'options',2) on conflict do nothing;
  select * into workspace from public.studio_estimation_workspaces where account_id=account and project_id=target_project for update;
  if workspace.last_save_id=save_id then return workspace.revision; end if;
  if workspace.revision<>expected_revision then raise exception 'ESTIMATION_REVISION_CONFLICT: newer shared estimation exists'; end if;
  delete from public.studio_estimation_series where account_id=account and project_id=target_project;
  delete from public.studio_estimation_parameters where account_id=account and project_id=target_project;
  insert into public.studio_estimation_series(account_id,project_id,id,position,target_id,measurement,units,weight,scale,last_fit)
    select account,target_project,s.item->>'id',s.position::integer,s.item->>'targetId',s.item->>'measurement',s.item->>'units',s.item->>'weight',s.item->>'scale',nullif(s.item->'lastFit','null'::jsonb) from jsonb_array_elements(document->'series') with ordinality s(item,position);
  insert into public.studio_estimation_observations(account_id,project_id,series_id,position,time,end_time,value)
    select account,target_project,s.item->>'id',o.position::integer,o.item->>'time',o.item->>'end',o.item->>'value' from jsonb_array_elements(document->'series') s(item) cross join lateral jsonb_array_elements(s.item->'rows') with ordinality o(item,position);
  insert into public.studio_estimation_series_parameters(account_id,project_id,series_id,id,position,start_value,min_value,max_value)
    select account,target_project,s.item->>'id',p.item->>'id',p.position::integer,p.item->>'start',p.item->>'min',p.item->>'max' from jsonb_array_elements(document->'series') s(item) cross join lateral jsonb_array_elements(s.item->'parameters') with ordinality p(item,position);
  insert into public.studio_estimation_parameters(account_id,project_id,id,position,start_value,min_value,max_value)
    select account,target_project,p.item->>'id',p.position::integer,p.item->>'start',p.item->>'min',p.item->>'max' from jsonb_array_elements(coalesce(document->'legacyParameters','[]'::jsonb)) with ordinality p(item,position);
  for item in select value from jsonb_array_elements(document->'series') loop
    report:=nullif(item->'result','null'::jsonb);
    if report is null then continue; end if;
    comparison:=report->'comparisons'->0;
    metadata:=(report-'snapshot'-'comparisons') || jsonb_build_object('snapshot',(report->'snapshot')-'nodes'-'edges','comparisons',jsonb_build_array(comparison-'times'-'baseline'-'fitted'-'observations'-'trend' || case when jsonb_typeof(comparison->'trend')='object' then jsonb_build_object('trend',(comparison->'trend')-'times'-'values') else '{}'::jsonb end));
    update public.studio_estimation_series set result_metadata=metadata where account_id=account and project_id=target_project and id=item->>'id';
    insert into public.studio_estimation_result_chunks(account_id,project_id,series_id,section,position,data)
      select account,target_project,item->>'id',section.name,((entry.position-1)/128)::integer,jsonb_agg(entry.value order by entry.position)
      from (values ('nodes',report#>'{snapshot,nodes}'),('edges',report#>'{snapshot,edges}'),('times',comparison->'times'),('baseline',comparison->'baseline'),('fitted',comparison->'fitted'),('observations',comparison->'observations'),('trendTimes',comparison#>'{trend,times}'),('trendValues',comparison#>'{trend,values}')) section(name,items)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(section.items)='array' then section.items else '[]'::jsonb end) with ordinality entry(value,position)
      group by section.name,((entry.position-1)/128)::integer;
  end loop;
  update public.studio_estimation_workspaces set options=(document->'options')-'selectedSeriesId',last_fit=nullif(document->'legacyLastFit','null'::jsonb),scope_version=2,collaborative=true,revision=workspace.revision+1,last_save_id=save_id,updated_at=now() where account_id=account and project_id=target_project;
  return workspace.revision+1;
end $$;

create function public.studio_notify_estimation_change() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if new.collaborative and new.revision>0 then perform realtime.publish('studio:'||new.project_id,'estimation_changed',jsonb_build_object('projectId',new.project_id,'revision',new.revision)); end if;
  return new;
end $$;
revoke all on function public.studio_notify_estimation_change() from public,anon,authenticated;
create trigger estimation_workspace_notify after insert or update on public.studio_estimation_workspaces for each row execute function public.studio_notify_estimation_change();

alter function public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb) rename to _studio_save_personal_estimation_workspace_v2;
revoke all on function public._studio_save_personal_estimation_workspace_v2(text,integer,uuid,jsonb) from public,anon,authenticated;
create function public.studio_save_estimation_workspace_v2(target_project text, expected_revision integer, save_id uuid, document jsonb) returns integer language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if exists(select 1 from public.studio_estimation_workspaces where account_id=auth.uid() and project_id=target_project and collaborative) then raise exception 'Estimation is now shared. Reload this page before saving.'; end if;
  return public._studio_save_personal_estimation_workspace_v2(target_project,expected_revision,save_id,document);
end $$;

alter function public.studio_save_estimation_workspace(text,integer,uuid,jsonb) rename to _studio_save_personal_estimation_workspace_v1;
revoke all on function public._studio_save_personal_estimation_workspace_v1(text,integer,uuid,jsonb) from public,anon,authenticated;
create function public.studio_save_estimation_workspace(target_project text, expected_revision integer, save_id uuid, document jsonb) returns integer language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if exists(select 1 from public.studio_estimation_workspaces where account_id=auth.uid() and project_id=target_project and collaborative) then raise exception 'Estimation is now shared. Reload this page before saving.'; end if;
  return public._studio_save_personal_estimation_workspace_v1(target_project,expected_revision,save_id,document);
end $$;

alter function public.studio_apply_parameter_estimates(text,jsonb) rename to _studio_apply_parameter_estimates_model;
revoke all on function public._studio_apply_parameter_estimates_model(text,jsonb) from public,anon,authenticated;
create function public.studio_apply_parameter_estimates(project_id text, operation jsonb) returns integer language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare owner_account uuid; applied integer; shared_revision integer;
begin
  if not public.studio_can_edit(project_id) then raise exception 'Forbidden' using errcode='42501'; end if;
  select owner_id into owner_account from public.studio_projects where id=project_id for update;
  select server_revision into applied from public.studio_model_operations where operation_id=operation->>'id' and session_id=project_id;
  if applied is not null then return applied; end if;
  if operation ? 'expectedEstimationRevision' then
    select revision into shared_revision from public.studio_estimation_workspaces where account_id=owner_account and studio_estimation_workspaces.project_id=studio_apply_parameter_estimates.project_id;
    if shared_revision is distinct from (operation->>'expectedEstimationRevision')::integer then raise exception 'ESTIMATION_REVISION_CONFLICT: observed data, settings or results changed. Review the shared results before applying.'; end if;
  end if;
  return public._studio_apply_parameter_estimates_model(project_id,operation);
end $$;
revoke all on function public.studio_load_estimation_workspace_v3(text),public.studio_save_estimation_workspace_v3(text,integer,uuid,jsonb),public.studio_save_estimation_workspace(text,integer,uuid,jsonb),public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb),public.studio_apply_parameter_estimates(text,jsonb) from public,anon;
grant execute on function public.studio_load_estimation_workspace_v3(text),public.studio_save_estimation_workspace_v3(text,integer,uuid,jsonb),public.studio_save_estimation_workspace(text,integer,uuid,jsonb),public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb),public.studio_apply_parameter_estimates(text,jsonb) to authenticated;
