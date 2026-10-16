-- Additive RPC: fit application is atomic, idempotent, and never rebased.
create or replace function public.studio_apply_parameter_estimates(project_id text, operation jsonb)
returns integer language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare p public.studio_projects; r integer; item record; node_data jsonb; number_value double precision;
begin
  if not public.studio_can_edit(project_id) then raise exception 'Forbidden' using errcode='42501'; end if;
  select * into p from public.studio_projects where id=project_id for update;
  select server_revision into r from public.studio_model_operations where operation_id=operation->>'id' and session_id=project_id;
  if r is not null then return r; end if;
  if p.id is null or operation->>'kind' is distinct from 'estimate_parameters'
    or (operation->>'schemaVersion')::integer is distinct from 1
    or operation->>'sessionId' is distinct from project_id
    or coalesce(operation->>'id','')='' then raise exception 'Invalid operation'; end if;
  if (operation->>'baseRevision')::integer is distinct from p.revision then raise exception 'REVISION_CONFLICT'; end if;
  if operation->'expectedModelSettings' is distinct from p.model_settings then raise exception 'REVISION_CONFLICT: time settings changed'; end if;
  if jsonb_typeof(operation->'parameterValues') is distinct from 'object' then raise exception 'Invalid parameters'; end if;
  if (select count(*) from jsonb_object_keys(operation->'parameterValues')) not between 1 and 30 then raise exception 'Invalid parameter count'; end if;
  for item in select * from jsonb_each(operation->'parameterValues') loop
    select data into node_data from public.studio_nodes where session_id=project_id and id=item.key;
    if node_data is null or node_data->>'kind' is distinct from 'variable'
      or coalesce(nullif(btrim(node_data->>'equation'),''),replace(node_data->>'value',',',''),'') !~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?\s*$'
      or jsonb_typeof(item.value) is distinct from 'number' then raise exception 'Invalid parameter'; end if;
    number_value := (item.value #>> '{}')::double precision;
    if number_value in ('Infinity'::double precision,'-Infinity'::double precision,'NaN'::double precision) then raise exception 'Nonfinite parameter'; end if;
    update public.studio_nodes set data=data || jsonb_build_object('equation',item.value #>> '{}','value',item.value #>> '{}') where session_id=project_id and id=item.key;
  end loop;
  r:=p.revision+1;
  update public.studio_projects set revision=r,updated_at=now() where id=project_id;
  insert into public.studio_model_operations values(operation->>'id',project_id,auth.uid(),r,'estimate_parameters',1,operation,now());
  if p.research_consent then
    insert into public.studio_research_events(id,session_id,condition,task_version,event_type,model_revision)
    values(operation->>'id',project_id,p.condition,p.task_version,'model_change',r);
  end if;
  if r % 50=0 then insert into public.studio_snapshots values(project_id,r,public.studio_load_project(project_id),now()); end if;
  return r;
end $$;
revoke all on function public.studio_apply_parameter_estimates(text,jsonb) from public;
grant execute on function public.studio_apply_parameter_estimates(text,jsonb) to authenticated;
