-- Audit-log integrity hardening.
-- Before: administration.audit_logs granted INSERT to `authenticated` and the
-- audit_insert policy gated only on actor=auth.uid() + org membership (no MFA, no
-- permission) — any active member could POST self-attributed forged audit rows.
-- audit_select also lacked the is_mfa() gate every other sensitive read has.
-- After: no client INSERT at all. Audit rows are written ONLY by the SECURITY
-- DEFINER trigger (record mutations) and a narrow definer RPC (app events like
-- exports, actor pinned + MFA-gated). Reads require audit.read AND MFA.

revoke insert on administration.audit_logs from authenticated;
drop policy if exists audit_insert on administration.audit_logs;

drop policy if exists audit_select on administration.audit_logs;
create policy audit_select on administration.audit_logs
  for select to authenticated
  using ((select private.has_permission(organization_id, 'audit.read')) and (select private.is_mfa()));

-- Narrow, actor-pinned, MFA-gated app-event logger. The ONLY client-reachable
-- write path to audit_logs; it cannot set a foreign actor or arbitrary event type.
create or replace function public.log_export(
  p_schema text, p_table text, p_format text, p_rows integer, p_scope text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := '0b1c0000-0000-0000-0000-000000000001';
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not (select private.is_mfa()) then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if not (select private.is_org_member(v_org)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into administration.audit_logs
    (organization_id, actor_user_id, event_type, entity_schema, entity_table, after, outcome)
  values
    (v_org, v_uid, 'export', left(p_schema, 128), left(p_table, 128),
     jsonb_build_object('format', p_format, 'rows', p_rows, 'scope', p_scope), 'success');
end;
$$;

revoke all on function public.log_export(text, text, text, integer, text) from public, anon;
grant execute on function public.log_export(text, text, text, integer, text) to authenticated;
