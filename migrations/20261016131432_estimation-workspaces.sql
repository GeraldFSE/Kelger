-- Personal estimation workspaces are separate from collaborative model elements.
-- Repeated series, observations and parameter drafts use bounded, normalised rows.
create table public.studio_estimation_workspaces (
  account_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null references public.studio_projects(id) on delete cascade,
  revision integer not null default 0 check (revision >= 0),
  last_save_id uuid,
  options jsonb not null,
  last_fit jsonb check (last_fit is null or (jsonb_typeof(last_fit)='object' and octet_length(last_fit::text)<=65536)),
  updated_at timestamptz not null default now(),
  primary key (account_id,project_id)
);
create index studio_estimation_project on public.studio_estimation_workspaces(project_id);
create table public.studio_estimation_series (
  account_id uuid not null, project_id text not null,
  id text not null check(length(id) between 1 and 100), position integer not null,
  target_id text not null check(length(target_id)<=100),
  measurement text not null check(measurement in ('point','rate','total','average')),
  units text not null, weight text not null, scale text not null,
  primary key(account_id,project_id,id),
  foreign key(account_id,project_id) references public.studio_estimation_workspaces on delete cascade
);
create table public.studio_estimation_observations (
  account_id uuid not null, project_id text not null, series_id text not null,
  position integer not null, time text not null, end_time text not null, value text not null,
  primary key(account_id,project_id,series_id,position),
  foreign key(account_id,project_id,series_id) references public.studio_estimation_series on delete cascade
);
create table public.studio_estimation_parameters (
  account_id uuid not null, project_id text not null,
  id text not null check(length(id) between 1 and 100), position integer not null,
  start_value text not null, min_value text not null, max_value text not null,
  primary key(account_id,project_id,id),
  foreign key(account_id,project_id) references public.studio_estimation_workspaces on delete cascade
);

alter table public.studio_estimation_workspaces enable row level security;
alter table public.studio_estimation_series enable row level security;
alter table public.studio_estimation_observations enable row level security;
alter table public.studio_estimation_parameters enable row level security;
revoke all on public.studio_estimation_workspaces, public.studio_estimation_series, public.studio_estimation_observations, public.studio_estimation_parameters from public,anon,authenticated;
grant select on public.studio_estimation_workspaces, public.studio_estimation_series, public.studio_estimation_observations, public.studio_estimation_parameters to authenticated;
create policy personal_estimation_read on public.studio_estimation_workspaces for select to authenticated using(account_id=(select auth.uid()) and public.studio_can_read(project_id));
create policy personal_estimation_series_read on public.studio_estimation_series for select to authenticated using(account_id=(select auth.uid()) and public.studio_can_read(project_id));
create policy personal_estimation_observations_read on public.studio_estimation_observations for select to authenticated using(account_id=(select auth.uid()) and public.studio_can_read(project_id));
create policy personal_estimation_parameters_read on public.studio_estimation_parameters for select to authenticated using(account_id=(select auth.uid()) and public.studio_can_read(project_id));

create function public.studio_load_estimation_workspace(target_project text) returns jsonb
language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare workspace public.studio_estimation_workspaces;
begin
  if auth.uid() is null or not public.studio_can_read(target_project) then raise exception 'Project unavailable' using errcode='42501'; end if;
  select * into workspace from public.studio_estimation_workspaces where account_id=auth.uid() and project_id=target_project;
  if not found then return null; end if;
  return jsonb_build_object('revision',workspace.revision,'document',jsonb_build_object(
    'format','kelger-estimation','version',1,'options',workspace.options,'lastFit',workspace.last_fit,
    'series',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'targetId',s.target_id,'measurement',s.measurement,'units',s.units,'weight',s.weight,'scale',s.scale,
      'rows',coalesce((select jsonb_agg(jsonb_build_object('time',o.time,'end',o.end_time,'value',o.value) order by o.position) from public.studio_estimation_observations o where o.account_id=s.account_id and o.project_id=s.project_id and o.series_id=s.id),'[]'::jsonb)) order by s.position)
      from public.studio_estimation_series s where s.account_id=auth.uid() and s.project_id=target_project),'[]'::jsonb),
    'parameters',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'start',p.start_value,'min',p.min_value,'max',p.max_value) order by p.position)
      from public.studio_estimation_parameters p where p.account_id=auth.uid() and p.project_id=target_project),'[]'::jsonb)
  ));
end $$;

