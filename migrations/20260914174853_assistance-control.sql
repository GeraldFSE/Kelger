-- Operational kill switch; does not change study assignments or model access.
create table public.studio_assistance_settings (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default true,
 updated_at timestamptz not null default now(),
 updated_by uuid references auth.users(id)
);
insert into public.studio_assistance_settings(singleton,enabled) values(true,true);
alter table public.studio_assistance_settings enable row level security;
revoke all on public.studio_assistance_settings from anon,authenticated;
grant select on public.studio_assistance_settings to authenticated;
create policy assistance_settings_admin on public.studio_assistance_settings for select to authenticated using((select public.studio_is_admin()));

create table public.studio_assistance_audit (
 id bigint generated always as identity primary key,
 enabled boolean not null,
 changed_by uuid not null references auth.users(id),
 occurred_at timestamptz not null default now()
);
create index assistance_audit_actor on public.studio_assistance_audit(changed_by);
alter table public.studio_assistance_audit enable row level security;
revoke all on public.studio_assistance_audit from anon,authenticated;
grant select on public.studio_assistance_audit to authenticated;
create policy assistance_audit_admin on public.studio_assistance_audit for select to authenticated using((select public.studio_is_admin()));

-- Safe projection: participants see availability, never admin identity.
create function public.studio_assistance_status() returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select jsonb_build_object('enabled',enabled,'updatedAt',updated_at) into result from public.studio_assistance_settings where singleton;
 if result is null then raise exception 'Assistance status unavailable'; end if;
 return result;
end $$;

create function public.studio_set_assistance(next_enabled boolean) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare previous boolean;
begin
 if not public.studio_is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
 if next_enabled is null then raise exception 'Enabled must be true or false'; end if;
 select enabled into previous from public.studio_assistance_settings where singleton for update;
 if not found then raise exception 'Assistance status unavailable'; end if;
 if previous is distinct from next_enabled then
   update public.studio_assistance_settings set enabled=next_enabled,updated_at=now(),updated_by=auth.uid() where singleton;
   insert into public.studio_assistance_audit(enabled,changed_by) values(next_enabled,auth.uid());
   perform realtime.publish('nodal:assistance','assistance_changed',jsonb_build_object('changed',true));
 end if;
 return public.studio_assistance_status();
end $$;
revoke all on function public.studio_assistance_status() from public,anon;
revoke all on function public.studio_set_assistance(boolean) from public,anon;
grant execute on function public.studio_assistance_status(),public.studio_set_assistance(boolean) to authenticated;

insert into realtime.channels(pattern,description,enabled) values('nodal:assistance','Global assistant availability',true);
create policy assistance_status_subscribe on realtime.channels for select to authenticated
using(pattern='nodal:assistance' and (select auth.uid()) is not null);
-- No participant publish policy: only the checked setter emits invalidations.
