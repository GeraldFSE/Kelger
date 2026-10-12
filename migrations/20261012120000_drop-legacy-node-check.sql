-- On a fresh database the original unnamed node check is auto-named
-- `studio_nodes_check`, so `20261010120000_shadow-variables.sql` (which drops
-- `studio_nodes_data_check`) left it in place and it still rejects 'shadow'
-- nodes. `studio_nodes_data_check` is a strict superset, so drop the legacy
-- check whenever the replacement exists. No-op where it is already gone.
do $$
begin
  if exists (select 1 from pg_constraint where conrelid = 'public.studio_nodes'::regclass and conname = 'studio_nodes_data_check') then
    alter table public.studio_nodes drop constraint if exists studio_nodes_check;
  end if;
end $$;
