-- Safety-net event trigger: auto-enable RLS on new public tables, then lock down
-- its REST exposure. This migration is self-contained and IDEMPOTENT so a clean
-- replay (fresh project / Supabase branch / preview / `supabase db reset`) provisions
-- faithfully — previously the REVOKE referenced a function created out-of-band,
-- which aborted the whole chain on any empty database.
--
-- `public.rls_auto_enable()` auto-enables RLS on new public tables. Postgres grants
-- EXECUTE to PUBLIC by default, exposing it as a REST RPC (security-advisor finding);
-- event triggers run as the function owner regardless of EXECUTE grants, so revoking
-- the grant removes the exposed surface without disabling the safety net.

create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path to 'pg_catalog'
as $fn$
declare
  cmd record;
  tbl name;
begin
  for cmd in
    select *
    from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table','partitioned table')
  loop
    if cmd.schema_name is not null and cmd.schema_name in ('public')
       and cmd.schema_name not in ('pg_catalog','information_schema')
       and cmd.schema_name not like 'pg_toast%' and cmd.schema_name not like 'pg_temp%' then
      begin
        select c.relname into tbl from pg_catalog.pg_class c where c.oid = cmd.objid;
        execute format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        raise log 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      exception when others then
        raise log 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      end;
    else
      raise log 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
    end if;
  end loop;
end;
$fn$;

do $$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'ensure_rls') then
    create event trigger ensure_rls on ddl_command_end execute function public.rls_auto_enable();
  end if;
end $$;

revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
