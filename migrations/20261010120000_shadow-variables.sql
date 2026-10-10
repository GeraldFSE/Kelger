-- Shadow (hidden) variables, Vensim's `<Time>`: a node of kind 'shadow' whose
-- `shadowOf` names the stock or variable it shows ('__time__' for the
-- builtin Time). The node check is recreated with 'shadow' added; existing
-- rows are unaffected. A shadow must carry a non-empty `shadowOf`.
alter table public.studio_nodes drop constraint if exists studio_nodes_data_check;
alter table public.studio_nodes add constraint studio_nodes_data_check check(
  jsonb_typeof(data)='object' and pg_column_size(data)<16384
  and data->>'id'=id and data->>'kind' in ('stock','variable','flow','cloud','loop','shadow')
  and jsonb_typeof(data->'x')='number' and jsonb_typeof(data->'y')='number'
  and (data->>'kind'<>'shadow' or length(coalesce(data->>'shadowOf',''))>0)
);
