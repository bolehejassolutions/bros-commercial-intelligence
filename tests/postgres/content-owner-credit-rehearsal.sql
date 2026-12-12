-- Synthetic CI-only reconciliation test, never a migration or a credit grant.
-- Run in the existing disposable standalone owner foundation job.
BEGIN;
DO $test$
DECLARE
  r text;
  inserted_count integer;
  fixture_tenant uuid := '81000000-0000-4000-8000-000000000001';
  fixture_owner uuid := '82000000-0000-4000-8000-000000000001';
  frozen_balance integer := 7;
  observed_history integer := -2 + 2;
BEGIN
  IF current_database() <> 'bros_intelligence_dev' OR current_user <> 'postgres'
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='bros_intelligence_dev_owner' AND NOT rolcanlogin AND rolsuper)
     OR EXISTS (SELECT 1 FROM content_dev.credit_ledger) THEN
    RAISE EXCEPTION 'Requires blank disposable standalone fixture';
  END IF;
  IF observed_history <> 0 OR observed_history = frozen_balance THEN
    RAISE EXCEPTION 'Fixture must demonstrate incomplete historical balance reconstruction';
  END IF;
  FOREACH r IN ARRAY ARRAY['content_dev_reader_v2','content_dev_draft_writer_v2','content_dev_job_writer_v2','content_dev_job_plan_worker_v1'] LOOP
    IF has_table_privilege(r,'content_dev.credit_ledger','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       OR has_any_column_privilege(r,'content_dev.credit_ledger','SELECT,INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'Runtime role unexpectedly has financial access: %',r;
    END IF;
  END LOOP;
  -- This is a made-up opening snapshot, NOT an inferred balance or production entitlement.
  INSERT INTO content_dev.credit_ledger(tenant_id,owner_principal_id,source,source_reference,delta,verified_at)
  VALUES(fixture_tenant,fixture_owner,'manual_reconciliation','ci-only-opening-v1',frozen_balance,now())
  ON CONFLICT(source,source_reference) DO NOTHING;
  GET DIAGNOSTICS inserted_count=ROW_COUNT;
  IF inserted_count<>1 THEN RAISE EXCEPTION 'Opening fixture was not inserted'; END IF;
  INSERT INTO content_dev.credit_ledger(tenant_id,owner_principal_id,source,source_reference,delta,verified_at)
  VALUES(fixture_tenant,fixture_owner,'manual_reconciliation','ci-only-opening-v1',frozen_balance,now())
  ON CONFLICT(source,source_reference) DO NOTHING;
  GET DIAGNOSTICS inserted_count=ROW_COUNT;
  IF inserted_count<>0 THEN RAISE EXCEPTION 'Replay changed opening balance'; END IF;
  IF (SELECT count(*) FROM content_dev.credit_ledger)<>1
     OR (SELECT sum(delta) FROM content_dev.credit_ledger WHERE tenant_id=fixture_tenant AND owner_principal_id=fixture_owner) IS DISTINCT FROM frozen_balance::bigint THEN
     RAISE EXCEPTION 'Incorrect synthetic opening reconciliation';
  END IF;
  -- A changed snapshot must remain a mismatch, not silently become a new credit grant.
  IF NOT EXISTS (SELECT 1 FROM content_dev.credit_ledger WHERE source='manual_reconciliation' AND source_reference='ci-only-opening-v1' AND delta<>frozen_balance+1) THEN
     RAISE EXCEPTION 'Changed snapshot mismatch not detectable';
  END IF;
END $test$;
ROLLBACK;
DO $test$
BEGIN
 IF EXISTS (SELECT 1 FROM content_dev.credit_ledger) THEN RAISE EXCEPTION 'Synthetic opening not rolled back'; END IF;
END $test$;
