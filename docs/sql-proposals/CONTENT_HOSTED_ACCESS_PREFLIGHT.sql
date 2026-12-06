-- BROS CONTENT: catalog-only preflight for the isolated hosted rehearsal.
-- Does not read application rows, change roles, or authorize any deployment.
-- Run before enabling logins. A READY result only permits access review.
WITH expected_roles(name) AS (
  VALUES ('content_dev_reader_v2'), ('content_dev_job_writer_v2'),
         ('content_dev_job_plan_worker_v1')
), expected_policies(schema_name, table_name, policy_name) AS (
  VALUES
    ('bci_dev', 'tenant_memberships', 'content_hosted_reader_membership'),
    ('content_dev', 'workspaces', 'content_hosted_reader_workspace'),
    ('content_dev', 'campaigns', 'content_hosted_reader_campaign'),
    ('content_dev', 'content_items', 'content_hosted_reader_items'),
    ('content_dev', 'scenes', 'content_hosted_reader_scenes'),
    ('bci_dev', 'tenant_memberships', 'content_hosted_submit_membership_v1'),
    ('bci_dev', 'tenant_memberships', 'content_hosted_plan_membership_v1'),
    ('content_dev', 'workspaces', 'content_hosted_job_workspace_v1'),
    ('content_dev', 'campaigns', 'content_hosted_job_campaign_v1'),
    ('content_dev', 'content_items', 'content_hosted_submit_existing_item_v1'),
    ('content_dev', 'generation_jobs', 'content_hosted_job_receipt_v1'),
    ('content_dev', 'generation_jobs', 'content_hosted_job_history_v1'),
    ('content_dev', 'generation_jobs', 'content_hosted_job_enqueue_v1'),
    ('content_dev', 'generation_jobs', 'content_hosted_plan_job_update_v1'),
    ('content_dev', 'campaigns', 'content_hosted_plan_campaign_update_v1'),
    ('content_dev', 'content_items', 'content_hosted_plan_item_read_v1'),
    ('content_dev', 'content_items', 'content_hosted_plan_item_insert_v1'),
    ('content_dev', 'scenes', 'content_hosted_plan_scene_read_v1'),
    ('content_dev', 'scenes', 'content_hosted_plan_scene_insert_v1')
), required_tables(schema_name, table_name) AS (
  VALUES ('bci_dev', 'tenant_memberships'), ('content_dev', 'workspaces'),
         ('content_dev', 'campaigns'), ('content_dev', 'generation_jobs'),
         ('content_dev', 'content_items'), ('content_dev', 'scenes')
), effective_job_insert AS (
  SELECT r.name,
         coalesce(has_table_privilege(role.oid, relation.oid, 'INSERT'), false) AS table_insert,
         ARRAY(SELECT a.attname::text FROM pg_attribute a
               WHERE a.attrelid = relation.oid AND a.attnum > 0 AND NOT a.attisdropped
                 AND has_column_privilege(role.oid, relation.oid, a.attnum, 'INSERT')
               ORDER BY a.attname::text COLLATE "C") AS columns
  FROM expected_roles r
  LEFT JOIN pg_roles role ON role.rolname = r.name
  LEFT JOIN pg_class relation ON relation.oid = to_regclass('content_dev.generation_jobs')
), checks AS (
  SELECT
    current_database() = 'bros_intelligence_dev' AS correct_database,
    NOT EXISTS (SELECT 1 FROM expected_roles r LEFT JOIN pg_roles p ON p.rolname = r.name
      WHERE p.oid IS NULL OR p.rolcanlogin OR p.rolsuper OR p.rolbypassrls OR p.rolcreaterole
         OR p.rolcreatedb OR p.rolreplication OR p.rolinherit) AS roles_locked,
    NOT EXISTS (SELECT 1 FROM required_tables t
      LEFT JOIN pg_namespace n ON n.nspname = t.schema_name
      LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = t.table_name
      WHERE c.oid IS NULL OR NOT c.relrowsecurity OR NOT c.relforcerowsecurity) AS scope_rls_forced,
    NOT EXISTS (SELECT 1 FROM expected_policies e LEFT JOIN pg_policies p
      ON p.schemaname=e.schema_name AND p.tablename=e.table_name AND p.policyname=e.policy_name
      WHERE p.policyname IS NULL) AS hosted_policies_present,
    EXISTS (SELECT 1 FROM pg_trigger t
      JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_proc f ON f.oid=t.tgfoid
      WHERE n.nspname='content_dev' AND c.relname='campaigns'
        AND t.tgname='content_hosted_plan_campaign_job_fence_v1' AND NOT t.tgisinternal
        AND t.tgenabled IN ('O','A') AND f.proname='enforce_hosted_plan_campaign_job_v1'
        AND f.pronamespace=n.oid) AS campaign_fence_present,
    NOT EXISTS (SELECT 1 FROM effective_job_insert
      WHERE table_insert OR columns IS DISTINCT FROM
        CASE WHEN name='content_dev_job_writer_v2'
          THEN ARRAY['attempts','campaign_id','idempotency_key','requested_by','status','tenant_id']
          ELSE ARRAY[]::text[] END) AS exact_job_insert
)
SELECT CASE WHEN correct_database AND roles_locked AND scope_rls_forced
                 AND hosted_policies_present AND campaign_fence_present AND exact_job_insert
            THEN 'READY_FOR_ACCESS_REVIEW' ELSE 'NOT_READY' END AS status,
       correct_database, roles_locked, scope_rls_forced, hosted_policies_present,
       campaign_fence_present, exact_job_insert
FROM checks;
