-- Keep ambiguous legacy drafts in the original normalised parameter rows.
-- They are recoverable metadata, never attached to the newly selected series.
create or replace function public.studio_load_estimation_workspace_v2(target_project text) returns jsonb
language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare workspace public.studio_estimation_workspaces;
begin
  if auth.uid() is null or not public.studio_can_read(target_project) then raise exception 'Project unavailable' using errcode='42501'; end if;
  select * into workspace from public.studio_estimation_workspaces where account_id=auth.uid() and project_id=target_project;
  if not found then return null; end if;
  if workspace.scope_version=1 then return public.studio_load_estimation_workspace(target_project); end if;
  return jsonb_build_object('revision',workspace.revision,'document',jsonb_build_object(
    'format','kelger-estimation','version',2,'options',workspace.options,'legacyLastFit',workspace.last_fit,
    'legacyParameters',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'start',p.start_value,'min',p.min_value,'max',p.max_value) order by p.position) from public.studio_estimation_parameters p where p.account_id=auth.uid() and p.project_id=target_project),'[]'::jsonb),
    'series',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'targetId',s.target_id,'measurement',s.measurement,'units',s.units,'weight',s.weight,'scale',s.scale,'lastFit',s.last_fit,
      'rows',coalesce((select jsonb_agg(jsonb_build_object('time',o.time,'end',o.end_time,'value',o.value) order by o.position) from public.studio_estimation_observations o where o.account_id=s.account_id and o.project_id=s.project_id and o.series_id=s.id),'[]'::jsonb),
      'parameters',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'start',p.start_value,'min',p.min_value,'max',p.max_value) order by p.position) from public.studio_estimation_series_parameters p where p.account_id=s.account_id and p.project_id=s.project_id and p.series_id=s.id),'[]'::jsonb)
    ) order by s.position) from public.studio_estimation_series s where s.account_id=auth.uid() and s.project_id=target_project),'[]'::jsonb)
  ));
end $$;

alter function public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb) rename to _studio_save_estimation_workspace_v2;
revoke all on function public._studio_save_estimation_workspace_v2(text,integer,uuid,jsonb) from public,anon,authenticated;
create function public.studio_save_estimation_workspace_v2(target_project text, expected_revision integer, save_id uuid, document jsonb) returns integer
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare account uuid:=auth.uid(); workspace public.studio_estimation_workspaces; next_revision integer; legacy jsonb:=coalesce(document->'legacyParameters','[]'::jsonb); item jsonb; field text;
begin
  if account is null or not public.studio_can_read(target_project) then raise exception 'Project unavailable' using errcode='42501'; end if;
  if jsonb_typeof(legacy) is distinct from 'array' or jsonb_array_length(legacy)>30 then raise exception 'Invalid legacy parameter drafts'; end if;
  for item in select value from jsonb_array_elements(legacy) loop
    foreach field in array array['id','start','min','max'] loop
      if jsonb_typeof(item->field) is distinct from 'string' or length(item->>field)>100 then raise exception 'Invalid legacy parameter drafts'; end if;
    end loop;
  end loop;
  -- Lock before replay checks: concurrent retries cannot rewrite recovery data.
  insert into public.studio_estimation_workspaces(account_id,project_id,options) values(account,target_project,coalesce(document->'options','{}'::jsonb)) on conflict do nothing;
  select * into workspace from public.studio_estimation_workspaces where account_id=account and project_id=target_project for update;
  if workspace.last_save_id=save_id then return workspace.revision; end if;
  next_revision := public._studio_save_estimation_workspace_v2(target_project,expected_revision,save_id,document);
  insert into public.studio_estimation_parameters(account_id,project_id,id,position,start_value,min_value,max_value)
    select account,target_project,parameters.item->>'id',parameters.position::integer,parameters.item->>'start',parameters.item->>'min',parameters.item->>'max'
    from jsonb_array_elements(legacy) with ordinality as parameters(item,position);
  return next_revision;
end $$;
revoke all on function public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb) from public,anon;
grant execute on function public.studio_save_estimation_workspace_v2(text,integer,uuid,jsonb) to authenticated;
