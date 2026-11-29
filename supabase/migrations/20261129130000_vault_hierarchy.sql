-- Document Vault: seed the ten-directory corporate hierarchy (idempotent via fixed
-- UUIDs) and add a duplicate-detection index. Folders/documents tables + Storage
-- bucket + RLS already exist (documents_domain / storage_documents migrations).
-- Directory names map to the portal's corporate domains; confirm against the
-- authoritative original specification if exact wording differs.
insert into documents.folders (id, organization_id, parent_id, name, path) values
  ('0b1c0001-0000-0000-0000-000000000001','0b1c0000-0000-0000-0000-000000000001', null, 'Corporate Formation & Governance', '/Corporate Formation & Governance'),
  ('0b1c0001-0000-0000-0000-000000000002','0b1c0000-0000-0000-0000-000000000001', null, 'Financial Records', '/Financial Records'),
  ('0b1c0001-0000-0000-0000-000000000003','0b1c0000-0000-0000-0000-000000000001', null, 'Federal Registrations', '/Federal Registrations'),
  ('0b1c0001-0000-0000-0000-000000000004','0b1c0000-0000-0000-0000-000000000001', null, 'Intellectual Property', '/Intellectual Property'),
  ('0b1c0001-0000-0000-0000-000000000005','0b1c0000-0000-0000-0000-000000000001', null, 'Research & Development', '/Research & Development'),
  ('0b1c0001-0000-0000-0000-000000000006','0b1c0000-0000-0000-0000-000000000001', null, 'Personnel & HR', '/Personnel & HR'),
  ('0b1c0001-0000-0000-0000-000000000007','0b1c0000-0000-0000-0000-000000000001', null, 'Funding & Grants', '/Funding & Grants'),
  ('0b1c0001-0000-0000-0000-000000000008','0b1c0000-0000-0000-0000-000000000001', null, 'Commercialization', '/Commercialization'),
  ('0b1c0001-0000-0000-0000-000000000009','0b1c0000-0000-0000-0000-000000000001', null, 'Compliance & Legal', '/Compliance & Legal'),
  ('0b1c0001-0000-0000-0000-00000000000a','0b1c0000-0000-0000-0000-000000000001', null, 'Contracts & Agreements', '/Contracts & Agreements')
on conflict (id) do nothing;

-- Duplicate detection: fast lookup of same-content files within the org.
create index if not exists documents_sha_idx
  on documents.documents (organization_id, sha256)
  where deleted_at is null and sha256 is not null;
