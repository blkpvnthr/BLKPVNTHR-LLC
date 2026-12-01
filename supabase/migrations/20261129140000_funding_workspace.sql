-- F2: Advanced funding application workspace. Extends funding.funding_applications
-- with proposal sections + revisions, a budget (integer-cents for deterministic
-- decimal math), internal approvals, versioned editable templates, and IMMUTABLE
-- submission snapshots. All children cascade-delete with their application.
-- funding.read/write permissions already exist.

create table funding.proposal_sections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  application_id uuid not null references funding.funding_applications (id) on delete cascade,
  section_key text not null,
  title text not null,
  content text not null default '',
  char_limit integer,
  word_limit integer,
  instructions text,
  review_status text not null default 'draft',   -- draft | in_review | approved | needs_revision
  sort_order integer not null default 0,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.proposal_revisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  application_id uuid not null references funding.funding_applications (id) on delete cascade,
  section_id uuid references funding.proposal_sections (id) on delete cascade,
  section_key text,
  content text,
  version integer not null default 1,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.budget_line_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  application_id uuid not null references funding.funding_applications (id) on delete cascade,
  category text not null default 'other_direct',  -- personnel|fringe|equipment|materials|travel|consultants|subcontractors|other_direct|indirect|cost_sharing
  description text,
  amount_cents bigint not null default 0,          -- integer cents → deterministic decimal math
  period_label text,
  justification text,
  sort_order integer not null default 0,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.application_approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  application_id uuid not null references funding.funding_applications (id) on delete cascade,
  reviewer text,
  decision text not null default 'pending',         -- pending | approved | rejected | changes_requested
  notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

create table funding.proposal_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  program_key text not null,
  name text not null,
  sections jsonb not null default '[]'::jsonb,       -- [{section_key,title,char_limit,word_limit,instructions,sort}]
  version integer not null default 1,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

select private.apply_record_table('funding', 'proposal_sections', 'funding.read', 'funding.write');
select private.apply_record_table('funding', 'proposal_revisions', 'funding.read', 'funding.write');
select private.apply_record_table('funding', 'budget_line_items', 'funding.read', 'funding.write');
select private.apply_record_table('funding', 'application_approvals', 'funding.read', 'funding.write');
select private.apply_record_table('funding', 'proposal_templates', 'funding.read', 'funding.write');

create index proposal_sections_app_idx on funding.proposal_sections (application_id) where deleted_at is null;
create index proposal_revisions_app_idx on funding.proposal_revisions (application_id);
create index budget_line_items_app_idx on funding.budget_line_items (application_id) where deleted_at is null;
create index application_approvals_app_idx on funding.application_approvals (application_id) where deleted_at is null;

-- IMMUTABLE submission snapshots: select + insert only (no update/delete policy),
-- so finalized snapshots cannot be altered through ordinary CRUD.
create table funding.application_snapshots (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  application_id uuid not null references funding.funding_applications (id) on delete cascade,
  version integer not null default 1,
  payload jsonb not null,
  manifest jsonb,
  content_hash text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);
alter table funding.application_snapshots enable row level security;
alter table funding.application_snapshots force row level security;
grant select, insert on funding.application_snapshots to authenticated;  -- intentionally NO update/delete
create policy application_snapshots_sel on funding.application_snapshots
  for select to authenticated
  using ((select private.has_permission(organization_id, 'funding.read')) and (select private.is_mfa()));
create policy application_snapshots_ins on funding.application_snapshots
  for insert to authenticated
  with check ((select private.has_permission(organization_id, 'funding.write')) and (select private.is_mfa()));
create trigger application_snapshots_audit
  after insert or update or delete on funding.application_snapshots
  for each row execute function administration.tg_write_audit();
create index application_snapshots_app_idx on funding.application_snapshots (application_id);

-- Seed editable starter templates (versioned; admins edit via the templates module).
insert into funding.proposal_templates (program_key, name, sections) values
  ('NSF_SBIR', 'NSF SBIR Phase I', '[
    {"section_key":"project_summary","title":"Project Summary","word_limit":200,"sort":1,"instructions":"Overview, intellectual merit, broader impacts."},
    {"section_key":"project_description","title":"Project Description","char_limit":null,"sort":2,"instructions":"Technical objectives, approach, commercial potential (max 15 pages)."},
    {"section_key":"commercialization","title":"Commercialization Plan","sort":3,"instructions":"Market opportunity, competition, revenue model."},
    {"section_key":"references","title":"References Cited","sort":4,"instructions":""}
  ]'::jsonb),
  ('DARPA', 'DARPA Proposal', '[
    {"section_key":"executive_summary","title":"Executive Summary","sort":1,"instructions":""},
    {"section_key":"technical_approach","title":"Technical Approach","sort":2,"instructions":"Innovation, feasibility, risks."},
    {"section_key":"management_plan","title":"Management Plan","sort":3,"instructions":"Schedule, milestones, team."},
    {"section_key":"cost_summary","title":"Cost Summary","sort":4,"instructions":""}
  ]'::jsonb),
  ('TEDCO', 'TEDCO Funding', '[
    {"section_key":"company_overview","title":"Company Overview","sort":1,"instructions":""},
    {"section_key":"technology","title":"Technology & Innovation","sort":2,"instructions":""},
    {"section_key":"market","title":"Market & Commercialization","sort":3,"instructions":""},
    {"section_key":"budget_narrative","title":"Budget Narrative","sort":4,"instructions":""}
  ]'::jsonb),
  ('MONTGOMERY', 'Montgomery County Funding', '[
    {"section_key":"summary","title":"Project Summary","sort":1,"instructions":""},
    {"section_key":"impact","title":"Local Economic Impact","sort":2,"instructions":""},
    {"section_key":"budget_narrative","title":"Budget Narrative","sort":3,"instructions":""}
  ]'::jsonb)
on conflict do nothing;
