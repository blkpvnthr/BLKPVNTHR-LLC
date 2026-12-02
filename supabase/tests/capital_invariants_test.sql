-- Capital & Funding financial integrity tests (local; self-contained, rolled back).
do $$
declare ORG uuid := '0b1c0000-0000-0000-0000-000000000001'; res text := E'\n'; denied boolean;
begin
  -- Seed presence (idempotent seed from the capital_funding migration).
  res := res || format('SEED $20k request present: %s',
    case when exists (select 1 from funding.funding_requests where amount_requested_cents = 2000000 and request_status='open') then 'PASS' else 'FAIL' end) || E'\n';
  res := res || format('SEED 2 SBA lender-match events (not applications/approvals): %s',
    case when (select count(*) from funding.lender_matches where match_status='lender_matched') >= 2 then 'PASS' else 'FAIL' end) || E'\n';
  res := res || format('SEED institutions unverified (incl. 7 microloan intermediaries): %s',
    case when not exists (select 1 from funding.institutions where id::text like '0b1c0003%' and verification_status <> 'unverified')
          and (select count(*) from funding.institutions where institution_type='microloan_intermediary') = 7 then 'PASS' else 'FAIL' end) || E'\n';

  -- Invariant: non-negative requested amount.
  denied := false;
  begin insert into funding.funding_requests (organization_id,title,amount_requested_cents) values (ORG,'neg',-1);
  exception when check_violation then denied := true; end;
  res := res || format('INV negative amount rejected: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  -- Invariant: outstanding <= principal.
  denied := false;
  begin insert into funding.financing_obligations (organization_id,principal_cents,outstanding_cents) values (ORG,1000,5000);
  exception when check_violation then denied := true; end;
  res := res || format('INV outstanding<=principal enforced: %s', case when denied then 'PASS' else 'FAIL' end) || E'\n';

  -- Decimal-safe money is integer cents (bigint), not float.
  res := res || format('INV money columns are bigint cents: %s',
    case when (select data_type from information_schema.columns where table_schema='funding' and table_name='financing_offers' and column_name='amount_cents') = 'bigint' then 'PASS' else 'FAIL' end) || E'\n';

  raise exception '%', res;  -- rollback
end $$;