create function public.studio_save_estimation_workspace(target_project text, expected_revision integer, save_id uuid, document jsonb) returns integer
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare account uuid:=auth.uid(); workspace public.studio_estimation_workspaces; item jsonb; row_data jsonb; field text;
begin
  if account is null or not public.studio_can_read(target_project) then raise exception 'Project unavailable' using errcode='42501'; end if;
  if save_id is null or expected_revision is null or expected_revision<0 then raise exception 'Invalid estimation save'; end if;
  if document is null or jsonb_typeof(document)<>'object' or document->>'format' is distinct from 'kelger-estimation' or document->>'version' is distinct from '1'
    or jsonb_typeof(document->'series') is distinct from 'array' or jsonb_typeof(document->'parameters') is distinct from 'array'
    or jsonb_typeof(document->'options') is distinct from 'object' or octet_length(document::text)>2000000 then raise exception 'Invalid estimation document'; end if;
  if jsonb_array_length(document->'series')>100 or jsonb_array_length(document->'parameters')>30 then raise exception 'Estimation limits exceeded'; end if;
  foreach field in array array['maxEvaluations','parameterTolerance','errorTolerance'] loop
    if jsonb_typeof(document->'options'->field) is distinct from 'string' or length(document->'options'->>field)>100 then raise exception 'Invalid estimation options'; end if;
  end loop;
  for item in select value from jsonb_array_elements(document->'series') loop
    foreach field in array array['id','targetId','measurement','units','weight','scale'] loop
      if jsonb_typeof(item->field) is distinct from 'string' or length(item->>field)>100 then raise exception 'Invalid estimation series'; end if;
    end loop;
    if jsonb_typeof(item->'rows') is distinct from 'array' then raise exception 'Invalid observation rows'; end if;
    for row_data in select value from jsonb_array_elements(item->'rows') loop
      foreach field in array array['time','end','value'] loop
        if jsonb_typeof(row_data->field) is distinct from 'string' or length(row_data->>field)>100 then raise exception 'Invalid observation row'; end if;
      end loop;
    end loop;
  end loop;
  if (select coalesce(sum(jsonb_array_length(value->'rows')),0) from jsonb_array_elements(document->'series'))>10000 then raise exception 'Observation limit exceeded'; end if;
  for item in select value from jsonb_array_elements(document->'parameters') loop
    foreach field in array array['id','start','min','max'] loop
      if jsonb_typeof(item->field) is distinct from 'string' or length(item->>field)>100 then raise exception 'Invalid estimation parameter'; end if;
    end loop;
  end loop;
  insert into public.studio_estimation_workspaces(account_id,project_id,options) values(account,target_project,document->'options') on conflict do nothing;
  select * into workspace from public.studio_estimation_workspaces where account_id=account and project_id=target_project for update;
  if workspace.last_save_id=save_id then return workspace.revision; end if;
  if workspace.revision<>expected_revision then raise exception 'ESTIMATION_REVISION_CONFLICT: newer estimation work exists. Reopen to load it.' using errcode='40001'; end if;
  delete from public.studio_estimation_series where account_id=account and project_id=target_project;
  delete from public.studio_estimation_parameters where account_id=account and project_id=target_project;
  insert into public.studio_estimation_series(account_id,project_id,id,position,target_id,measurement,units,weight,scale)
    select account,target_project,series.item->>'id',series.position::integer,series.item->>'targetId',series.item->>'measurement',series.item->>'units',series.item->>'weight',series.item->>'scale'
    from jsonb_array_elements(document->'series') with ordinality as series(item,position);
  insert into public.studio_estimation_observations(account_id,project_id,series_id,position,time,end_time,value)
    select account,target_project,series.item->>'id',observed_rows.position::integer,observed_rows.item->>'time',observed_rows.item->>'end',observed_rows.item->>'value'
    from jsonb_array_elements(document->'series') as series(item) cross join lateral jsonb_array_elements(series.item->'rows') with ordinality as observed_rows(item,position);
  insert into public.studio_estimation_parameters(account_id,project_id,id,position,start_value,min_value,max_value)
    select account,target_project,parameters.item->>'id',parameters.position::integer,parameters.item->>'start',parameters.item->>'min',parameters.item->>'max'
    from jsonb_array_elements(document->'parameters') with ordinality as parameters(item,position);
  update public.studio_estimation_workspaces set revision=workspace.revision+1,last_save_id=save_id,options=document->'options',last_fit=nullif(document->'lastFit','null'::jsonb),updated_at=now()
    where account_id=account and project_id=target_project;
  return workspace.revision+1;
end $$;
revoke all on function public.studio_load_estimation_workspace(text) from public,anon;
revoke all on function public.studio_save_estimation_workspace(text,integer,uuid,jsonb) from public,anon;
grant execute on function public.studio_load_estimation_workspace(text) to authenticated;
grant execute on function public.studio_save_estimation_workspace(text,integer,uuid,jsonb) to authenticated;
