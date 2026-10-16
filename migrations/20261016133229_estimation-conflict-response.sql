-- 40001 is reserved for transaction retries by the API gateway. Surface a
-- workspace conflict as an ordinary application exception, like model conflicts.
alter function public.studio_save_estimation_workspace(text,integer,uuid,jsonb) rename to _studio_save_estimation_workspace_v1;
revoke all on function public._studio_save_estimation_workspace_v1(text,integer,uuid,jsonb) from public,anon,authenticated;
create function public.studio_save_estimation_workspace(target_project text, expected_revision integer, save_id uuid, document jsonb) returns integer
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  return public._studio_save_estimation_workspace_v1(target_project,expected_revision,save_id,document);
exception when serialization_failure then
  raise exception 'ESTIMATION_REVISION_CONFLICT: newer estimation work exists. Export this setup before loading the saved cloud setup.';
end $$;
revoke all on function public.studio_save_estimation_workspace(text,integer,uuid,jsonb) from public,anon;
grant execute on function public.studio_save_estimation_workspace(text,integer,uuid,jsonb) to authenticated;
