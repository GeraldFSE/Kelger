-- PROPOSED, NOT APPLIED. Retire the backend pieces of the removed AI guide.
--
-- The app no longer calls studio_assistance_status / studio_set_assistance,
-- subscribes to kelger:assistance, or records guide_request events (removed
-- in Nov 2026). This file lives outside migrations/ on purpose: review it,
-- then move it to migrations/<timestamp>_retire-ai-assistance.sql and apply
-- it to the live kelger project only after explicit approval.
--
-- Part A is reversible: it stops anyone calling or subscribing, keeps every
-- row, and leaves historical guide_request events readable for exports and
-- the admin activity counts.
--
-- Part B is destructive and is left commented out. Running it permanently
-- deletes the global-pause setting and its audit trail. Take a backup first.

-- Part A: disable (reversible) ------------------------------------------------

revoke execute on function public.studio_assistance_status() from authenticated;
revoke execute on function public.studio_set_assistance(boolean) from authenticated;

update realtime.channels set enabled = false where pattern = 'kelger:assistance';
drop policy if exists assistance_status_subscribe on realtime.channels;

-- Historical guide_request rows stay. The CHECK constraint on
-- studio_research_events.event_type and the studio_record_event validation
-- keep accepting 'guide_request' so existing rows and exports stay valid.

-- To undo Part A:
--   grant execute on function public.studio_assistance_status(), public.studio_set_assistance(boolean) to authenticated;
--   update realtime.channels set enabled = true where pattern = 'kelger:assistance';
--   create policy assistance_status_subscribe on realtime.channels for select to authenticated
--     using (pattern = 'kelger:assistance' and (select auth.uid()) is not null);

-- Part B: drop (destructive, irreversible without a backup) -------------------

-- drop function if exists public.studio_set_assistance(boolean);
-- drop function if exists public.studio_assistance_status();
-- delete from realtime.channels where pattern = 'kelger:assistance';
-- drop table if exists public.studio_assistance_audit;
-- drop table if exists public.studio_assistance_settings;
