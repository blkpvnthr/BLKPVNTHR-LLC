-- Capital & Funding core (M1 lifecycle). Housed in the already-API-exposed `funding`
-- schema (reuses funding.read/write perms; no schema-exposure change). Decimal-safe
-- money as bigint cents. Distinguishes requests → matches → applications → offers →
-- disbursements → obligations, plus capital allocations (projected vs actual).
-- Local-validated only; NOT applied to hosted (owner authorization required).

create table funding.legal_entities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  name text not null,
  entity_type text not null default 'llc',            -- llc | c_corp | s_corp | partnership | other
  ein text, state_of_formation text, formation_date date, notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.institutions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  name text not null,
  institution_type text not null default 'bank',      -- bank | cdfi | microloan_intermediary | accelerator | agency | investor | other
  contact_name text, contact_email text, contact_phone text, website text,
  verification_status text not null default 'unverified', -- unverified | pending | verified
  notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.financing_products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  institution_id uuid references funding.institutions (id),
  name text not null,
  product_type text not null default 'term_loan',     -- term_loan | line_of_credit | sba_microloan | sba_7a | grant | revenue_based | equity | other
  min_amount_cents bigint check (min_amount_cents is null or min_amount_cents >= 0),
  max_amount_cents bigint check (max_amount_cents is null or max_amount_cents >= 0),
  rate_apr numeric(6,3) check (rate_apr is null or rate_apr >= 0),
  term_months integer check (term_months is null or term_months >= 0),
  notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.funding_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  legal_entity_id uuid references funding.legal_entities (id),
  title text not null,
  purpose text,
  amount_requested_cents bigint not null default 0 check (amount_requested_cents >= 0),
  use_of_funds text,
  request_status text not null default 'draft',        -- draft | open | matched | applied | funded | closed
  target_date date, notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.lender_matches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  funding_request_id uuid references funding.funding_requests (id) on delete cascade,
  institution_id uuid references funding.institutions (id),
  product_id uuid references funding.financing_products (id),
  match_status text not null default 'identified',     -- identified | contacted | advanced | declined  (NOT an application/approval)
  estimated_amount_cents bigint check (estimated_amount_cents is null or estimated_amount_cents >= 0),
  estimated_rate_apr numeric(6,3) check (estimated_rate_apr is null or estimated_rate_apr >= 0),
  fit_notes text, notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.loan_applications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  funding_request_id uuid references funding.funding_requests (id),
  institution_id uuid references funding.institutions (id),
  product_id uuid references funding.financing_products (id),
  amount_cents bigint not null default 0 check (amount_cents >= 0),
  application_status text not null default 'draft',     -- draft | submitted | in_review | approved | declined | withdrawn
  submitted_date date, decision_date date, reference_number text, notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.financing_offers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  loan_application_id uuid references funding.loan_applications (id) on delete cascade,
  institution_id uuid references funding.institutions (id),
  amount_cents bigint not null default 0 check (amount_cents >= 0),
  rate_apr numeric(6,3) check (rate_apr is null or rate_apr >= 0),
  term_months integer check (term_months is null or term_months >= 0),
  fees_cents bigint not null default 0 check (fees_cents >= 0),
  offer_status text not null default 'received',        -- received | accepted | declined | expired
  expires_date date, notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.disbursements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  offer_id uuid references funding.financing_offers (id),
  award_id uuid references funding.awards (id),
  amount_cents bigint not null default 0 check (amount_cents >= 0),
  disbursed_date date, reference_number text, notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.financing_obligations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  offer_id uuid references funding.financing_offers (id),
  lender text,
  principal_cents bigint not null default 0 check (principal_cents >= 0),
  outstanding_cents bigint not null default 0 check (outstanding_cents >= 0),
  rate_apr numeric(6,3) check (rate_apr is null or rate_apr >= 0),
  term_months integer check (term_months is null or term_months >= 0),
  start_date date, next_payment_date date,
  obligation_status text not null default 'active',     -- active | paid | default | restructured
  notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1,
  constraint obligation_outstanding_le_principal check (outstanding_cents <= principal_cents)
);

create table funding.capital_allocations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  legal_entity_id uuid references funding.legal_entities (id),
  initiative text,
  category text,
  amount_cents bigint not null default 0 check (amount_cents >= 0),
  fund_type text not null default 'unrestricted',       -- unrestricted | restricted
  is_projection boolean not null default true,          -- true = illustrative projection, false = actual
  period_label text, notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

select private.apply_record_table('funding','legal_entities','funding.read','funding.write');
select private.apply_record_table('funding','institutions','funding.read','funding.write');
select private.apply_record_table('funding','financing_products','funding.read','funding.write');
select private.apply_record_table('funding','funding_requests','funding.read','funding.write');
select private.apply_record_table('funding','lender_matches','funding.read','funding.write');
select private.apply_record_table('funding','loan_applications','funding.read','funding.write');
select private.apply_record_table('funding','financing_offers','funding.read','funding.write');
select private.apply_record_table('funding','disbursements','funding.read','funding.write');
select private.apply_record_table('funding','financing_obligations','funding.read','funding.write');
select private.apply_record_table('funding','capital_allocations','funding.read','funding.write');

create index lender_matches_req_idx on funding.lender_matches (funding_request_id) where deleted_at is null;
create index loan_applications_req_idx on funding.loan_applications (funding_request_id) where deleted_at is null;
create index financing_offers_app_idx on funding.financing_offers (loan_application_id) where deleted_at is null;

-- Idempotent synthetic seed (owner-provided working-capital scenario). Fixed UUIDs.
-- Lender matches are 'identified' only — NOT applications or approvals. Institution
-- terms/verification left unverified where unconfirmed.
insert into funding.legal_entities (id, name, entity_type, state_of_formation) values
  ('0b1c0002-0000-0000-0000-000000000001','BLKPVNTHR LLC','llc','Maryland')
on conflict (id) do nothing;

insert into funding.institutions (id, name, institution_type, verification_status, website) values
  ('0b1c0003-0000-0000-0000-000000000001','Northeast Bank','bank','unverified', null),
  ('0b1c0003-0000-0000-0000-000000000002','Ready Capital','cdfi','unverified', null)
on conflict (id) do nothing;

insert into funding.funding_requests (id, legal_entity_id, title, purpose, amount_requested_cents, use_of_funds, request_status) values
  ('0b1c0004-0000-0000-0000-000000000001','0b1c0002-0000-0000-0000-000000000001','$20,000 Working Capital','Working capital', 2000000, 'General working capital', 'open')
on conflict (id) do nothing;

insert into funding.lender_matches (id, funding_request_id, institution_id, match_status, fit_notes) values
  ('0b1c0005-0000-0000-0000-000000000001','0b1c0004-0000-0000-0000-000000000001','0b1c0003-0000-0000-0000-000000000001','identified','Identified prospect — not an application or approval.'),
  ('0b1c0005-0000-0000-0000-000000000002','0b1c0004-0000-0000-0000-000000000001','0b1c0003-0000-0000-0000-000000000002','identified','Identified prospect — not an application or approval.')
on conflict (id) do nothing;
