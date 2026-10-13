alter policy kelger_admin_subscribe on realtime.channels
  using (pattern = 'kelger:admin' and (select public.studio_is_admin()));
