-- Settings support RPCs.
-- list_members: SECURITY DEFINER (must read auth.users emails + all memberships),
--   but gated on members.read + MFA so only authorized admins get data.
-- update_my_profile: SECURITY INVOKER — updates the caller's own profile under the
--   user_profiles self-update RLS policy (core is not API-exposed, so an RPC is the
--   only path from the serverless layer).
create or replace function public.list_members()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select private.has_permission('0b1c0000-0000-0000-0000-000000000001','members.read'))
         and (select private.is_mfa())
    then coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'email', u.email,
        'display_name', p.display_name, 'full_name', p.full_name,
        'role', m.role_key, 'status', m.status, 'joined', m.created_at
      ) order by u.email)
      from core.organization_memberships m
      join auth.users u on u.id = m.user_id
      left join core.user_profiles p on p.id = m.user_id
      where m.organization_id = '0b1c0000-0000-0000-0000-000000000001'
    ), '[]'::jsonb)
    else '[]'::jsonb
  end;
$$;
revoke all on function public.list_members() from public, anon;
grant execute on function public.list_members() to authenticated;

create or replace function public.update_my_profile(p_display_name text default null, p_timezone text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not (select private.is_mfa()) then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  update core.user_profiles
     set display_name = coalesce(nullif(p_display_name, ''), display_name),
         timezone     = coalesce(nullif(p_timezone, ''), timezone)
   where id = v_uid;
  return (select jsonb_build_object('display_name', display_name, 'timezone', timezone)
          from core.user_profiles where id = v_uid);
end;
$$;
revoke all on function public.update_my_profile(text, text) from public, anon;
grant execute on function public.update_my_profile(text, text) to authenticated;
