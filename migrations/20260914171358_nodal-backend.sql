-- Fresh Nodal backend. All privilege changes are additive to app-owned objects.
create table public.studio_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_admin boolean not null default false
);
alter table public.studio_profiles enable row level security;
revoke all on public.studio_profiles from anon, authenticated;
grant select on public.studio_profiles to authenticated;
create policy profile_self on public.studio_profiles for select to authenticated using (user_id = (select auth.uid()));

create function public.studio_identity() returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare u auth.users; allowed boolean;
begin
  select * into u from auth.users where id = auth.uid();
  if u.id is null then raise exception 'Authentication required' using errcode='42501'; end if;
  allowed := lower(u.email) = 'tkl48leon@gmail.com' and u.email_verified;
  insert into public.studio_profiles(user_id,is_admin) values(u.id,allowed)
  on conflict(user_id) do update set is_admin=excluded.is_admin;
  return jsonb_build_object('user_id',u.id,'is_admin',allowed);
end $$;
create function public.studio_is_admin() returns boolean language sql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
  select exists(select 1 from public.studio_profiles p join auth.users u on u.id=p.user_id
    where p.user_id=auth.uid() and p.is_admin and u.email_verified and lower(u.email)='tkl48leon@gmail.com');
$$;

create table public.studio_projects (
  id text primary key check(length(id) between 1 and 100 and id ~ '^[a-zA-Z0-9_-]+$'),
  owner_id uuid not null references auth.users(id),
  title text not null check(length(title) between 1 and 160),
  privacy text not null default 'private' check(privacy in ('private','shared')),
  condition text not null default 'no_ai' check(condition in ('no_ai','external_ai','integrated_ai')),
  task_version text not null default 'inventory-v1' check(length(task_version) between 1 and 100),
  research_consent boolean not null default false,
  consent_at timestamptz,
  revision integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index studio_project_owner on public.studio_projects(owner_id,updated_at desc,id);
create index studio_project_condition on public.studio_projects(condition,task_version);
create function public.studio_can_read(project text) returns boolean language sql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
 select auth.uid() is not null and exists(select 1 from public.studio_projects p where p.id=project and
 (p.owner_id=auth.uid() or p.privacy='shared' or public.studio_is_admin()));
$$;
create function public.studio_can_edit(project text) returns boolean language sql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
 select auth.uid() is not null and exists(select 1 from public.studio_projects p where p.id=project and
 (p.owner_id=auth.uid() or p.privacy='shared'));
$$;
alter table public.studio_projects enable row level security;
revoke all on public.studio_projects from anon,authenticated;
grant select on public.studio_projects to authenticated;
create policy project_read on public.studio_projects for select to authenticated using(public.studio_can_read(id));

-- One bounded JSON document per entity, never a whole-graph hot-path row.
create table public.studio_nodes (
 session_id text not null references public.studio_projects(id) on delete cascade,
 id text not null check(length(id) between 1 and 160),
 data jsonb not null check(jsonb_typeof(data)='object' and pg_column_size(data)<16384
 and data->>'id'=id and data->>'kind' in ('stock','variable','flow','cloud','loop')
 and jsonb_typeof(data->'x')='number' and jsonb_typeof(data->'y')='number'),
 primary key(session_id,id)
);
create table public.studio_edges (
 session_id text not null references public.studio_projects(id) on delete cascade,
 id text not null check(length(id) between 1 and 160),
 from_node_id text not null, to_node_id text not null,
 data jsonb not null check(jsonb_typeof(data)='object' and pg_column_size(data)<16384 and data->>'id'=id
 and data->>'from'=from_node_id and data->>'to'=to_node_id),
 primary key(session_id,id), unique(session_id,from_node_id,to_node_id),
 foreign key(session_id,from_node_id) references public.studio_nodes(session_id,id) on delete cascade,
 foreign key(session_id,to_node_id) references public.studio_nodes(session_id,id) on delete cascade,
 check(from_node_id<>to_node_id)
);
create index studio_edge_target on public.studio_edges(session_id,to_node_id);
create table public.studio_model_operations (
 operation_id text primary key, session_id text not null references public.studio_projects(id) on delete cascade,
 actor_id uuid not null references auth.users(id), server_revision integer not null,
 operation_type text not null, schema_version integer not null default 1,
 payload jsonb not null check(pg_column_size(payload)<4000000), occurred_at timestamptz not null default now(),
 unique(session_id,server_revision)
);
create table public.studio_snapshots (
 session_id text not null references public.studio_projects(id) on delete cascade,
 revision integer not null, snapshot jsonb not null, created_at timestamptz not null default now(), primary key(session_id,revision)
);
do $$ declare t text; begin
 foreach t in array array['studio_nodes','studio_edges','studio_model_operations','studio_snapshots'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy read_project on public.%I for select to authenticated using(public.studio_can_read(session_id))',t);
 end loop;
end $$;

create function public.studio_create_project(project_id text, project_title text) returns text language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 insert into public.studio_projects(id,owner_id,title) values(project_id,auth.uid(),project_title);
 return project_id;
end $$;
create function public.studio_load_project(project_id text) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare result jsonb;
begin
 if not public.studio_can_read(project_id) then raise exception 'Project unavailable' using errcode='42501'; end if;
 select jsonb_build_object('sessionId',p.id,'title',p.title,'revision',p.revision,'updatedAt',p.updated_at,
 'privacy',p.privacy,'condition',p.condition,'taskVersion',p.task_version,'researchConsent',p.research_consent,
 'isOwner',p.owner_id=auth.uid(),'canEdit',public.studio_can_edit(p.id),
 'nodes',coalesce((select jsonb_agg(data order by id) from public.studio_nodes where session_id=project_id),'[]'::jsonb),
 'edges',coalesce((select jsonb_agg(data order by id) from public.studio_edges where session_id=project_id),'[]'::jsonb))
 into result from public.studio_projects p where id=project_id;
 return result;
end $$;

create table public.studio_research_events (
 id text primary key, session_id text not null references public.studio_projects(id) on delete cascade,
 condition text not null, task_version text not null, event_type text not null check(event_type in ('model_change','simulation','guide_request')),
 model_revision integer not null, error_count integer check(error_count between 0 and 10000),
 occurred_at timestamptz not null default now()
);
create index studio_events_project on public.studio_research_events(session_id,occurred_at);
create index studio_events_group on public.studio_research_events(condition,task_version,event_type);
create table public.studio_outcomes (
 session_id text primary key references public.studio_projects(id) on delete cascade,
 pre_score numeric check(pre_score between 0 and 100), post_score numeric check(post_score between 0 and 100),
 model_score numeric check(model_score between 0 and 100), sensitivity_score numeric check(sensitivity_score between 0 and 100),
 delay_score numeric check(delay_score between 0 and 100), duration_minutes numeric check(duration_minutes between 0 and 10000),
 completed boolean not null default false, scored_by uuid not null references auth.users(id), updated_at timestamptz not null default now()
);
do $$ declare t text; begin
 foreach t in array array['studio_research_events','studio_outcomes'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy admin_read on public.%I for select to authenticated using((select public.studio_is_admin()))',t);
 end loop;
end $$;

create function public.studio_record_event(event_id text, project_id text, kind text, errors integer default null) returns void language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
begin
 if not public.studio_can_edit(project_id) then raise exception 'Forbidden' using errcode='42501'; end if;
 if kind not in ('simulation','guide_request') then raise exception 'Unsupported event'; end if;
 insert into public.studio_research_events(id,session_id,condition,task_version,event_type,model_revision,error_count)
 select event_id,id,condition,task_version,kind,revision,errors from public.studio_projects where id=project_id and research_consent
 on conflict(id) do nothing;
end $$;

create function public.studio_apply_operation(project_id text, operation jsonb) returns integer language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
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
   update public.studio_nodes set data=data || (operation->'nodePatch' - 'id' - 'kind' - 'x' - 'y') where session_id=project_id and id=operation->>'nodeId';
 elsif k='update_edge' then
   update public.studio_edges set data=data || (operation->'edgePatch' - 'id' - 'from' - 'to') where session_id=project_id and id=operation->>'edgeId';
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
end $$;

create function public.studio_configure_project(project_id text, settings jsonb) returns void language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare p public.studio_projects;
begin
 select * into p from public.studio_projects where id=project_id for update;
 if p.id is null or auth.uid() is null then raise exception 'Forbidden' using errcode='42501'; end if;
 if settings ? 'condition' or settings ? 'task_version' then
   if not public.studio_is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
   if exists(select 1 from public.studio_research_events where session_id=project_id) or exists(select 1 from public.studio_outcomes where session_id=project_id) then raise exception 'Assignment is locked once study data exists'; end if;
   update public.studio_projects set condition=coalesce(settings->>'condition',condition),task_version=coalesce(settings->>'task_version',task_version),updated_at=now() where id=project_id;
 end if;
 if settings ? 'privacy' or settings ? 'research_consent' then
   if p.owner_id<>auth.uid() then raise exception 'Owner required' using errcode='42501'; end if;
   update public.studio_projects set privacy=coalesce(settings->>'privacy',privacy),research_consent=coalesce((settings->>'research_consent')::boolean,research_consent),
   consent_at=case when settings->>'research_consent'='true' then now() else consent_at end,updated_at=now() where id=project_id;
 end if;
end $$;
create function public.studio_score_project(project_id text, scores jsonb) returns void language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
begin
 if not public.studio_is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
 if not exists(select 1 from public.studio_projects where id=project_id and research_consent) then raise exception 'Participant consent required'; end if;
 insert into public.studio_outcomes(session_id,pre_score,post_score,model_score,sensitivity_score,delay_score,duration_minutes,completed,scored_by)
 values(project_id,(scores->>'pre_score')::numeric,(scores->>'post_score')::numeric,(scores->>'model_score')::numeric,(scores->>'sensitivity_score')::numeric,(scores->>'delay_score')::numeric,(scores->>'duration_minutes')::numeric,coalesce((scores->>'completed')::boolean,false),auth.uid())
 on conflict(session_id) do update set pre_score=excluded.pre_score,post_score=excluded.post_score,model_score=excluded.model_score,sensitivity_score=excluded.sensitivity_score,delay_score=excluded.delay_score,duration_minutes=excluded.duration_minutes,completed=excluded.completed,scored_by=auth.uid(),updated_at=now();
end $$;

-- No browser can set roles, forge assignments, or write server revisions directly.
do $$ declare f record; begin
 for f in select oid::regprocedure as signature from pg_proc where pronamespace='public'::regnamespace and proname like 'studio_%' loop
 execute format('revoke all on function %s from public, anon',f.signature);
 execute format('grant execute on function %s to authenticated',f.signature);
 end loop;
end $$;

insert into realtime.channels(pattern,description,enabled) values('nodal:admin','Private study dashboard refresh',true),('studio:%','Authorised project collaboration',true);
alter table realtime.channels enable row level security;
alter table realtime.messages enable row level security;
create policy nodal_admin_subscribe on realtime.channels for select to authenticated using(pattern='nodal:admin' and (select public.studio_is_admin()));
create policy nodal_project_subscribe on realtime.channels for select to authenticated using(pattern='studio:%' and public.studio_can_read(split_part(realtime.channel_name(),':',2)));
create policy nodal_presence_publish on realtime.messages for insert to authenticated with check(channel_name like 'studio:%' and public.studio_can_read(split_part(channel_name,':',2)));
create function public.studio_notify_change() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 perform realtime.publish('nodal:admin','study_changed',jsonb_build_object('changed',true));
 if tg_table_name='studio_projects' then
   perform realtime.publish('studio:'||new.id,'project_changed',jsonb_build_object('projectId',new.id,'revision',new.revision));
 end if;
 return new;
end $$;
create trigger project_notify after insert or update on public.studio_projects for each row execute function public.studio_notify_change();
create trigger outcome_notify after insert or update on public.studio_outcomes for each row execute function public.studio_notify_change();
create trigger event_notify after insert on public.studio_research_events for each row execute function public.studio_notify_change();

create function public.studio_compare_groups(task text default null) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare result jsonb;
begin
 if not public.studio_is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
 select coalesce(jsonb_agg(to_jsonb(summary)),'[]'::jsonb) into result from (
 select c.condition,
 count(p.id) as projects, count(distinct p.owner_id) as owners,
 count(p.id) filter(where p.research_consent) as consented,
 count(o.session_id) filter(where o.completed) as completed,
 count(o.pre_score) as pre_n, avg(o.pre_score) as pre_mean,
 count(o.post_score) as post_n, avg(o.post_score) as post_mean,
 count(o.session_id) filter(where o.pre_score is not null and o.post_score is not null) as paired_n,
 avg(o.post_score-o.pre_score) as gain_mean,
 count(o.model_score) as model_n, avg(o.model_score) as model_mean,
 count(o.sensitivity_score) as sensitivity_n,avg(o.sensitivity_score) as sensitivity_mean,
 count(o.delay_score) as delay_n,avg(o.delay_score) as delay_mean,
 count(o.duration_minutes) as duration_n,avg(o.duration_minutes) as duration_mean,
 (select count(*) from public.studio_research_events e where e.condition=c.condition and (task is null or e.task_version=task) and e.event_type='simulation') as simulation_runs,
 (select count(*) from public.studio_research_events e where e.condition=c.condition and (task is null or e.task_version=task) and e.event_type='simulation' and e.error_count>0) as failed_runs,
 (select count(*) from public.studio_research_events e where e.condition=c.condition and (task is null or e.task_version=task) and e.event_type='guide_request') as guide_requests,
 (select count(*) from public.studio_research_events e where e.condition=c.condition and (task is null or e.task_version=task) and e.event_type='model_change') as model_changes
 from (values('no_ai'),('external_ai'),('integrated_ai')) c(condition)
 left join public.studio_projects p on p.condition=c.condition and (task is null or p.task_version=task)
 left join public.studio_outcomes o on o.session_id=p.id and p.research_consent
 group by c.condition
 ) summary;
 return result;
end $$;
revoke all on function public.studio_compare_groups(text) from public,anon;
grant execute on function public.studio_compare_groups(text) to authenticated;
