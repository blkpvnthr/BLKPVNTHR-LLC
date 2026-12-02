-- F7 records governance: configurable retention policies, legal holds (+ item
-- associations), legal-hold enforcement, and a controlled purge workflow (validate →
-- execute) gated on retention eligibility, legal holds, and dependencies. Local-validated
-- only; NOT applied to hosted. Physical Storage object removal is performed by the API
-- via the Storage API (this layer validates + deletes the metadata row atomically).

-- Permissions
insert into core.permissions (key, description) values
  ('retention.read','View retention policies'),
  ('retention.write','Manage retention policies'),
  ('legalhold.read','View legal holds'),
  ('legalhold.write','Manage legal holds'),
  ('purge.execute','Execute controlled permanent deletion (owner-authorized)')
on conflict (key) do nothing;
insert into core.role_permissions (role_key, permission_key) values
  ('owner','retention.read'),('owner','retention.write'),('owner','legalhold.read'),('owner','legalhold.write'),('owner','purge.execute'),
  ('administrator','retention.read'),('administrator','retention.write'),('administrator','legalhold.read'),('administrator','legalhold.write'),
  ('auditor','retention.read'),('auditor','legalhold.read')
on conflict do nothing;

create table administration.retention_policies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  name text not null,
  record_classification text not null default 'document',  -- corporate|financial|funding_application|document_version|research|submission_snapshot|document|other
  legal_entity text,
  retention_start_event text not null default 'creation',   -- creation|fiscal_year_end|closure|award_date|custom
  min_retention_months integer not null default 84 check (min_retention_months >= 0),
  expiration_date date,
  legal_reference text, contractual_reference text,
  approval_required boolean not null default true,
  exceptions text, notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table administration.legal_holds (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  name text not null,
  reason text,
  responsible_party text,
  effective_date date,
  hold_status text not null default 'active',               -- active | released
  release_date date, release_authorized_by text, evidence text, notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table administration.legal_hold_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  legal_hold_id uuid not null references administration.legal_holds (id) on delete cascade,
  entity_schema text not null, entity_table text not null, record_id text not null,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

select private.apply_record_table('administration','retention_policies','retention.read','retention.write');
select private.apply_record_table('administration','legal_holds','legalhold.read','legalhold.write');
select private.apply_record_table('administration','legal_hold_items','legalhold.read','legalhold.write');
create index legal_hold_items_entity_idx on administration.legal_hold_items (entity_schema, entity_table, record_id) where deleted_at is null;

-- Is a record under an ACTIVE legal hold? (joins item → active hold)
create or replace function private.is_under_legal_hold(p_schema text, p_table text, p_record_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from administration.legal_hold_items i
    join administration.legal_holds h on h.id = i.legal_hold_id
    where i.deleted_at is null and h.deleted_at is null and h.hold_status = 'active'
      and i.entity_schema = p_schema and i.entity_table = p_table and i.record_id = p_record_id
  );
$$;
revoke all on function private.is_under_legal_hold(text, text, text) from public, anon;
grant execute on function private.is_under_legal_hold(text, text, text) to authenticated;

-- Legal-hold guard: block archiving/soft-deleting a held record through ordinary UPDATE.
create or replace function administration.tg_legal_hold_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (old.deleted_at is null and new.deleted_at is not null)
     and private.is_under_legal_hold(tg_table_schema, tg_table_name, old.id::text) then
    raise exception 'Record is under an active legal hold and cannot be archived or deleted';
  end if;
  return new;
end;
$$;
-- Attach to the primary file-object + high-value record tables (reusable for any table).
create trigger documents_hold_guard before update on documents.documents for each row execute function administration.tg_legal_hold_guard();
create trigger financial_hold_guard before update on finance.financial_records for each row execute function administration.tg_legal_hold_guard();
create trigger funding_app_hold_guard before update on funding.funding_applications for each row execute function administration.tg_legal_hold_guard();

-- Validate a controlled purge: retention eligibility + legal hold + dependencies.
create or replace function public.validate_purge(p_schema text, p_table text, p_record_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_hold boolean;
  v_retention_ok boolean := true;
  v_deps_clear boolean := true;
  v_reasons text[] := '{}';
begin
  v_hold := private.is_under_legal_hold(p_schema, p_table, p_record_id);
  if v_hold then v_reasons := v_reasons || 'under_active_legal_hold'::text; end if;

  -- Retention: any active policy for this classification with an unexpired expiration blocks purge.
  if exists (
    select 1 from administration.retention_policies
    where deleted_at is null and status = 'active'
      and (record_classification = p_table or record_classification = 'document')
      and expiration_date is not null and expiration_date > current_date
  ) then v_retention_ok := false; v_reasons := v_reasons || 'retention_not_expired'::text; end if;

  -- Dependencies: a document referenced by a submission snapshot or with versions is not purgeable.
  if p_schema = 'documents' and p_table = 'documents' then
    if exists (select 1 from documents.document_versions where document_id = p_record_id::uuid and deleted_at is null) then
      v_deps_clear := false; v_reasons := v_reasons || 'has_document_versions'::text;
    end if;
    if exists (select 1 from funding.application_snapshots s
               where s.payload -> 'documents' @> jsonb_build_array(jsonb_build_object('sha256', (select sha256 from documents.documents where id = p_record_id::uuid)))) then
      v_deps_clear := false; v_reasons := v_reasons || 'referenced_by_submission_snapshot'::text;
    end if;
  end if;

  return jsonb_build_object(
    'eligible', (not v_hold) and v_retention_ok and v_deps_clear,
    'legal_hold_clear', not v_hold,
    'retention_ok', v_retention_ok,
    'deps_clear', v_deps_clear,
    'reasons', to_jsonb(v_reasons)
  );
end;
$$;
revoke all on function public.validate_purge(text, text, text) from public, anon;
grant execute on function public.validate_purge(text, text, text) to authenticated;

-- Execute a controlled purge of a DOCUMENT metadata row (physical object removed by the
-- API via the Storage API). Re-validates atomically; requires purge.execute + MFA.
create or replace function public.execute_document_purge(p_record_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := '0b1c0000-0000-0000-0000-000000000001'; v_check jsonb; v_path text;
begin
  if not (select private.has_permission(v_org, 'purge.execute')) or not (select private.is_mfa()) then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  v_check := public.validate_purge('documents','documents', p_record_id);  -- re-check inside the txn
  if not (v_check->>'eligible')::boolean then
    raise exception 'purge_blocked: %', v_check->>'reasons';
  end if;
  select storage_object_path into v_path from documents.documents where id = p_record_id::uuid;
  delete from documents.document_links where document_id = p_record_id::uuid;
  delete from documents.document_versions where document_id = p_record_id::uuid;
  delete from documents.documents where id = p_record_id::uuid;
  insert into administration.audit_logs (organization_id, actor_user_id, event_type, entity_schema, entity_table, entity_id, after, outcome)
    values (v_org, (select auth.uid()), 'purge', 'documents','documents', p_record_id, jsonb_build_object('storage_object_path', v_path), 'success');
  return jsonb_build_object('purged', true, 'storage_object_path', v_path);
end;
$$;
revoke all on function public.execute_document_purge(text) from public, anon;
grant execute on function public.execute_document_purge(text) to authenticated;
