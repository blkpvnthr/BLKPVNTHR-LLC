-- F7: Database authorization + column-privilege remediation. Local-validated only;
-- NOT applied to hosted without authorization. Backward-compatible (grants tighten,
-- triggers force server-side values the app already relied on).

-- ============================================================================
-- 1. Column-level privilege model (reusable). Ordinary authenticated roles get:
--    SELECT (full, RLS-gated); INSERT on all columns EXCEPT trigger-managed ones;
--    UPDATE on all columns EXCEPT trigger-managed ones AND organization_id (so an
--    existing record can never be transferred to another org via UPDATE).
--    Trigger-managed/protected: id, created_at, created_by, updated_at, updated_by,
--    row_version. BEFORE triggers still set these (not subject to column grants).
-- ============================================================================
create or replace function private.harden_record_grants(p_schema text, p_table text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ins text;
  v_upd text;
begin
  select string_agg(quote_ident(column_name), ', ') into v_ins
  from information_schema.columns
  where table_schema = p_schema and table_name = p_table
    and column_name not in ('id','created_at','created_by','updated_at','updated_by','row_version');

  select string_agg(quote_ident(column_name), ', ') into v_upd
  from information_schema.columns
  where table_schema = p_schema and table_name = p_table
    and column_name not in ('id','created_at','created_by','updated_at','updated_by','row_version','organization_id');

  execute format('revoke insert, update on %I.%I from authenticated', p_schema, p_table);
  execute format('grant select on %I.%I to authenticated', p_schema, p_table);
  if v_ins is not null then execute format('grant insert (%s) on %I.%I to authenticated', v_ins, p_schema, p_table); end if;
  if v_upd is not null then execute format('grant update (%s) on %I.%I to authenticated', v_upd, p_schema, p_table); end if;
end;
$$;
revoke all on function private.harden_record_grants(text, text) from public, anon, authenticated;

-- Update the central framework so future tables inherit the hardened grants.
create or replace function private.apply_record_table(
  p_schema text, p_table text, p_read text, p_write text
) returns void
language plpgsql security definer set search_path = '' as $$
declare f text := format('%I.%I', p_schema, p_table);
begin
  execute format('alter table %s enable row level security', f);
  execute format('alter table %s force row level security', f);
  perform private.harden_record_grants(p_schema, p_table);  -- column-level grants (was: grant select,insert,update)

  execute format('create policy %I on %s for select to authenticated using ((select private.has_permission(organization_id, %L)) and (select private.is_mfa()))', p_table||'_sel', f, p_read);
  execute format('create policy %I on %s for insert to authenticated with check ((select private.has_permission(organization_id, %L)) and (select private.is_mfa()))', p_table||'_ins', f, p_write);
  execute format('create policy %I on %s for update to authenticated using ((select private.has_permission(organization_id, %L)) and (select private.is_mfa())) with check ((select private.has_permission(organization_id, %L)) and (select private.is_mfa()))', p_table||'_upd', f, p_write, p_write);

  execute format('create trigger %I before insert or update on %s for each row execute function core.tg_audit_columns()', p_table||'_auditcols', f);
  execute format('create trigger %I after insert or update or delete on %s for each row execute function administration.tg_write_audit()', p_table||'_audit', f);
  execute format('create index %I on %s (organization_id)', p_table||'_org_idx', f);
  execute format('create index %I on %s (status) where deleted_at is null', p_table||'_status_idx', f);
end;
$$;
revoke all on function private.apply_record_table(text, text, text, text) from public, anon, authenticated;

-- Re-apply hardened grants to every existing record table (those with row_version).
do $$
declare r record;
begin
  for r in
    select c.table_schema, c.table_name
    from information_schema.columns c
    where c.column_name = 'row_version'
      and c.table_schema in ('core','administration','corporate','finance','research','commercialization','funding','documents')
  loop
    perform private.harden_record_grants(r.table_schema, r.table_name);
  end loop;
end $$;

-- Reference/catalog tables: authenticated reads only (no writes).
revoke insert, update, delete on core.organizations, core.roles, core.permissions, core.role_permissions from authenticated;

-- ============================================================================
-- 2. Attribution hardening: force server-side created/updated metadata and make
--    id + organization_id immutable on UPDATE. Service-role (auth.uid() null)
--    retains coalesce behavior for authorized historical imports.
-- ============================================================================
create or replace function core.tg_audit_columns()
returns trigger language plpgsql set search_path = '' as $$
declare v_actor uuid := (select auth.uid());
begin
  if (tg_op = 'INSERT') then
    if v_actor is not null then
      new.created_by  := v_actor;     -- forced: caller cannot forge attribution
      new.created_at  := now();
      new.row_version := 1;           -- forced: caller cannot seed row_version
    else
      new.created_at  := coalesce(new.created_at, now());
      new.row_version := coalesce(new.row_version, 1);
    end if;
    new.updated_at := new.created_at;
    new.updated_by := new.created_by;
  elsif (tg_op = 'UPDATE') then
    new.id              := old.id;               -- immutable
    new.organization_id := old.organization_id;  -- immutable: no org transfer via UPDATE
    new.created_at      := old.created_at;        -- immutable
    -- created_by immutable for user edits (column grant blocks naming it), but allow
    -- ON DELETE SET NULL cleanup to null it during authorized account removal.
    if new.created_by is not null then new.created_by := old.created_by; end if;
    new.updated_at      := now();
    new.updated_by      := coalesce(v_actor, new.updated_by);
    new.row_version     := old.row_version + 1;
  end if;
  return new;
end;
$$;

-- ============================================================================
-- 3. Membership & role security: identity/org immutability, existing-target rank
--    checks, final-active-owner invariant (serialized), DELETE coverage.
-- ============================================================================
create or replace function core.tg_membership_guard()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_org uuid := coalesce(new.organization_id, old.organization_id);
  v_actor_rank integer;
  v_owner_rank integer;
  v_new_rank integer;
  v_old_rank integer;
begin
  v_actor_rank := private.role_rank(v_org);
  select rank into v_owner_rank from core.roles where key = 'owner';
  if new.role_key is not null then select rank into v_new_rank from core.roles where key = new.role_key; end if;
  if tg_op in ('UPDATE','DELETE') then select rank into v_old_rank from core.roles where key = old.role_key; end if;

  -- Immutable membership identity/org on UPDATE.
  if (tg_op = 'UPDATE') then
    if new.user_id is distinct from old.user_id then raise exception 'Membership user_id cannot be reassigned'; end if;
    if new.organization_id is distinct from old.organization_id then raise exception 'Membership organization_id cannot be reassigned'; end if;
  end if;

  -- No self-elevation / self-management.
  if v_actor is not null and coalesce(new.user_id, old.user_id) = v_actor then
    if tg_op = 'INSERT'
       or (tg_op = 'UPDATE' and (new.role_key is distinct from old.role_key or new.status is distinct from old.status))
       or tg_op = 'DELETE' then
      raise exception 'A user cannot create, alter or remove their own membership';
    end if;
  end if;

  -- Authorization (service/bootstrap path with null actor is exempt — server-side only).
  if v_actor is not null then
    if v_actor_rank is null then raise exception 'Only an active member may manage memberships'; end if;
    -- Cannot assign a role above your own.
    if v_new_rank is not null and v_new_rank > v_actor_rank then raise exception 'Cannot assign a role above your own privilege level'; end if;
    if new.role_key = 'owner' and v_actor_rank < v_owner_rank then raise exception 'Only an owner may grant the owner role'; end if;
    -- Cannot modify a peer or higher-ranked existing membership unless you are an owner.
    if tg_op in ('UPDATE','DELETE') and v_actor_rank < v_owner_rank and v_old_rank >= v_actor_rank then
      raise exception 'Cannot modify a peer or higher-ranked membership';
    end if;
  end if;

  -- Final-active-owner invariant: block demotion/suspension/deletion of the last owner.
  if tg_op in ('UPDATE','DELETE') and old.role_key = 'owner' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role_key is distinct from 'owner' or new.status is distinct from 'active') then
    perform 1 from core.organization_memberships
      where organization_id = old.organization_id and role_key = 'owner' and status = 'active'
      for update;  -- serialize concurrent owner changes
    if (select count(*) from core.organization_memberships
        where organization_id = old.organization_id and role_key = 'owner' and status = 'active' and id <> old.id) = 0 then
      raise exception 'Cannot remove or demote the final active owner';
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- Ensure the guard also covers DELETE.
drop trigger if exists tg_membership_guard on core.organization_memberships;
create trigger tg_membership_guard
  before insert or update or delete on core.organization_memberships
  for each row execute function core.tg_membership_guard();

