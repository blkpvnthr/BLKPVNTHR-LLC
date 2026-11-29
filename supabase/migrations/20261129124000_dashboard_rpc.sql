-- Database-driven admin dashboard. SECURITY INVOKER: every aggregate runs under
-- the caller's RLS, so metrics reflect exactly what the caller is authorized to see
-- (no fabrication, no privilege bypass). Returns one jsonb blob the UI renders.
create or replace function public.admin_dashboard()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'generated_at', now(),
    'documents', jsonb_build_object(
      'total',    (select count(*) from documents.documents where deleted_at is null),
      'approved', (select count(*) from documents.documents where deleted_at is null and approval_status = 'approved'),
      'missing',  (select count(*) from documents.documents where deleted_at is null and approval_status = 'missing'),
      'expired',  (select count(*) from documents.documents where deleted_at is null and expiration_date is not null and expiration_date < current_date)
    ),
    'federal_registrations', jsonb_build_object(
      'total',        (select count(*) from corporate.federal_registrations where deleted_at is null),
      'active',       (select count(*) from corporate.federal_registrations where deleted_at is null and registration_status = 'active'),
      'expiring_60d', (select count(*) from corporate.federal_registrations where deleted_at is null and expiration_date between current_date and current_date + 60),
      'by_status',    (select coalesce(jsonb_object_agg(registration_status, c), '{}') from (select registration_status, count(*) c from corporate.federal_registrations where deleted_at is null group by 1) x)
    ),
    'compliance', jsonb_build_object(
      'open',    (select count(*) from corporate.compliance_obligations where deleted_at is null and obligation_status in ('open','in_progress')),
      'overdue', (select count(*) from corporate.compliance_obligations where deleted_at is null and obligation_status <> 'satisfied' and due_date < current_date),
      'due_30d', (select count(*) from corporate.compliance_obligations where deleted_at is null and due_date between current_date and current_date + 30)
    ),
    'funding', jsonb_build_object(
      'opportunities_open', (select count(*) from funding.funding_opportunities where deleted_at is null and opportunity_status in ('identified','watching','preparing')),
      'active_applications',(select count(*) from funding.funding_applications where deleted_at is null and application_status in ('draft','in_review','submitted')),
      'requested_total',    (select coalesce(sum(requested_amount),0)::text from funding.funding_applications where deleted_at is null),
      'awarded_total',      (select coalesce(sum(award_amount),0)::text from funding.awards where deleted_at is null and award_status in ('active','completed')),
      'reports_due_30d',    (select count(*) from funding.awards where deleted_at is null and next_report_due between current_date and current_date + 30)
    ),
    'finance', jsonb_build_object(
      'expenditures', (select coalesce(sum(amount),0)::text from finance.financial_records where deleted_at is null and record_type = 'expense'),
      'revenue',      (select coalesce(sum(amount),0)::text from finance.financial_records where deleted_at is null and record_type = 'revenue')
    ),
    'research_programs', jsonb_build_object(
      'total',     (select count(*) from research.programs where deleted_at is null),
      'by_status', (select coalesce(jsonb_object_agg(program_status, c), '{}') from (select program_status, count(*) c from research.programs where deleted_at is null group by 1) x)
    ),
    'tasks', jsonb_build_object(
      'open',    (select count(*) from administration.tasks where deleted_at is null and task_status in ('open','in_progress')),
      'overdue', (select count(*) from administration.tasks where deleted_at is null and task_status <> 'done' and due_date < current_date),
      'by_status',(select coalesce(jsonb_object_agg(task_status, c), '{}') from (select task_status, count(*) c from administration.tasks where deleted_at is null group by 1) x)
    ),
    'recent_documents', (select coalesce(jsonb_agg(jsonb_build_object('event', event_type, 'table', entity_table, 'at', created_at) order by created_at desc), '[]')
      from (select event_type, entity_table, created_at from administration.audit_logs where entity_schema = 'documents' order by created_at desc limit 5) x),
    'recent_activity', (select coalesce(jsonb_agg(jsonb_build_object('event', event_type, 'schema', entity_schema, 'table', entity_table, 'at', created_at) order by created_at desc), '[]')
      from (select event_type, entity_schema, entity_table, created_at from administration.audit_logs order by created_at desc limit 10) x),
    'upcoming_deadlines', (
      select coalesce(jsonb_agg(d), '[]') from (
        select d from (
          select jsonb_build_object('kind','Registration','label',authority,'date',coalesce(renewal_date,expiration_date)) d
            from corporate.federal_registrations where deleted_at is null and coalesce(renewal_date,expiration_date) between current_date and current_date + 60
          union all
          select jsonb_build_object('kind','Compliance','label',title,'date',due_date)
            from corporate.compliance_obligations where deleted_at is null and due_date between current_date and current_date + 60
          union all
          select jsonb_build_object('kind','Opportunity','label',title,'date',close_date)
            from funding.funding_opportunities where deleted_at is null and close_date between current_date and current_date + 60
          union all
          select jsonb_build_object('kind','Award report','label',title,'date',next_report_due)
            from funding.awards where deleted_at is null and next_report_due between current_date and current_date + 60
          union all
          select jsonb_build_object('kind','Task','label',title,'date',due_date)
            from administration.tasks where deleted_at is null and due_date between current_date and current_date + 60
        ) rows
        where d->>'date' is not null
        order by d->>'date'
        limit 15
      ) z
    )
  );
$$;

revoke all on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;
