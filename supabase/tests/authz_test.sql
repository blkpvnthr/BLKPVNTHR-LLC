-- F7 authorization negative/positive tests (local only, all rolled back).
do $$
declare
  ORG uuid := '0b1c0000-0000-0000-0000-000000000001';
  owner_uid uuid := '00000000-0000-0000-0000-0000000a0001';
  admin_uid uuid := '00000000-0000-0000-0000-0000000a0002';
  other_uid uuid := '00000000-0000-0000-0000-0000000a0003';
  res text := E'\n';
  rid uuid; did uuid; vid uuid; rv int; cb uuid; denied boolean; j jsonb;
  procedure_noop int;
begin
  -- ---------- setup (postgres; guard exempt because auth.uid() is null) ----------
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
    values (owner_uid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','owner@local', now(), now()),
           (admin_uid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','admin@local', now(), now()),
           (other_uid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','other@local', now(), now());
  insert into core.user_profiles (id, email) values (owner_uid,'owner@local'),(admin_uid,'admin@local'),(other_uid,'other@local');
  insert into core.organization_memberships (organization_id, user_id, role_key, status)
    values (ORG, owner_uid,'owner','active'), (ORG, admin_uid,'administrator','active'), (ORG, other_uid,'administrator','active');

  -- T8: final-active-owner invariant (service path still enforces it)
  denied := false;
  begin delete from core.organization_memberships where organization_id=ORG and user_id=owner_uid;
  exception when others then denied := true; end;
  res := res || format('T8 final-owner delete blocked: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  -- T11: audit redaction of sensitive keys
  j := administration.redact('{"amount":500,"tax_id":"12-345","ein":"98-7","title":"Keep"}'::jsonb);
  res := res || format('T11 redact (tax_id/ein masked, amount/title kept): %s',
    case when j->>'tax_id'='[redacted]' and j->>'ein'='[redacted]' and j->>'amount'='500' and j->>'title'='Keep' then 'PASS' else 'FAIL '||j::text end) || E'\n';

  -- T10: storage delete policy now requires documents.delete (structural)
  res := res || format('T10 storage delete requires documents.delete: %s',
    case when (select pg_get_expr(polqual, polrelid) from pg_policy where polname='documents_delete') ~ 'documents\.delete' then 'PASS' else 'FAIL' end) || E'\n';

  -- T12: legitimate user deletion still works (attribution FK = SET NULL)
  insert into finance.financial_records (organization_id, title, created_by) values (ORG,'by-other', other_uid) returning id into rid;
  denied := false;
  begin delete from auth.users where id=other_uid;  -- membership cascades; finance.created_by -> null
  exception when others then denied := true; end;
  res := res || format('T12 account deletion w/ authored rows succeeds: %s', case when not denied then 'PASS' else 'FAIL' end) || E'\n';

  -- ---------- switch to authenticated OWNER (aal2) ----------
  perform set_config('request.jwt.claims', json_build_object('sub',owner_uid,'role','authenticated','aal','aal2')::text, true);
  perform set_config('role','authenticated', true);

  -- T1: created_by forced to the actor on insert
  insert into finance.financial_records (organization_id, title, record_type) values (ORG,'rec','invoice') returning id, created_by into rid, cb;
  res := res || format('T1 created_by forced to actor: %s', case when cb=owner_uid then 'PASS' else 'FAIL '||cb::text end) || E'\n';

  -- T2: forging created_by on insert is blocked by column privilege
  denied := false;
  begin insert into finance.financial_records (organization_id, title, created_by) values (ORG,'forge', admin_uid);
  exception when insufficient_privilege then denied := true; when others then denied := true; end;
  res := res || format('T2 forge created_by on insert blocked: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  -- T3: organization_id reassignment on update blocked by column privilege
  denied := false;
  begin update finance.financial_records set organization_id='0b1c0000-0000-0000-0000-0000000000ff' where id=rid;
  exception when insufficient_privilege then denied := true; when others then denied := true; end;
  res := res || format('T3 org reassignment on update blocked: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  -- T4: id reassignment on update blocked by column privilege
  denied := false;
  begin update finance.financial_records set id=gen_random_uuid() where id=rid;
  exception when insufficient_privilege then denied := true; when others then denied := true; end;
  res := res || format('T4 id reassignment on update blocked: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  -- T6: legitimate update still bumps row_version via trigger (despite revoked grant)
  update finance.financial_records set title='rec2' where id=rid;
  select row_version into rv from finance.financial_records where id=rid;
  res := res || format('T6 trigger bumps row_version on legit update: %s (rv=%s)', case when rv=2 then 'PASS' else 'FAIL' end, rv) || E'\n';

  -- T9: finalized document version is immutable
  insert into documents.documents (organization_id, title) values (ORG,'doc') returning id into did;
  insert into documents.document_versions (organization_id, document_id, version, sha256) values (ORG, did, 1, repeat('a',64)) returning id into vid;
  denied := false;
  begin update documents.document_versions set sha256=repeat('b',64) where id=vid;
  exception when others then denied := true; end;
  res := res || format('T9 document version sha256 immutable: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  -- ---------- switch to authenticated ADMIN (non-owner, aal2) ----------
  perform set_config('request.jwt.claims', json_build_object('sub',admin_uid,'role','authenticated','aal','aal2')::text, true);

  -- T7: a non-owner cannot demote an owner
  denied := false;
  begin update core.organization_memberships set role_key='administrator' where organization_id=ORG and user_id=owner_uid;
  exception when others then denied := true; end;
  res := res || format('T7 non-owner cannot demote owner: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  raise exception '%', res;  -- rollback everything
end $$;
