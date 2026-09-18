-- JSON extraction must occur before subtracting protected keys.
CREATE OR REPLACE FUNCTION public.studio_apply_operation(project_id text, operation jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare p public.studio_projects; r integer; n jsonb; e jsonb; k text := operation->>'kind';
begin
 if not public.studio_can_edit(project_id) then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into p from public.studio_projects where id=project_id for update;
 select server_revision into r from public.studio_model_operations where operation_id=operation->>'id' and session_id=project_id;
 if r is not null then return r; end if;
 if (operation->>'schemaVersion')::integer is distinct from 1 or operation->>'sessionId' is distinct from project_id then raise exception 'Invalid operation'; end if;
 if (operation->>'baseRevision')::integer is distinct from p.revision then raise exception 'REVISION_CONFLICT'; end if;
 if k='import_snapshot' then
   if jsonb_array_length(operation->'snapshot'->'nodes')>500 or jsonb_array_length(operation->'snapshot'->'edges')>1000 then raise exception 'Model too large'; end if;
   delete from public.studio_edges where session_id=project_id;
   delete from public.studio_nodes where session_id=project_id;
   for n in select value from jsonb_array_elements(operation->'snapshot'->'nodes') loop
     insert into public.studio_nodes values(project_id,n->>'id',n);
   end loop;
   for e in select value from jsonb_array_elements(operation->'snapshot'->'edges') loop
     insert into public.studio_edges values(project_id,e->>'id',e->>'from',e->>'to',e);
   end loop;
   update public.studio_projects set title=operation->'snapshot'->>'title' where id=project_id;
 elsif k='add_node' then
   n:=operation->'node'; insert into public.studio_nodes values(project_id,n->>'id',n);
 elsif k='add_edge' then
   e:=operation->'edge'; insert into public.studio_edges values(project_id,e->>'id',e->>'from',e->>'to',e);
 elsif k='update_node' then
   update public.studio_nodes set data=data || ((operation->'nodePatch') - 'id' - 'kind' - 'x' - 'y') where session_id=project_id and id=operation->>'nodeId';
 elsif k='update_edge' then
   update public.studio_edges set data=data || ((operation->'edgePatch') - 'id' - 'from' - 'to') where session_id=project_id and id=operation->>'edgeId';
 elsif k='move_node' then
   update public.studio_nodes set data=data || (operation->'position') where session_id=project_id and id=operation->>'nodeId';
 elsif k in ('move_nodes','format_nodes') then
   for n in select value from jsonb_array_elements(operation->'nodePositions') loop
     update public.studio_nodes set data=data || (n->'position') where session_id=project_id and id=n->>'nodeId';
   end loop;
 elsif k='delete_nodes' then
   delete from public.studio_nodes where session_id=project_id and id in(select jsonb_array_elements_text(operation->'nodeIds'));
 elsif k='delete_edges' then
   delete from public.studio_edges where session_id=project_id and id in(select jsonb_array_elements_text(operation->'edgeIds'));
 elsif k='update_title' then
   update public.studio_projects set title=operation->>'title' where id=project_id;
 else raise exception 'Unknown operation'; end if;
 if (select count(*) from public.studio_nodes where session_id=project_id)>500 or (select count(*) from public.studio_edges where session_id=project_id)>1000 then raise exception 'Model too large'; end if;
 r:=p.revision+1;
 update public.studio_projects set revision=r,updated_at=now() where id=project_id;
 insert into public.studio_model_operations values(operation->>'id',project_id,auth.uid(),r,k,1,operation,now());
 if p.research_consent then
   insert into public.studio_research_events(id,session_id,condition,task_version,event_type,model_revision)
   values(operation->>'id',project_id,p.condition,p.task_version,'model_change',r);
 end if;
 if r % 50 = 0 or k='import_snapshot' then
   insert into public.studio_snapshots values(project_id,r,public.studio_load_project(project_id),now());
 end if;
 return r;
end $function$;
