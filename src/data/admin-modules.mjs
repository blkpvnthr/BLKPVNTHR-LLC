/**
 * Single source of truth for administrative record modules.
 *
 * - `scripts/build.mjs` generates a page per module (site/admin/<slug>.html) and
 *   the nav data (site/admin/assets/modules.js).
 * - `api/_lib/resources.js` builds the server gateway registry from the same data.
 * Adding a module = add a DB table (via a domain migration using
 * private.apply_record_table) + one entry here. No framework code changes.
 *
 * NAV is the full specification hierarchy; modules not yet implemented render as
 * "coming soon" (never dead links). Each MODULE entry wires a slug to a resource.
 */

export const NAV = [
  [
    'Overview',
    [
      ['Dashboard', ''],
      ['Grant Readiness', 'grant-readiness'],
      ['Readiness Requirements', 'readiness-requirements'],
      ['Calendar', 'calendar'],
      ['Tasks', 'tasks'],
      ['Notifications', 'notifications']
    ]
  ],
  [
    'Corporate',
    [
      ['Corporate Governance', 'corporate-governance'],
      ['Financial Records', 'financial-records'],
      ['Federal Registrations', 'federal-registrations'],
      ['Intellectual Property', 'intellectual-property'],
      ['Research Personnel', 'research-personnel']
    ]
  ],
  [
    'Research & Development',
    [
      ['Research Programs', 'research-programs'],
      ['STRIX', 'strix'],
      ['C-Engine', 'c-engine'],
      ['AFIIS', 'afiis'],
      ['ATLAS', 'atlas']
    ]
  ],
  ['Commercialization', [['Commercialization', 'commercialization']]],
  [
    'Capital & Funding',
    [
      ['Capital Dashboard', 'capital-dashboard'],
      ['Financing Comparison', 'financing-compare'],
      ['Legal Entities', 'legal-entities'],
      ['Funding Institutions', 'institutions'],
      ['Financing Products', 'financing-products'],
      ['Funding Requests', 'funding-requests'],
      ['Lender Matches', 'lender-matches'],
      ['Loan Applications', 'loan-applications'],
      ['Financing Offers', 'financing-offers'],
      ['Disbursements', 'disbursements'],
      ['Financing Obligations', 'financing-obligations'],
      ['Capital Allocations', 'capital-allocations']
    ]
  ],
  [
    'Funding',
    [
      ['Funding Opportunities', 'funding-opportunities'],
      ['Funding Applications', 'funding-applications'],
      ['Application Workspace', 'application-workspace'],
      ['Awards & Reporting', 'awards']
    ]
  ],
  [
    'Administration',
    [
      ['Document Vault', 'document-vault'],
      ['Retention Policies', 'retention-policies'],
      ['Legal Holds', 'legal-holds'],
      ['Reports & Exports', 'reports'],
      ['Audit Logs', 'audit-logs'],
      ['Settings', 'settings']
    ]
  ]
];

