-- A causal arrow may end on a flow (an information link into the rate): its
-- `to_node_id` then holds the flow edge's id. The node foreign key is replaced
-- by a trigger that accepts either a node or a flow edge in the same project,
-- and arrows into a deleted flow are removed with it.
alter table public.studio_edges drop constraint if exists studio_edges_session_id_to_node_id_fkey;

create or replace function public.studio_edge_target_check() returns trigger language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare current_edge public.studio_edges;
begin
  -- Inspect the final row: imports can insert arrows before their target flows,
  -- and a row may have been updated or deleted again in the same transaction.
  select * into current_edge from public.studio_edges where session_id=new.session_id and id=new.id;
  if not found then return null; end if;
  if coalesce(current_edge.data->>'kind','') <> 'flow'
     and exists(select 1 from public.studio_edges e where e.session_id=current_edge.session_id and e.to_node_id=current_edge.id)
     and not exists(select 1 from public.studio_nodes n where n.session_id=current_edge.session_id and n.id=current_edge.id) then
    raise exception 'An arrow target must remain a flow' using errcode='23503';
  end if;
  if exists(select 1 from public.studio_nodes n where n.session_id=current_edge.session_id and n.id=current_edge.to_node_id) then return null; end if;
  if coalesce(current_edge.data->>'kind','') <> 'flow'
     and exists(select 1 from public.studio_edges e where e.session_id=current_edge.session_id and e.id=current_edge.to_node_id and e.data->>'kind'='flow') then return null; end if;
  raise exception 'Arrow % must end on a node or a flow in the same project', current_edge.id using errcode='23503';
end $$;
drop trigger if exists studio_edge_target_check on public.studio_edges;
create constraint trigger studio_edge_target_check after insert or update on public.studio_edges
  deferrable initially deferred
  for each row execute function public.studio_edge_target_check();

create or replace function public.studio_edge_cascade_delete() returns trigger language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
begin
  if old.data->>'kind'='flow' then delete from public.studio_edges where session_id=old.session_id and to_node_id=old.id; end if;
  return old;
end $$;
drop trigger if exists studio_edge_cascade_delete on public.studio_edges;
create trigger studio_edge_cascade_delete after delete on public.studio_edges
  for each row execute function public.studio_edge_cascade_delete();

-- Replaces the ON DELETE CASCADE behavior of the removed target-node FK.
create or replace function public.studio_node_target_cascade_delete() returns trigger language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
begin
  delete from public.studio_edges where session_id=old.session_id and to_node_id=old.id;
  return old;
end $$;
create trigger studio_node_target_cascade_delete after delete on public.studio_nodes
  for each row execute function public.studio_node_target_cascade_delete();

revoke all on function public.studio_edge_target_check() from public, anon, authenticated;
revoke all on function public.studio_edge_cascade_delete() from public, anon, authenticated;
revoke all on function public.studio_node_target_cascade_delete() from public, anon, authenticated;
