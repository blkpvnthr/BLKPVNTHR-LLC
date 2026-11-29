-- Grant Readiness Center. Configurable requirements (company-wide baseline when
-- solicitation is null, else solicitation-specific) + an assessment RPC that
-- evaluates each requirement against live documents/registrations/obligations.
-- readiness.read/write permissions are already seeded/granted (core_foundation).
-- Housed in the API-exposed `administration` schema (no config change needed).
create table administration.readiness_requirements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  name text not null,
  category text,
  requirement_type text not null default 'document',    -- document | registration | obligation | custom
  reference_key text,                                   -- document category / registration authority to check
  solicitation text,                                    -- null = company-wide baseline
  mandatory boolean not null default true,
  guidance text,
  notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);
select private.apply_record_table('administration', 'readiness_requirements', 'readiness.read', 'readiness.write');

-- Assessment engine. SECURITY INVOKER: evaluates only data the caller may read.
-- Distinguishes documentation readiness from formal eligibility (status labels).
create or replace function public.grant_readiness(p_solicitation text default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_items jsonb := '[]'::jsonb;
  v_total int := 0; v_met int := 0; v_mandatory_unmet int := 0;
  r record; v_status text; v_ok boolean;
begin
  for r in
    select * from administration.readiness_requirements
    where deleted_at is null
      and (solicitation is null or solicitation = coalesce(p_solicitation, solicitation))
    order by mandatory desc, name
  loop
    v_status := 'needs_review';
    if r.requirement_type = 'document' then
      select exists (
        select 1 from documents.documents d
        where d.deleted_at is null and d.category = r.reference_key
          and d.approval_status = 'approved'
          and (d.expiration_date is null or d.expiration_date >= current_date)
      ) into v_ok;
      if v_ok then v_status := 'met';
      else
        select exists (select 1 from documents.documents d where d.deleted_at is null and d.category = r.reference_key) into v_ok;
        v_status := case when v_ok then 'present_unapproved' else 'missing' end;
      end if;
    elsif r.requirement_type = 'registration' then
      select exists (
        select 1 from corporate.federal_registrations fr
        where fr.deleted_at is null and fr.authority = r.reference_key
          and fr.registration_status = 'active'
          and (fr.expiration_date is null or fr.expiration_date >= current_date)
      ) into v_ok;
      v_status := case when v_ok then 'met' else 'missing' end;
    elsif r.requirement_type = 'obligation' then
      select not exists (
        select 1 from corporate.compliance_obligations co
        where co.deleted_at is null and co.obligation_status <> 'satisfied' and co.due_date < current_date
      ) into v_ok;
      v_status := case when v_ok then 'met' else 'overdue_items' end;
    end if;

    if v_status = 'met' then v_met := v_met + 1;
    elsif r.mandatory then v_mandatory_unmet := v_mandatory_unmet + 1;
    end if;
    v_total := v_total + 1;
    v_items := v_items || jsonb_build_object(
      'name', r.name, 'category', r.category, 'type', r.requirement_type,
      'reference', r.reference_key, 'mandatory', r.mandatory,
      'solicitation', r.solicitation, 'guidance', r.guidance, 'status', v_status
    );
  end loop;

  return jsonb_build_object(
    'solicitation', p_solicitation,
    'total', v_total, 'met', v_met, 'mandatory_unmet', v_mandatory_unmet,
    'documentation_score', case when v_total > 0 then round(100.0 * v_met / v_total) else null end,
    'eligibility_note', 'Documentation readiness only — not a determination of formal grant eligibility.',
    'items', v_items,
    'assessed_at', now()
  );
end;
$$;
revoke all on function public.grant_readiness(text) from public, anon;
grant execute on function public.grant_readiness(text) to authenticated;
