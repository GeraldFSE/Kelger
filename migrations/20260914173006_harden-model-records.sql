-- Optional equation/unit fields use null to clear across the JSON boundary.
create function public.studio_clean_entity() returns trigger language plpgsql
set search_path=pg_catalog,public,pg_temp as $$
begin new.data := jsonb_strip_nulls(new.data); return new; end $$;
revoke all on function public.studio_clean_entity() from public,anon,authenticated;
create trigger clean_node before insert or update on public.studio_nodes for each row execute function public.studio_clean_entity();
create trigger clean_edge before insert or update on public.studio_edges for each row execute function public.studio_clean_entity();
alter table public.studio_nodes add constraint node_required_fields check (
  (data ?& array['id','kind','label','x','y']) and jsonb_typeof(data->'label')='string'
);
alter table public.studio_edges add constraint edge_required_fields check (
  data ?& array['id','from','to']
);
revoke all on function public.studio_notify_change() from public,anon,authenticated;
create index studio_outcome_reviewer on public.studio_outcomes(scored_by);
create index studio_operation_actor on public.studio_model_operations(actor_id);
create index studio_research_condition_task on public.studio_research_events(condition,task_version,event_type);
