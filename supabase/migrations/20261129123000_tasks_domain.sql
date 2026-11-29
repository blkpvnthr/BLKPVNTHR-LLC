-- Administrative Tasks: a standard record table + its own permissions, so the
-- Overview > Tasks nav item and the dashboard "administrative tasks" metric are
-- backed by real data (not fabricated). Secured/audited/indexed via apply_record_table.
insert into core.permissions (key, description) values
  ('tasks.read',  'View administrative tasks'),
  ('tasks.write', 'Create and manage administrative tasks')
on conflict (key) do nothing;

insert into core.role_permissions (role_key, permission_key) values
  ('owner','tasks.read'), ('owner','tasks.write'),
  ('administrator','tasks.read'), ('administrator','tasks.write'),
  ('finance_manager','tasks.read'), ('finance_manager','tasks.write'),
  ('research_manager','tasks.read'), ('research_manager','tasks.write'),
  ('legal_reviewer','tasks.read'), ('legal_reviewer','tasks.write'),
  ('auditor','tasks.read')
on conflict do nothing;

create table administration.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references core.organizations (id) default '0b1c0000-0000-0000-0000-000000000001',
  title text not null,
  description text,
  task_type text not null default 'general',           -- general | compliance | filing | funding | review | other
  priority text not null default 'normal',             -- low | normal | high | urgent
  task_status text not null default 'open',             -- open | in_progress | blocked | done
  assignee text,
  due_date date,
  related_module text,
  notes text,
  status core.record_status not null default 'active',
  created_at timestamptz not null default now(), created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz, deleted_by uuid references auth.users (id) on delete set null,
  row_version integer not null default 1
);

select private.apply_record_table('administration', 'tasks', 'tasks.read', 'tasks.write');
create index tasks_due_idx on administration.tasks (due_date) where deleted_at is null;