-- ============================================================================
-- 4. Physical Storage deletion: separate from documents.write.
-- ============================================================================
insert into core.permissions (key, description) values
  ('documents.delete', 'Permanently delete document storage objects (retention workflow, owner-authorized)')
on conflict (key) do nothing;
insert into core.role_permissions (role_key, permission_key) values ('owner', 'documents.delete')
on conflict do nothing;
drop policy if exists documents_delete on storage.objects;
create policy documents_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents'
    and (select private.has_permission(private.object_org(name), 'documents.delete'))
    and (select private.is_mfa()));

-- ============================================================================
-- 5. Historical document-version immutability.
-- ============================================================================
create or replace function documents.tg_version_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.document_id is distinct from old.document_id
     or new.version is distinct from old.version
     or new.organization_id is distinct from old.organization_id
     or new.storage_object_path is distinct from old.storage_object_path
     or new.sha256 is distinct from old.sha256
     or new.file_size is distinct from old.file_size
     or new.created_at is distinct from old.created_at then
    raise exception 'Finalized document versions are immutable';
  end if;
  return new;
end;
$$;
drop trigger if exists document_versions_immutable on documents.document_versions;
create trigger document_versions_immutable before update on documents.document_versions
  for each row execute function documents.tg_version_immutable();

-- ============================================================================
-- 6. Audit minimization: redact sensitive top-level fields in before/after.
-- ============================================================================
create or replace function administration.redact(j jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when j is null then null else (
    select coalesce(jsonb_object_agg(k,
      case when k ~* '(ssn|social_security|tax|ein|cage|uei|bank|account_number|routing|password|secret|token|api_key|apikey|credential|private_key|clearance)'
           then to_jsonb('[redacted]'::text) else v end), '{}'::jsonb)
    from jsonb_each(j) as e(k, v)
  ) end;
$$;

create or replace function administration.tg_write_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_record text; v_event text;
begin
  if (tg_op = 'DELETE') then v_org := old.organization_id; v_record := old.id::text;
  else v_org := new.organization_id; v_record := new.id::text; end if;

  if (tg_op = 'INSERT') then v_event := 'create';
  elsif (tg_op = 'DELETE') then v_event := 'delete';
  else
    if (old.deleted_at is null and new.deleted_at is not null) then v_event := 'archive';
    elsif (old.deleted_at is not null and new.deleted_at is null) then v_event := 'restore';
    else v_event := 'update'; end if;
  end if;

  insert into administration.audit_logs
    (organization_id, actor_user_id, event_type, entity_schema, entity_table, entity_id, before, after, outcome)
  values
    (v_org, (select auth.uid()), v_event, tg_table_schema, tg_table_name, v_record,
     case when tg_op in ('UPDATE','DELETE') then administration.redact(to_jsonb(old)) else null end,
     case when tg_op in ('INSERT','UPDATE') then administration.redact(to_jsonb(new)) else null end,
     'success');
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
