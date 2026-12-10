-- Apply to DEMAND's existing Neon DEV branch only. No production, legacy
-- journal rows, credentials or grants for another role are modified.
DO $journal$
DECLARE owner_scope record; active_count integer; guard text;
BEGIN
  IF current_database() <> 'bros_intelligence_dev'
     OR NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='bci_dev.demand_meta_pilot_events'::regclass)
     OR NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='bci_dev.tenant_memberships'::regclass)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='bci_dev.demand_meta_pilot_events'::regclass AND conname='demand_meta_paused_namespace_steps')
  THEN RAISE EXCEPTION 'Reviewed DEV schema required'; END IF;

  SELECT count(*) INTO active_count FROM bci_dev.tenant_memberships
    WHERE product='demand' AND active AND revoked_at IS NULL;
  IF active_count <> 1 THEN RAISE EXCEPTION 'Exactly one active DEV DEMAND membership required'; END IF;
  SELECT tenant_id, principal_id INTO STRICT owner_scope FROM bci_dev.tenant_memberships
    WHERE product='demand' AND active AND revoked_at IS NULL;

  CREATE ROLE bros_demand_preview_journal NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  GRANT CONNECT ON DATABASE bros_intelligence_dev TO bros_demand_preview_journal;
  GRANT USAGE ON SCHEMA bci_dev TO bros_demand_preview_journal;
  GRANT SELECT(tenant_id,principal_id,product,active,revoked_at) ON bci_dev.tenant_memberships TO bros_demand_preview_journal;
  GRANT SELECT,INSERT ON bci_dev.demand_meta_pilot_events TO bros_demand_preview_journal;

  guard := format('tenant_id=%L::uuid AND principal_id=%L::uuid AND product=''demand'' AND tenant_id::text=current_setting(''bci.tenant_id'',true) AND principal_id::text=current_setting(''bci.principal_id'',true) AND current_setting(''bci.product'',true)=''demand''',
    owner_scope.tenant_id,owner_scope.principal_id);
  EXECUTE 'CREATE POLICY demand_preview_journal_membership ON bci_dev.tenant_memberships FOR SELECT TO bros_demand_preview_journal USING (' || guard || ' AND active AND revoked_at IS NULL)';
  guard := guard || ' AND policy_key ~ ''^bros-demand-paused-v1:[a-f0-9]{64}$'' AND step=''campaign'' AND kind=''intent'' AND result=''{}''::jsonb'
    || ' AND EXISTS (SELECT 1 FROM bci_dev.tenant_memberships m WHERE m.tenant_id=demand_meta_pilot_events.tenant_id AND m.principal_id=demand_meta_pilot_events.principal_id AND m.product=''demand'' AND m.active AND m.revoked_at IS NULL)';
  EXECUTE 'CREATE POLICY demand_preview_journal_read ON bci_dev.demand_meta_pilot_events FOR SELECT TO bros_demand_preview_journal USING (' || guard || ')';
  EXECUTE 'CREATE POLICY demand_preview_journal_append ON bci_dev.demand_meta_pilot_events FOR INSERT TO bros_demand_preview_journal WITH CHECK (' || guard || ')';
END
$journal$;
