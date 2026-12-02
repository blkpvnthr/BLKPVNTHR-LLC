-- Phase I: financial workspace. Saved illustrative financing scenarios (inputs only;
-- outputs derived deterministically by api/_lib/finance.js) + a capital dashboard RPC
-- that reports requested / approved / awarded / disbursed as SEPARATE metrics and never
-- sums competing offers as commitments. Local-validated only; NOT applied to hosted.

create table funding.financing_scenarios (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  funding_request_id uuid references funding.funding_requests (id) on delete cascade,
  name text not null,
  principal_cents bigint not null default 0 check (principal_cents >= 0),
  annual_rate_pct numeric(6,3) not null default 0 check (annual_rate_pct >= 0),
  term_months integer not null default 12 check (term_months >= 0),
  fees_cents bigint not null default 0 check (fees_cents >= 0),
  extra_payment_cents bigint not null default 0 check (extra_payment_cents >= 0),
  interest_only_months integer not null default 0 check (interest_only_months >= 0),
  defer_months integer not null default 0 check (defer_months >= 0),
  is_hypothetical boolean not null default true,   -- true = illustrative; false = from a verified offer
  notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);
select private.apply_record_table('funding','financing_scenarios','funding.read','funding.write');
create index financing_scenarios_req_idx on funding.financing_scenarios (funding_request_id) where deleted_at is null;

-- Capital management dashboard (SECURITY INVOKER; RLS-scoped). Separate metrics; money
-- as ::text to preserve exact cents. Monthly debt service is computed in the API layer
-- via the finance engine (amortization) from active obligations — not here.
create or replace function public.capital_dashboard()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'generated_at', now(),
    'requested_total_cents',  (select coalesce(sum(amount_requested_cents),0)::text from funding.funding_requests where deleted_at is null),
    'open_requests',          (select count(*) from funding.funding_requests where deleted_at is null and request_status in ('draft','open','matched','applied')),
    'lender_matches',         (select coalesce(jsonb_object_agg(match_status, c),'{}') from (select match_status, count(*) c from funding.lender_matches where deleted_at is null group by 1) x),
    'pending_applications',   (select count(*) from funding.loan_applications where deleted_at is null and application_status in ('draft','submitted','in_review')),
    'approved_financing_cents',(select coalesce(sum(amount_cents),0)::text from funding.loan_applications where deleted_at is null and application_status='approved'),
    'competing_offers',       (select count(*) from funding.financing_offers where deleted_at is null and offer_status='received'),
    'competing_offers_total_cents', (select coalesce(sum(amount_cents),0)::text from funding.financing_offers where deleted_at is null and offer_status='received'),
    'accepted_offers_cents',  (select coalesce(sum(amount_cents),0)::text from funding.financing_offers where deleted_at is null and offer_status='accepted'),
    'grant_awarded_cents',    (select coalesce(sum(award_amount),0)::text from funding.awards where deleted_at is null and award_status in ('active','completed')),
    'disbursed_total_cents',  (select coalesce(sum(amount_cents),0)::text from funding.disbursements where deleted_at is null),
    'outstanding_principal_cents', (select coalesce(sum(outstanding_cents),0)::text from funding.financing_obligations where deleted_at is null and obligation_status='active'),
    'allocations', jsonb_build_object(
      'restricted_cents',   (select coalesce(sum(amount_cents),0)::text from funding.capital_allocations where deleted_at is null and fund_type='restricted' and is_projection=false),
      'unrestricted_cents', (select coalesce(sum(amount_cents),0)::text from funding.capital_allocations where deleted_at is null and fund_type='unrestricted' and is_projection=false),
      'projected_cents',    (select coalesce(sum(amount_cents),0)::text from funding.capital_allocations where deleted_at is null and is_projection=true)
    ),
    'expenditures_actual_cents', (select coalesce(sum(amount),0)::text from finance.financial_records where deleted_at is null and record_type='expense'),
    'active_obligations', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'lender',lender,'principal_cents',principal_cents,'outstanding_cents',outstanding_cents,'rate_apr',rate_apr,'term_months',term_months)),'[]')
      from funding.financing_obligations where deleted_at is null and obligation_status='active'),
    'upcoming_deadlines', (
      select coalesce(jsonb_agg(d),'[]') from (
        select d from (
          select jsonb_build_object('kind','Offer expires','label','financing offer','date',expires_date) d from funding.financing_offers where deleted_at is null and expires_date between current_date and current_date+60
          union all select jsonb_build_object('kind','Payment due','label',coalesce(lender,'obligation'),'date',next_payment_date) from funding.financing_obligations where deleted_at is null and next_payment_date between current_date and current_date+60
          union all select jsonb_build_object('kind','Request target','label',title,'date',target_date) from funding.funding_requests where deleted_at is null and target_date between current_date and current_date+60
        ) rows where d->>'date' is not null order by d->>'date' limit 20
      ) z
    )
  );
$$;
revoke all on function public.capital_dashboard() from public, anon;
grant execute on function public.capital_dashboard() to authenticated;
