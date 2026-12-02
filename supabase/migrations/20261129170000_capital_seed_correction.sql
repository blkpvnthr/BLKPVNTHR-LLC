-- Capital seed correction (owner-provided business records). Local-validated only;
-- NOT applied to hosted (owner authorization required). Prepared idempotently for
-- eventual authorized hosted initialization.
--
-- Adds a `source` provenance marker (read-only via the gateway — intentionally NOT
-- re-granted at column level, so ordinary users cannot forge provenance) to separate
-- owner-provided business records from synthetic automated-test fixtures.

alter table funding.institutions     add column if not exists source text not null default 'owner_provided';
alter table funding.funding_requests add column if not exists source text not null default 'owner_provided';
alter table funding.lender_matches   add column if not exists source text not null default 'owner_provided';

-- Seven SBA Microloan intermediaries (owner-provided; identified; pending independent
-- verification). Unsupported terms/limits/eligibility/contact left NULL.
-- Source: https://www.sba.gov/loans/microloans/list-of-microlenders/?query-202-m_states_served=MD
insert into funding.institutions (id, name, institution_type, verification_status, source, notes) values
  ('0b1c0003-0000-0000-0000-000000000003','Latino Economic Development Center','microloan_intermediary','unverified','owner_provided','SBA Microloan intermediary (MD). Owner-provided; identified; pending independent verification. Source: sba.gov microlender list.'),
  ('0b1c0003-0000-0000-0000-000000000004','Washington Area Community Investment Fund','microloan_intermediary','unverified','owner_provided','SBA Microloan intermediary (MD). Owner-provided; identified; pending independent verification. Source: sba.gov microlender list.'),
  ('0b1c0003-0000-0000-0000-000000000005','ECDC Enterprise Development Group','microloan_intermediary','unverified','owner_provided','SBA Microloan intermediary (MD). Owner-provided; identified; pending independent verification. Source: sba.gov microlender list.'),
  ('0b1c0003-0000-0000-0000-000000000006','Partner Community Capital','microloan_intermediary','unverified','owner_provided','SBA Microloan intermediary (MD). Owner-provided; identified; pending independent verification. Source: sba.gov microlender list.'),
  ('0b1c0003-0000-0000-0000-000000000007','Life Asset','microloan_intermediary','unverified','owner_provided','SBA Microloan intermediary (MD). Owner-provided; identified; pending independent verification. Source: sba.gov microlender list.'),
  ('0b1c0003-0000-0000-0000-000000000008','Ascendus','microloan_intermediary','unverified','owner_provided','SBA Microloan intermediary (MD). Owner-provided; identified; pending independent verification. Source: sba.gov microlender list.'),
  ('0b1c0003-0000-0000-0000-000000000009','Maryland Capital Enterprises','microloan_intermediary','unverified','owner_provided','SBA Microloan intermediary (MD). Owner-provided; identified; pending independent verification. Source: sba.gov microlender list.')
on conflict (id) do nothing;

-- Correct Northeast Bank + Ready Capital to reflect the owner's SBA Lender Match event
-- (an introduction/referral — NOT an application, preapproval or approved financing).
update funding.lender_matches
   set match_status = 'lender_matched',
       fit_notes = 'SBA Lender Match referral event (owner). Introduction only — not an application, preapproval or approved financing.'
 where id in ('0b1c0005-0000-0000-0000-000000000001','0b1c0005-0000-0000-0000-000000000002');