export const MODULES = [
  {
    slug: 'corporate-governance',
    title: 'Corporate Governance',
    subtitle: 'Formation documents, resolutions, agreements, and governance records.',
    schema: 'corporate',
    table: 'governance_records',
    read: 'governance.read',
    write: 'governance.write',
    filters: ['approval_status', 'record_type'],
    columns: [
      {
        key: 'title',
        label: 'Title',
        type: 'text',
        required: true,
        table: true,
        searchable: true,
        sortable: true
      },
      {
        key: 'record_type',
        label: 'Type',
        type: 'select',
        options: [
          'articles',
          'operating_agreement',
          'resolution',
          'certificate',
          'ein',
          'bylaws',
          'other'
        ],
        table: true,
        sortable: true
      },
      {
        key: 'approval_status',
        label: 'Approval',
        type: 'select',
        options: ['draft', 'under_review', 'approved', 'requires_revision'],
        table: true,
        sortable: true
      },
      { key: 'effective_date', label: 'Effective', type: 'date', table: true, sortable: true },
      { key: 'renewal_date', label: 'Renewal', type: 'date', table: true, sortable: true },
      { key: 'reference', label: 'Reference', type: 'text', searchable: true },
      { key: 'description', label: 'Description', type: 'textarea', searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'federal-registrations',
    title: 'Federal Registrations',
    subtitle: 'SAM.gov, UEI, CAGE, SBIR and state registrations, with renewal tracking.',
    schema: 'corporate',
    table: 'federal_registrations',
    read: 'registrations.read',
    write: 'registrations.write',
    filters: ['registration_status'],
    columns: [
      {
        key: 'authority',
        label: 'Authority',
        type: 'text',
        required: true,
        table: true,
        searchable: true,
        sortable: true
      },
      { key: 'registration_type', label: 'Type', type: 'text', table: true },
      {
        key: 'registration_identifier',
        label: 'Identifier',
        type: 'text',
        table: true,
        searchable: true
      },
      {
        key: 'registration_status',
        label: 'Status',
        type: 'select',
        options: ['not_registered', 'pending', 'active', 'expired'],
        table: true,
        sortable: true
      },
      { key: 'effective_date', label: 'Effective', type: 'date' },
      { key: 'expiration_date', label: 'Expiration', type: 'date', table: true, sortable: true },
      { key: 'renewal_date', label: 'Renewal', type: 'date', table: true, sortable: true },
      { key: 'verification_date', label: 'Verified', type: 'date' },
      { key: 'official_source', label: 'Official source', type: 'text', searchable: true },
      { key: 'responsible_party', label: 'Responsible party', type: 'text', searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'financial-records',
    title: 'Financial Records',
    subtitle: 'Invoices, expenses, revenue, accounts, budgets and tax records.',
    schema: 'finance',
    table: 'financial_records',
    read: 'finance.read',
    write: 'finance.write',
    filters: ['finance_status', 'record_type'],
    columns: [
      { key: 'title', label: 'Title', type: 'text', required: true, table: true, searchable: true, sortable: true },
      {
        key: 'record_type',
        label: 'Type',
        type: 'select',
        options: ['invoice', 'expense', 'revenue', 'account', 'budget', 'tax', 'statement', 'other'],
        table: true,
        sortable: true
      },
      { key: 'amount', label: 'Amount', type: 'number', money: true, table: true, sortable: true },
      { key: 'currency', label: 'Currency', type: 'text' },
      { key: 'counterparty', label: 'Counterparty', type: 'text', table: true, searchable: true },
      { key: 'transaction_date', label: 'Date', type: 'date', table: true, sortable: true },
      { key: 'period', label: 'Period', type: 'text', searchable: true },
      {
        key: 'finance_status',
        label: 'Status',
        type: 'select',
        options: ['recorded', 'pending', 'reconciled', 'disputed'],
        table: true,
        sortable: true
      },
      { key: 'reference', label: 'Reference', type: 'text', searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'intellectual-property',
    title: 'Intellectual Property',
    subtitle: 'Patents, trademarks, copyrights and trade secrets, with status and renewals.',
    schema: 'corporate',
    table: 'ip_assets',
    read: 'ip.read',
    write: 'ip.write',
    filters: ['ip_status', 'ip_type'],
    columns: [
      { key: 'title', label: 'Title', type: 'text', required: true, table: true, searchable: true, sortable: true },
      {
        key: 'ip_type',
        label: 'Type',
        type: 'select',
        options: ['patent', 'provisional', 'trademark', 'copyright', 'trade_secret', 'other'],
        table: true,
        sortable: true
      },
      {
        key: 'ip_status',
        label: 'Status',
        type: 'select',
        options: ['conception', 'disclosed', 'filed', 'pending', 'granted', 'abandoned', 'expired'],
        table: true,
        sortable: true
      },
      { key: 'jurisdiction', label: 'Jurisdiction', type: 'text', table: true, searchable: true },
      { key: 'application_number', label: 'Application #', type: 'text', searchable: true },
      { key: 'registration_number', label: 'Registration #', type: 'text', searchable: true },
      { key: 'filing_date', label: 'Filed', type: 'date', table: true, sortable: true },
      { key: 'grant_date', label: 'Granted', type: 'date', sortable: true },
      { key: 'expiration_date', label: 'Expires', type: 'date', table: true, sortable: true },
      { key: 'inventors', label: 'Inventors', type: 'text', searchable: true },
      { key: 'owner_of_record', label: 'Owner of record', type: 'text', searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'research-personnel',
    title: 'Research Personnel',
    subtitle: 'Investigators, staff, advisors and contractors supporting research.',
    schema: 'research',
    table: 'personnel',
    read: 'personnel.read',
    write: 'personnel.write',
    filters: ['engagement_status', 'personnel_type'],
    columns: [
      { key: 'full_name', label: 'Name', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'role_title', label: 'Role', type: 'text', table: true, searchable: true },
      {
        key: 'personnel_type',
        label: 'Type',
        type: 'select',
        options: ['staff', 'pi', 'co_pi', 'advisor', 'contractor', 'student'],
        table: true,
        sortable: true
      },
      { key: 'affiliation', label: 'Affiliation', type: 'text', table: true, searchable: true },
      { key: 'email', label: 'Email', type: 'text', searchable: true },
      { key: 'orcid', label: 'ORCID', type: 'text', searchable: true },
      { key: 'clearance', label: 'Clearance', type: 'text' },
      {
        key: 'engagement_status',
        label: 'Status',
        type: 'select',
        options: ['active', 'inactive', 'prospective'],
        table: true,
        sortable: true
      },
      { key: 'start_date', label: 'Start', type: 'date', table: true, sortable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'research-programs',
    title: 'Research Programs',
    subtitle: 'All research initiatives and proprietary technology programs.',
    schema: 'research',
    table: 'programs',
    resource: 'research.programs',
    read: 'research.read',
    write: 'research.write',
    filters: ['program_status', 'program_code'],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true, table: true, searchable: true, sortable: true },
      {
        key: 'program_code',
        label: 'Initiative',
        type: 'select',
        options: ['STRIX', 'C_ENGINE', 'AFIIS', 'ATLAS', 'GENERAL'],
        table: true,
        sortable: true
      },
      { key: 'category', label: 'Category', type: 'text', table: true, searchable: true },
      { key: 'trl', label: 'TRL', type: 'number', table: true, sortable: true },
      { key: 'lead', label: 'Lead', type: 'text', table: true, searchable: true },
      {
        key: 'program_status',
        label: 'Status',
        type: 'select',
        options: ['concept', 'active', 'paused', 'completed', 'archived'],
        table: true,
        sortable: true
      },
      { key: 'start_date', label: 'Start', type: 'date', sortable: true },
      { key: 'target_date', label: 'Target', type: 'date', table: true, sortable: true },
      { key: 'summary', label: 'Summary', type: 'textarea', searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  ...['STRIX', 'C_ENGINE', 'AFIIS', 'ATLAS'].map((code) => {
    const slug = { STRIX: 'strix', C_ENGINE: 'c-engine', AFIIS: 'afiis', ATLAS: 'atlas' }[code];
    const title = { STRIX: 'STRIX', C_ENGINE: 'C-Engine', AFIIS: 'AFIIS', ATLAS: 'ATLAS' }[code];
    return {
      slug,
      title,
      subtitle: `${title} program records — milestones, status and technology readiness.`,
      schema: 'research',
      table: 'programs',
      resource: `research.programs:${slug}`,
      read: 'research.read',
      write: 'research.write',
      scope: { program_code: code },
      filters: ['program_status'],
      columns: [
        { key: 'name', label: 'Name', type: 'text', required: true, table: true, searchable: true, sortable: true },
        { key: 'category', label: 'Category', type: 'text', table: true, searchable: true },
        { key: 'trl', label: 'TRL', type: 'number', table: true, sortable: true },
        { key: 'lead', label: 'Lead', type: 'text', table: true, searchable: true },
        {
          key: 'program_status',
          label: 'Status',
          type: 'select',
          options: ['concept', 'active', 'paused', 'completed', 'archived'],
          table: true,
          sortable: true
        },
        { key: 'start_date', label: 'Start', type: 'date', sortable: true },
        { key: 'target_date', label: 'Target', type: 'date', table: true, sortable: true },
        { key: 'summary', label: 'Summary', type: 'textarea', searchable: true },
        { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
      ]
    };
  }),
  {
    slug: 'commercialization',
    title: 'Commercialization',
    subtitle: 'Licensing, spinouts, partnerships and market initiatives.',
    schema: 'commercialization',
    table: 'commercialization_records',
    read: 'commercialization.read',
    write: 'commercialization.write',
    filters: ['commercialization_status', 'initiative_type'],
    columns: [
      { key: 'title', label: 'Title', type: 'text', required: true, table: true, searchable: true, sortable: true },
      {
        key: 'initiative_type',
        label: 'Type',
        type: 'select',
        options: ['license', 'spinout', 'partnership', 'product', 'market_study', 'other'],
        table: true,
        sortable: true
      },
      {
        key: 'commercialization_status',
        label: 'Status',
        type: 'select',
        options: ['exploring', 'in_negotiation', 'active', 'on_hold', 'closed'],
        table: true,
        sortable: true
      },
      { key: 'market', label: 'Market', type: 'text', table: true, searchable: true },
      { key: 'partner', label: 'Partner', type: 'text', table: true, searchable: true },
      { key: 'estimated_value', label: 'Est. value', type: 'number', money: true, table: true, sortable: true },
      { key: 'target_date', label: 'Target', type: 'date', table: true, sortable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'funding-opportunities',
    title: 'Funding Opportunities',
    subtitle: 'Solicitations and funding programs tracked for fit and deadlines.',
    schema: 'funding',
    table: 'funding_opportunities',
    read: 'funding.read',
    write: 'funding.write',
    filters: ['opportunity_status', 'agency'],
    columns: [
      { key: 'title', label: 'Title', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'agency', label: 'Agency', type: 'text', table: true, searchable: true, sortable: true },
      { key: 'program', label: 'Program', type: 'text', table: true, searchable: true },
      { key: 'solicitation_number', label: 'Solicitation #', type: 'text', searchable: true },
      {
        key: 'opportunity_status',
        label: 'Status',
        type: 'select',
        options: ['identified', 'watching', 'preparing', 'submitted', 'closed'],
        table: true,
        sortable: true
      },
      { key: 'award_ceiling', label: 'Ceiling', type: 'number', money: true, table: true, sortable: true },
      { key: 'open_date', label: 'Opens', type: 'date', sortable: true },
      { key: 'close_date', label: 'Closes', type: 'date', table: true, sortable: true },
      { key: 'fit_score', label: 'Fit', type: 'number', table: true, sortable: true },
      { key: 'url', label: 'URL', type: 'text' },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'funding-applications',
    title: 'Funding Applications',
    subtitle: 'Proposals in preparation, under review, submitted or decided.',
    schema: 'funding',
    table: 'funding_applications',
    read: 'funding.read',
    write: 'funding.write',
    filters: ['application_status', 'agency'],
    columns: [
      { key: 'title', label: 'Title', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'agency', label: 'Agency', type: 'text', table: true, searchable: true, sortable: true },
      { key: 'program', label: 'Program', type: 'text', table: true, searchable: true },
      { key: 'solicitation_number', label: 'Solicitation #', type: 'text', searchable: true },
      {
        key: 'application_status',
        label: 'Status',
        type: 'select',
        options: ['draft', 'in_review', 'submitted', 'awarded', 'rejected', 'withdrawn'],
        table: true,
        sortable: true
      },
      { key: 'requested_amount', label: 'Requested', type: 'number', money: true, table: true, sortable: true },
      { key: 'pi_name', label: 'PI', type: 'text', table: true, searchable: true },
      { key: 'submission_date', label: 'Submitted', type: 'date', table: true, sortable: true },
      { key: 'decision_date', label: 'Decision', type: 'date', sortable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'awards',
    title: 'Awards & Reporting',
    subtitle: 'Active and historical awards with reporting deadlines.',
    schema: 'funding',
    table: 'awards',
    read: 'awards.read',
    write: 'awards.write',
    filters: ['award_status', 'award_type'],
    columns: [
      { key: 'title', label: 'Title', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'agency', label: 'Agency', type: 'text', table: true, searchable: true, sortable: true },
      { key: 'award_number', label: 'Award #', type: 'text', table: true, searchable: true },
      {
        key: 'award_type',
        label: 'Type',
        type: 'select',
        options: ['grant', 'contract', 'cooperative_agreement'],
        table: true,
        sortable: true
      },
      {
        key: 'award_status',
        label: 'Status',
        type: 'select',
        options: ['active', 'completed', 'terminated', 'closeout'],
        table: true,
        sortable: true
      },
      { key: 'award_amount', label: 'Amount', type: 'number', money: true, table: true, sortable: true },
      { key: 'pi_name', label: 'PI', type: 'text', table: true, searchable: true },
      { key: 'start_date', label: 'Start', type: 'date', sortable: true },
      { key: 'end_date', label: 'End', type: 'date', table: true, sortable: true },
      { key: 'next_report_due', label: 'Next report', type: 'date', table: true, sortable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'tasks',
    title: 'Tasks',
    subtitle: 'Administrative tasks, deadlines and follow-ups.',
    schema: 'administration',
    table: 'tasks',
    read: 'tasks.read',
    write: 'tasks.write',
    filters: ['task_status', 'priority'],
    columns: [
      { key: 'title', label: 'Title', type: 'text', required: true, table: true, searchable: true, sortable: true },
      {
        key: 'task_type',
        label: 'Type',
        type: 'select',
        options: ['general', 'compliance', 'filing', 'funding', 'review', 'other'],
        table: true,
        sortable: true
      },
      {
        key: 'priority',
        label: 'Priority',
        type: 'select',
        options: ['low', 'normal', 'high', 'urgent'],
        table: true,
        sortable: true
      },
      {
        key: 'task_status',
        label: 'Status',
        type: 'select',
        options: ['open', 'in_progress', 'blocked', 'done'],
        table: true,
        sortable: true
      },
      { key: 'assignee', label: 'Assignee', type: 'text', table: true, searchable: true },
      { key: 'due_date', label: 'Due', type: 'date', table: true, sortable: true },
      { key: 'related_module', label: 'Related', type: 'text', searchable: true },
      { key: 'description', label: 'Description', type: 'textarea', searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'readiness-requirements',
    title: 'Readiness Requirements',
    subtitle: 'Configurable baseline and solicitation-specific grant requirements.',
    schema: 'administration',
    table: 'readiness_requirements',
    read: 'readiness.read',
    write: 'readiness.write',
    filters: ['requirement_type'],
    columns: [
      { key: 'name', label: 'Requirement', type: 'text', required: true, table: true, searchable: true, sortable: true },
      {
        key: 'requirement_type',
        label: 'Type',
        type: 'select',
        options: ['document', 'registration', 'obligation', 'custom'],
        table: true,
        sortable: true
      },
      { key: 'reference_key', label: 'Checks (category / authority)', type: 'text', table: true, searchable: true },
      { key: 'solicitation', label: 'Solicitation (blank = baseline)', type: 'text', table: true, searchable: true },
      { key: 'category', label: 'Category', type: 'text', table: true },
      { key: 'guidance', label: 'Guidance', type: 'textarea', searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'audit-logs',
    title: 'Audit Logs',
    subtitle: 'Read-only, append-only record of every administrative mutation and export.',
    schema: 'administration',
    table: 'audit_logs',
    resource: 'administration.audit_logs',
    read: 'audit.read',
    readonly: true,
    appendOnly: true,
    filters: ['event_type'],
    columns: [
      { key: 'created_at', label: 'Time', type: 'datetime', table: true, sortable: true },
      {
        key: 'event_type',
        label: 'Event',
        type: 'select',
        options: ['create', 'update', 'archive', 'restore', 'delete', 'export'],
        table: true,
        sortable: true,
        searchable: true
      },
      { key: 'entity_schema', label: 'Schema', type: 'text', table: true },
      { key: 'entity_table', label: 'Entity', type: 'text', table: true, sortable: true, searchable: true },
      { key: 'entity_id', label: 'Record', type: 'text', table: true, searchable: true },
      { key: 'actor_user_id', label: 'Actor', type: 'text', table: true, searchable: true },
      { key: 'outcome', label: 'Outcome', type: 'text', table: true },
      { key: 'before', label: 'Before', type: 'json' },
      { key: 'after', label: 'After', type: 'json' }
    ]
  },
  {
    slug: 'legal-entities', title: 'Legal Entities', subtitle: 'Legal entities and subsidiaries.',
    schema: 'funding', table: 'legal_entities', read: 'funding.read', write: 'funding.write',
    filters: ['entity_type'],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'entity_type', label: 'Type', type: 'select', options: ['llc', 'c_corp', 's_corp', 'partnership', 'other'], table: true, sortable: true },
      { key: 'ein', label: 'EIN', type: 'text', searchable: true },
      { key: 'state_of_formation', label: 'State', type: 'text', table: true },
      { key: 'formation_date', label: 'Formed', type: 'date', table: true, sortable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'institutions', title: 'Funding Institutions', subtitle: 'Banks, CDFIs, microloan intermediaries, accelerators and agencies.',
    schema: 'funding', table: 'institutions', read: 'funding.read', write: 'funding.write',
    filters: ['institution_type', 'verification_status'],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'institution_type', label: 'Type', type: 'select', options: ['bank', 'cdfi', 'microloan_intermediary', 'accelerator', 'agency', 'investor', 'other'], table: true, sortable: true },
      { key: 'verification_status', label: 'Verification', type: 'select', options: ['unverified', 'pending', 'verified'], table: true, sortable: true },
      { key: 'contact_name', label: 'Contact', type: 'text', table: true, searchable: true },
      { key: 'contact_email', label: 'Email', type: 'text', searchable: true },
      { key: 'website', label: 'Website', type: 'text' },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'financing-products', title: 'Financing Products', subtitle: 'Loan and financing products offered by institutions.',
    schema: 'funding', table: 'financing_products', read: 'funding.read', write: 'funding.write',
    filters: ['product_type'],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'product_type', label: 'Type', type: 'select', options: ['term_loan', 'line_of_credit', 'sba_microloan', 'sba_7a', 'grant', 'revenue_based', 'equity', 'other'], table: true, sortable: true },
      { key: 'min_amount_cents', label: 'Min (cents)', type: 'number', table: true },
      { key: 'max_amount_cents', label: 'Max (cents)', type: 'number', table: true },
      { key: 'rate_apr', label: 'Rate APR %', type: 'number', table: true },
      { key: 'term_months', label: 'Term (mo)', type: 'number', table: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'funding-requests', title: 'Funding Requests', subtitle: 'Capital requests and their use of funds.',
    schema: 'funding', table: 'funding_requests', read: 'funding.read', write: 'funding.write',
    filters: ['request_status'],
    columns: [
      { key: 'title', label: 'Title', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'amount_requested_cents', label: 'Requested (cents)', type: 'number', table: true, sortable: true },
      { key: 'request_status', label: 'Status', type: 'select', options: ['draft', 'open', 'matched', 'applied', 'funded', 'closed'], table: true, sortable: true },
      { key: 'purpose', label: 'Purpose', type: 'text', searchable: true },
      { key: 'use_of_funds', label: 'Use of funds', type: 'textarea', searchable: true },
      { key: 'target_date', label: 'Target', type: 'date', table: true, sortable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'lender-matches', title: 'Lender Matches', subtitle: 'Identified prospects (not applications or approvals).',
    schema: 'funding', table: 'lender_matches', read: 'funding.read', write: 'funding.write',
    filters: ['match_status'],
    columns: [
      { key: 'match_status', label: 'Status', type: 'select', options: ['identified', 'lender_matched', 'contacted', 'advanced', 'declined'], table: true, sortable: true },
      { key: 'estimated_amount_cents', label: 'Est. amount (cents)', type: 'number', table: true },
      { key: 'estimated_rate_apr', label: 'Est. rate %', type: 'number', table: true },
      { key: 'fit_notes', label: 'Fit notes', type: 'textarea', searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'loan-applications', title: 'Loan Applications', subtitle: 'Formal financing applications and decisions.',
    schema: 'funding', table: 'loan_applications', read: 'funding.read', write: 'funding.write',
    filters: ['application_status'],
    columns: [
      { key: 'application_status', label: 'Status', type: 'select', options: ['draft', 'submitted', 'in_review', 'approved', 'declined', 'withdrawn'], table: true, sortable: true },
      { key: 'amount_cents', label: 'Amount (cents)', type: 'number', table: true, sortable: true },
      { key: 'reference_number', label: 'Reference', type: 'text', table: true, searchable: true },
      { key: 'submitted_date', label: 'Submitted', type: 'date', table: true, sortable: true },
      { key: 'decision_date', label: 'Decision', type: 'date', table: true, sortable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'financing-offers', title: 'Financing Offers', subtitle: 'Offers received, for comparison and acceptance.',
    schema: 'funding', table: 'financing_offers', read: 'funding.read', write: 'funding.write',
    filters: ['offer_status'],
    columns: [
      { key: 'offer_status', label: 'Status', type: 'select', options: ['received', 'accepted', 'declined', 'expired'], table: true, sortable: true },
      { key: 'amount_cents', label: 'Amount (cents)', type: 'number', table: true, sortable: true },
      { key: 'rate_apr', label: 'Rate APR %', type: 'number', table: true, sortable: true },
      { key: 'term_months', label: 'Term (mo)', type: 'number', table: true },
      { key: 'fees_cents', label: 'Fees (cents)', type: 'number', table: true },
      { key: 'expires_date', label: 'Expires', type: 'date', table: true, sortable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'disbursements', title: 'Disbursements', subtitle: 'Funds disbursed against accepted offers or awards.',
    schema: 'funding', table: 'disbursements', read: 'funding.read', write: 'funding.write',
    filters: [],
    columns: [
      { key: 'amount_cents', label: 'Amount (cents)', type: 'number', required: true, table: true, sortable: true },
      { key: 'disbursed_date', label: 'Date', type: 'date', table: true, sortable: true },
      { key: 'reference_number', label: 'Reference', type: 'text', table: true, searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'financing-obligations', title: 'Financing Obligations', subtitle: 'Outstanding repayment obligations.',
    schema: 'funding', table: 'financing_obligations', read: 'funding.read', write: 'funding.write',
    filters: ['obligation_status'],
    columns: [
      { key: 'lender', label: 'Lender', type: 'text', table: true, searchable: true },
      { key: 'obligation_status', label: 'Status', type: 'select', options: ['active', 'paid', 'default', 'restructured'], table: true, sortable: true },
      { key: 'principal_cents', label: 'Principal (cents)', type: 'number', table: true, sortable: true },
      { key: 'outstanding_cents', label: 'Outstanding (cents)', type: 'number', table: true, sortable: true },
      { key: 'rate_apr', label: 'Rate APR %', type: 'number', table: true },
      { key: 'next_payment_date', label: 'Next payment', type: 'date', table: true, sortable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'retention-policies', title: 'Retention Policies', subtitle: 'Configurable records retention requirements.',
    schema: 'administration', table: 'retention_policies', read: 'retention.read', write: 'retention.write',
    filters: ['record_classification', 'retention_start_event'],
    columns: [
      { key: 'name', label: 'Policy', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'record_classification', label: 'Class', type: 'select', options: ['corporate', 'financial', 'funding_application', 'document_version', 'research', 'submission_snapshot', 'document', 'other'], table: true, sortable: true },
      { key: 'legal_entity', label: 'Entity', type: 'text', table: true, searchable: true },
      { key: 'retention_start_event', label: 'Start event', type: 'select', options: ['creation', 'fiscal_year_end', 'closure', 'award_date', 'custom'], table: true },
      { key: 'min_retention_months', label: 'Min months', type: 'number', table: true, sortable: true },
      { key: 'expiration_date', label: 'Expires', type: 'date', table: true, sortable: true },
      { key: 'legal_reference', label: 'Legal ref', type: 'text', searchable: true },
      { key: 'contractual_reference', label: 'Contract ref', type: 'text', searchable: true },
      { key: 'exceptions', label: 'Exceptions', type: 'textarea', searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'legal-holds', title: 'Legal Holds', subtitle: 'Litigation/compliance holds protecting records from deletion.',
    schema: 'administration', table: 'legal_holds', read: 'legalhold.read', write: 'legalhold.write',
    filters: ['hold_status'],
    columns: [
      { key: 'name', label: 'Hold', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'hold_status', label: 'Status', type: 'select', options: ['active', 'released'], table: true, sortable: true },
      { key: 'reason', label: 'Reason', type: 'textarea', searchable: true },
      { key: 'responsible_party', label: 'Responsible', type: 'text', table: true, searchable: true },
      { key: 'effective_date', label: 'Effective', type: 'date', table: true, sortable: true },
      { key: 'release_date', label: 'Released', type: 'date', table: true },
      { key: 'release_authorized_by', label: 'Release auth', type: 'text' },
      { key: 'evidence', label: 'Evidence', type: 'textarea', searchable: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  },
  {
    slug: 'legal-hold-items', title: 'Legal Hold Items', subtitle: 'Records and document versions protected by a legal hold.',
    schema: 'administration', table: 'legal_hold_items', read: 'legalhold.read', write: 'legalhold.write',
    filters: ['entity_table'],
    columns: [
      { key: 'entity_schema', label: 'Schema', type: 'text', required: true, table: true, searchable: true },
      { key: 'entity_table', label: 'Entity', type: 'text', required: true, table: true, searchable: true, sortable: true },
      { key: 'record_id', label: 'Record ID', type: 'text', required: true, table: true, searchable: true }
    ]
  },
  {
    slug: 'capital-allocations', title: 'Capital Allocations', subtitle: 'Allocation of capital to initiatives (projected vs actual).',
    schema: 'funding', table: 'capital_allocations', read: 'funding.read', write: 'funding.write',
    filters: ['fund_type'],
    columns: [
      { key: 'initiative', label: 'Initiative', type: 'text', table: true, searchable: true },
      { key: 'category', label: 'Category', type: 'text', table: true, searchable: true },
      { key: 'amount_cents', label: 'Amount (cents)', type: 'number', table: true, sortable: true },
      { key: 'fund_type', label: 'Fund type', type: 'select', options: ['unrestricted', 'restricted'], table: true, sortable: true },
      { key: 'period_label', label: 'Period', type: 'text', table: true },
      { key: 'notes', label: 'Notes', type: 'textarea', searchable: true }
    ]
  }
];

// Bespoke admin pages authored as static src/admin/*.html (not generated record
// modules). Listed here so the build marks their nav links as live (not coming-soon).
export const STATIC_ADMIN_PAGES = ['settings', 'grant-readiness', 'document-vault', 'application-workspace', 'capital-dashboard', 'financing-compare'];
