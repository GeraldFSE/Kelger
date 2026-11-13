-- Remove an unclaimed address from the admin allowlist (2026-11-13).
--
-- elkanchua@gmail.com had no account, and email verification is disabled on
-- this project, so anyone could have signed up with that address and become
-- admin. Re-add it in a new migration once its owner has signed up and needs
-- admin access. Bodies are otherwise identical to
-- 20261102142213_fix-admin-allowlist-verification-gate.sql.

create or replace function public.studio_identity() returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, pg_temp as $$
declare u auth.users; allowed boolean;
begin
  select * into u from auth.users where id = auth.uid();
  if u.id is null then raise exception 'Authentication required' using errcode='42501'; end if;
  allowed := coalesce(lower(u.email) in (
    'tkl48leon@gmail.com',
    'fongshaoen53@gmail.com'
  ), false);
  insert into public.studio_profiles(user_id,is_admin) values(u.id,allowed)
  on conflict(user_id) do update set is_admin=excluded.is_admin;
  return jsonb_build_object('user_id',u.id,'is_admin',allowed);
end $$;

create or replace function public.studio_is_admin() returns boolean language sql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
  select exists(
    select 1 from public.studio_profiles p
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and p.is_admin
      and lower(u.email) in (
        'tkl48leon@gmail.com',
        'fongshaoen53@gmail.com'
      )
  );
$$;
