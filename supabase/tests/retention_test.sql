-- F7 records-governance + financial-RPC security tests (local; self-contained, rolled back).
do $$
declare
  ORG uuid := '0b1c0000-0000-0000-0000-000000000001';
  owner_uid uuid := '00000000-0000-0000-0000-0000000e0001';
  admin_uid uuid := '00000000-0000-0000-0000-0000000e0002';
  res text := E'\n'; denied boolean; did uuid; hid uuid; v jsonb;
begin
  -- Financial-RPC security qualification (catalog; no user context needed).
  res := res || format('CF1 capital_dashboard is SECURITY INVOKER: %s',
    case when (select not prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='capital_dashboard') then 'PASS' else 'FAIL' end) || E'\n';
  res := res || format('CF2 capital_dashboard NOT anon-executable: %s',
    case when not has_function_privilege('anon','public.capital_dashboard()','execute') then 'PASS' else 'FAIL' end) || E'\n';
  res := res || format('CF3 financing_scenarios RLS forced: %s',
    case when (select relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='funding' and c.relname='financing_scenarios') then 'PASS' else 'FAIL' end) || E'\n';
  res := res || format('CF4 financing_scenarios org_id NOT updatable by authenticated: %s',
    case when not has_column_privilege('authenticated','funding.financing_scenarios','organization_id','UPDATE') then 'PASS' else 'FAIL' end) || E'\n';

  -- Setup synthetic users.
  insert into auth.users (id,instance_id,aud,role,email,created_at,updated_at) values
    (owner_uid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','ro@local',now(),now()),
    (admin_uid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','ra@local',now(),now());
  insert into core.user_profiles (id,email) values (owner_uid,'ro@local'),(admin_uid,'ra@local');
  insert into core.organization_memberships (organization_id,user_id,role_key,status) values
    (ORG,owner_uid,'owner','active'), (ORG,admin_uid,'administrator','active');

  perform set_config('request.jwt.claims', json_build_object('sub',owner_uid,'role','authenticated','aal','aal2')::text, true);
  perform set_config('role','authenticated', true);

  insert into documents.documents (organization_id,title,storage_object_path,sha256) values (ORG,'held-doc','x/y',repeat('a',64)) returning id into did;

  -- H3: clean doc is purge-eligible.
  v := public.validate_purge('documents','documents',did::text);
  res := res || format('H3 clean doc purge-eligible: %s', case when (v->>'eligible')::boolean then 'PASS' else 'FAIL '||v::text end) || E'\n';

  -- Put the doc under an active legal hold.
  insert into administration.legal_holds (organization_id,name,hold_status) values (ORG,'Litigation X','active') returning id into hid;
  insert into administration.legal_hold_items (organization_id,legal_hold_id,entity_schema,entity_table,record_id) values (ORG,hid,'documents','documents',did::text);

  -- H1: hold guard blocks archiving a held doc.
  denied := false;
  begin update documents.documents set deleted_at=now(), status='archived' where id=did;
  exception when others then denied := true; end;
  res := res || format('H1 legal hold blocks archive: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  -- H2: validate_purge blocks under hold.
  v := public.validate_purge('documents','documents',did::text);
  res := res || format('H2 legal hold blocks purge: %s', case when not (v->>'eligible')::boolean and not (v->>'legal_hold_clear')::boolean then 'PASS' else 'FAIL '||v::text end) || E'\n';

  -- P2: owner execute on held doc → purge_blocked.
  denied := false;
  begin perform public.execute_document_purge(did::text);
  exception when others then denied := (sqlerrm ~ 'purge_blocked'); end;
  res := res || format('P2 owner purge blocked by hold: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  -- H4: unexpired retention policy blocks purge (use a fresh clean doc).
  declare d2 uuid;
  begin
    insert into documents.documents (organization_id,title,storage_object_path,sha256) values (ORG,'ret-doc','x/z',repeat('b',64)) returning id into d2;
    insert into administration.retention_policies (organization_id,name,record_classification,expiration_date) values (ORG,'7yr','documents', current_date + 365);
    v := public.validate_purge('documents','documents',d2::text);
    res := res || format('H4 unexpired retention blocks purge: %s', case when not (v->>'retention_ok')::boolean then 'PASS' else 'FAIL '||v::text end) || E'\n';
  end;

  -- P1: non-owner (no purge.execute) cannot execute purge.
  perform set_config('request.jwt.claims', json_build_object('sub',admin_uid,'role','authenticated','aal','aal2')::text, true);
  denied := false;
  begin perform public.execute_document_purge(did::text);
  exception when others then denied := (sqlerrm ~ 'unauthorized'); end;
  res := res || format('P1 non-owner purge unauthorized: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  raise exception '%', res;
end $$;
