-- Retire the backend pieces of the removed AI guide (approved 2026-11-13).
--
-- The app no longer calls studio_assistance_status / studio_set_assistance,
-- subscribes to kelger:assistance, or records guide_request events. This
-- migration stops anyone calling or subscribing. It is reversible and keeps
-- every row: the studio_assistance_* tables and historical guide_request
-- research events stay readable for exports and the admin activity counts.

revoke execute on function public.studio_assistance_status() from authenticated;
revoke execute on function public.studio_set_assistance(boolean) from authenticated;

update realtime.channels set enabled = false where pattern = 'kelger:assistance';
drop policy if exists assistance_status_subscribe on realtime.channels;

-- The CHECK constraint on studio_research_events.event_type and the
-- studio_record_event validation keep accepting 'guide_request' so existing
-- rows and exports stay valid.

-- To undo:
--   grant execute on function public.studio_assistance_status(), public.studio_set_assistance(boolean) to authenticated;
--   update realtime.channels set enabled = true where pattern = 'kelger:assistance';
--   create policy assistance_status_subscribe on realtime.channels for select to authenticated
--     using (pattern = 'kelger:assistance' and (select auth.uid()) is not null);

-- Not applied (destructive; needs separate approval and a backup):
--   drop function if exists public.studio_set_assistance(boolean);
--   drop function if exists public.studio_assistance_status();
--   delete from realtime.channels where pattern = 'kelger:assistance';
--   drop table if exists public.studio_assistance_audit;
--   drop table if exists public.studio_assistance_settings;
