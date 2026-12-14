-- DRAFT ONLY. Not a migration: no default role, password or application flag.
-- Run only after approval for a specific plan, as the DEV table owner in a
-- single transaction with the four demand_operator.* settings set locally.
DO $journal$
DECLARE
  candidate_tenant text := current_setting('demand_operator.tenant_id',true);
  candidate_owner text := current_setting('demand_operator.principal_id',true);
  candidate_plan text := current_setting('demand_operator.plan_sha256',true);
  candidate_expiry text := current_setting('demand_operator.append_until',true);
  expires_at timestamptz;
  membership_guard text;
  record_guard text;
BEGIN
  IF current_database() <> 'bros_intelligence_dev'
     OR NOT coalesce((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid=to_regclass('bci_dev.demand_meta_pilot_events')),false)
     OR NOT coalesce((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid=to_regclass('bci_dev.tenant_memberships')),false)
     OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid=to_regclass('bci_dev.demand_meta_pilot_events') AND conname='demand_meta_paused_namespace_steps')
  THEN RAISE EXCEPTION 'Reviewed Neon DEV schema required'; END IF;
  IF candidate_tenant IS NULL OR candidate_owner IS NULL OR candidate_plan IS NULL OR candidate_expiry IS NULL
     OR candidate_plan !~ '^[a-f0-9]{64}$' OR candidate_expiry !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'
  THEN RAISE EXCEPTION 'Exact scope and UTC expiry required'; END IF;
  expires_at := candidate_expiry::timestamptz;
  IF expires_at<=clock_timestamp() OR expires_at>clock_timestamp()+interval '24 hours'
  THEN RAISE EXCEPTION 'Approval must expire within 24 hours'; END IF;
  IF (SELECT count(*) FROM bci_dev.tenant_memberships WHERE
    tenant_id=candidate_tenant::uuid AND principal_id=candidate_owner::uuid AND product='demand' AND active AND revoked_at IS NULL)<>1
  THEN RAISE EXCEPTION 'Exact active DEMAND membership required'; END IF;
  -- Independent from the existing probe and BCI role. Leave NOLOGIN until a
  -- later approved step proves scope and assigns a branch-only credential.
  CREATE ROLE bros_demand_paused_plan_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  GRANT USAGE ON SCHEMA bci_dev TO bros_demand_paused_plan_writer;
  GRANT SELECT(tenant_id,principal_id,product,active,revoked_at) ON bci_dev.tenant_memberships TO bros_demand_paused_plan_writer;
  GRANT SELECT,INSERT ON bci_dev.demand_meta_pilot_events TO bros_demand_paused_plan_writer;

  membership_guard := format('tenant_id=%L::uuid AND principal_id=%L::uuid AND product=''demand'' AND tenant_id::text=current_setting(''bci.tenant_id'',true) AND principal_id::text=current_setting(''bci.principal_id'',true) AND current_setting(''bci.product'',true)=''demand''',
    candidate_tenant::uuid,candidate_owner::uuid);
  EXECUTE 'CREATE POLICY demand_reviewed_plan_membership ON bci_dev.tenant_memberships FOR SELECT TO bros_demand_paused_plan_writer USING (' || membership_guard || ' AND active AND revoked_at IS NULL)';
  record_guard := membership_guard || format(' AND policy_key=%L','bros-demand-paused-v1:'||candidate_plan)
    || ' AND step IN (''campaign'',''adset'',''creative_a'',''ad_a'')'
    || ' AND ((kind=''intent'' AND result=''{}''::jsonb) OR (kind=''confirmed'' AND result = jsonb_build_object(''id'',result->>''id'') AND jsonb_typeof(result->''id'')=''string'' AND result->>''id'' ~ ''^[0-9]{6,30}$''))'
    || ' AND EXISTS (SELECT 1 FROM bci_dev.tenant_memberships m WHERE m.tenant_id=demand_meta_pilot_events.tenant_id AND m.principal_id=demand_meta_pilot_events.principal_id AND m.product=''demand'' AND m.active AND m.revoked_at IS NULL)';
  EXECUTE 'CREATE POLICY demand_reviewed_plan_read ON bci_dev.demand_meta_pilot_events FOR SELECT TO bros_demand_paused_plan_writer USING (' || record_guard || ')';
  EXECUTE 'CREATE POLICY demand_reviewed_plan_append ON bci_dev.demand_meta_pilot_events FOR INSERT TO bros_demand_paused_plan_writer WITH CHECK (' || record_guard
    || format(' AND clock_timestamp() < %L::timestamptz',expires_at) || ')';
END
$journal$;
