-- Read-only catalog shape check AFTER separately authorized credential activation.
-- This does not establish credential placement, identity, behavioral RLS, or release authorization.
WITH expected(name) AS (
 VALUES ('content_dev_reader_v2'), ('content_dev_draft_writer_v2'),
        ('content_dev_job_writer_v2'), ('content_dev_job_plan_worker_v1')
), checks AS (
 SELECT current_database()='bros_intelligence_dev' AS correct_database,
 NOT EXISTS (
   SELECT 1 FROM expected e LEFT JOIN pg_roles r ON r.rolname=e.name
   WHERE r.oid IS NULL OR NOT r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolbypassrls
      OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
      OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)
      OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE c.relowner=r.oid AND n.nspname IN ('content_dev','bci_dev','content_import_dev'))
      OR EXISTS (SELECT 1 FROM pg_namespace n
          WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema'
            AND (n.nspowner=r.oid OR has_schema_privilege(r.oid,n.oid,'CREATE')))
      OR NOT COALESCE(has_schema_privilege(r.oid,to_regnamespace('content_dev'),'USAGE'),false)
      OR NOT COALESCE(has_schema_privilege(r.oid,to_regnamespace('bci_dev'),'USAGE'),false)
      OR COALESCE(has_schema_privilege(r.oid,to_regnamespace('content_import_dev'),'USAGE'),true)
 ) AS runtime_roles_restricted
)
SELECT CASE WHEN correct_database AND runtime_roles_restricted
       THEN 'RUNTIME_ROLE_SHAPE_OK_NOT_AUTHORIZATION' ELSE 'NOT_READY' END AS status,
       correct_database,runtime_roles_restricted FROM checks;
