-- Standalone CONTENT owner release. Schema and permissions only, never creates credentials.
-- Execute exclusively as one transaction on the dedicated blank CONTENT release project and verify its external project ID first.
DO $owner_release$ BEGIN
 IF current_database()<>'bros_intelligence_dev' OR current_user<>'bros_intelligence_dev_owner'
 OR (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('content_dev','bci_dev') AND c.relkind='r' AND c.relforcerowsecurity)<>8
 OR EXISTS (SELECT 1 FROM bci_dev.tenant_memberships) OR EXISTS(SELECT 1 FROM content_dev.workspaces)
 OR EXISTS (SELECT 1 FROM content_dev.campaigns) OR EXISTS(SELECT 1 FROM content_dev.credit_ledger)
 OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('content_dev_reader_v2','content_dev_draft_writer_v2','content_dev_job_writer_v2','content_dev_job_plan_worker_v1'))
 THEN RAISE EXCEPTION 'Expected fresh locked standalone CONTENT owner schema'; END IF;
END $owner_release$;
CREATE SCHEMA content_import_dev;
REVOKE ALL ON SCHEMA content_import_dev FROM PUBLIC;
CREATE ROLE content_dev_reader_v2 NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE ROLE content_dev_job_writer_v2 NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE ROLE content_dev_job_plan_worker_v1 NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='25s';
DO $guard$ BEGIN IF current_database()<>'bros_intelligence_dev' OR current_user<>'bros_intelligence_dev_owner' OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname='content_dev_draft_writer_v2') OR 4<>(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relrowsecurity AND c.relforcerowsecurity AND ((n.nspname='content_dev' AND c.relname IN ('workspaces','campaigns','campaign_draft_requests')) OR (n.nspname='bci_dev' AND c.relname='tenant_memberships'))) THEN RAISE EXCEPTION 'Not an isolated and locked CONTENT draft target'; END IF; END $guard$;

CREATE ROLE content_dev_draft_writer_v2 NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION;

GRANT USAGE ON SCHEMA content_dev,bci_dev TO content_dev_draft_writer_v2;

GRANT SELECT ON bci_dev.tenant_memberships,content_dev.workspaces,content_dev.campaigns,content_dev.campaign_draft_requests TO content_dev_draft_writer_v2;

GRANT INSERT ON content_dev.campaigns,content_dev.campaign_draft_requests TO content_dev_draft_writer_v2;

GRANT UPDATE (campaign_id) ON content_dev.campaign_draft_requests TO content_dev_draft_writer_v2;

CREATE POLICY content_hosted_draft_membership_v1 ON bci_dev.tenant_memberships FOR SELECT TO content_dev_draft_writer_v2 USING (principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid AND product='content' AND active IS TRUE AND revoked_at IS NULL);

CREATE POLICY content_hosted_draft_workspace_v1 ON content_dev.workspaces FOR SELECT TO content_dev_draft_writer_v2 USING (owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid AND EXISTS (SELECT 1 FROM bci_dev.tenant_memberships m WHERE m.tenant_id=workspaces.tenant_id AND m.principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid AND m.product='content' AND m.active IS TRUE AND m.revoked_at IS NULL));

CREATE POLICY content_hosted_draft_campaign_read_v1 ON content_dev.campaigns FOR SELECT TO content_dev_draft_writer_v2 USING (campaigns.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid AND EXISTS (SELECT 1 FROM content_dev.workspaces w WHERE w.id=campaigns.workspace_id AND w.tenant_id=campaigns.tenant_id AND w.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid));

CREATE POLICY content_hosted_draft_campaign_insert_v1 ON content_dev.campaigns FOR INSERT TO content_dev_draft_writer_v2 WITH CHECK (campaigns.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid AND EXISTS (SELECT 1 FROM content_dev.workspaces w WHERE w.id=campaigns.workspace_id AND w.tenant_id=campaigns.tenant_id AND w.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid) AND status='draft' AND strategy IS NULL AND angles IS NULL AND captions IS NULL AND publish_plan IS NULL AND legacy_supabase_id IS NULL AND created_at=transaction_timestamp() AND updated_at=transaction_timestamp());

CREATE POLICY content_hosted_draft_request_read_v1 ON content_dev.campaign_draft_requests FOR SELECT TO content_dev_draft_writer_v2 USING (campaign_draft_requests.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid AND EXISTS (SELECT 1 FROM content_dev.workspaces w WHERE w.id=campaign_draft_requests.workspace_id AND w.tenant_id=campaign_draft_requests.tenant_id AND w.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid));

CREATE POLICY content_hosted_draft_request_insert_v1 ON content_dev.campaign_draft_requests FOR INSERT TO content_dev_draft_writer_v2 WITH CHECK (campaign_draft_requests.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid AND EXISTS (SELECT 1 FROM content_dev.workspaces w WHERE w.id=campaign_draft_requests.workspace_id AND w.tenant_id=campaign_draft_requests.tenant_id AND w.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid) AND campaign_id IS NULL AND created_at=transaction_timestamp());

CREATE POLICY content_hosted_draft_request_link_v1 ON content_dev.campaign_draft_requests FOR UPDATE TO content_dev_draft_writer_v2 USING (campaign_draft_requests.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid AND EXISTS (SELECT 1 FROM content_dev.workspaces w WHERE w.id=campaign_draft_requests.workspace_id AND w.tenant_id=campaign_draft_requests.tenant_id AND w.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid) AND campaign_id IS NULL) WITH CHECK (campaign_draft_requests.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid AND EXISTS (SELECT 1 FROM content_dev.workspaces w WHERE w.id=campaign_draft_requests.workspace_id AND w.tenant_id=campaign_draft_requests.tenant_id AND w.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid) AND EXISTS (SELECT 1 FROM content_dev.campaigns c WHERE c.id=campaign_draft_requests.campaign_id AND c.tenant_id=campaign_draft_requests.tenant_id AND c.workspace_id=campaign_draft_requests.workspace_id AND c.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid AND c.status='draft'));

DO $p$ BEGIN IF (SELECT rolcanlogin OR rolinherit OR rolbypassrls OR rolcreaterole FROM pg_roles WHERE rolname='content_dev_draft_writer_v2') OR has_schema_privilege('content_dev_draft_writer_v2','content_import_dev','USAGE') OR has_any_column_privilege('content_dev_draft_writer_v2','content_dev.generation_jobs','INSERT,UPDATE') OR has_any_column_privilege('content_dev_draft_writer_v2','content_dev.credit_ledger','SELECT,INSERT,UPDATE') OR has_any_column_privilege('content_dev_draft_writer_v2','content_dev.campaigns','UPDATE') THEN RAISE EXCEPTION 'Draft role privilege checks failed'; END IF; END $p$;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '25s';
DO $pre$
BEGIN
 IF current_database() <> 'bros_intelligence_dev' THEN
   RAISE EXCEPTION 'Expected isolated CONTENT DEV database';
 END IF;
 IF 3 <> (SELECT count(*) FROM pg_roles r
   WHERE rolname IN ('content_dev_job_writer_v2','content_dev_job_plan_worker_v1','content_dev_reader_v2')
     AND NOT (rolinherit OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)
     AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)
     AND NOT rolcanlogin) THEN
   RAISE EXCEPTION 'Missing or unsafe CONTENT identities';
 END IF;
 IF 6 <> (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE c.relrowsecurity AND c.relforcerowsecurity AND
    ((n.nspname='content_dev' AND c.relname IN ('workspaces','campaigns','generation_jobs','content_items','scenes'))
       OR (n.nspname='bci_dev' AND c.relname='tenant_memberships'))) THEN
   RAISE EXCEPTION 'Forced RLS prerequisite not met';
 END IF;
 IF EXISTS (SELECT 1 FROM pg_policies p WHERE
   (p.schemaname,p.tablename) IN (
     ('content_dev','workspaces'),('content_dev','campaigns'),('content_dev','generation_jobs'),
     ('content_dev','content_items'),('content_dev','scenes'),('bci_dev','tenant_memberships'))
   AND (p.roles && ARRAY['public','content_dev_job_writer_v2','content_dev_job_plan_worker_v1']::name[]
        OR (p.tablename='generation_jobs' AND 'content_dev_reader_v2'=ANY(p.roles)))) THEN
   RAISE EXCEPTION 'Unexpected overlapping RLS; reconcile before applying';
 END IF;
END $pre$;
GRANT USAGE ON SCHEMA bci_dev,content_dev TO content_dev_reader_v2;
GRANT SELECT ON bci_dev.tenant_memberships,
 content_dev.workspaces,content_dev.campaigns,
 content_dev.content_items,content_dev.scenes TO content_dev_reader_v2;

CREATE POLICY content_hosted_reader_membership
 ON bci_dev.tenant_memberships FOR SELECT TO content_dev_reader_v2
 USING (
  principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
  AND product='content' AND active IS TRUE AND revoked_at IS NULL
 );

CREATE POLICY content_hosted_reader_workspace
 ON content_dev.workspaces FOR SELECT TO content_dev_reader_v2
 USING (
  owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
  AND EXISTS (
   SELECT 1 FROM bci_dev.tenant_memberships m
   WHERE m.tenant_id=workspaces.tenant_id
    AND m.principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
    AND m.product='content' AND m.active IS TRUE AND m.revoked_at IS NULL
  )
 );

CREATE POLICY content_hosted_reader_campaign
 ON content_dev.campaigns FOR SELECT TO content_dev_reader_v2
 USING (
  owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
  AND EXISTS (
   SELECT 1 FROM bci_dev.tenant_memberships m
   WHERE m.tenant_id=campaigns.tenant_id
    AND m.principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
    AND m.product='content' AND m.active IS TRUE AND m.revoked_at IS NULL
  )
  AND EXISTS (
   SELECT 1 FROM content_dev.workspaces w
   WHERE w.id=campaigns.workspace_id AND w.tenant_id=campaigns.tenant_id
    AND w.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
  )
 );

CREATE POLICY content_hosted_reader_items
 ON content_dev.content_items FOR SELECT TO content_dev_reader_v2
 USING (
  EXISTS (
   SELECT 1 FROM bci_dev.tenant_memberships m
   WHERE m.tenant_id=content_items.tenant_id
    AND m.principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
    AND m.product='content' AND m.active IS TRUE AND m.revoked_at IS NULL
  )
  AND EXISTS (
   SELECT 1 FROM content_dev.campaigns c
   WHERE c.id=content_items.campaign_id AND c.tenant_id=content_items.tenant_id
    AND c.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
  )
 );

CREATE POLICY content_hosted_reader_scenes
 ON content_dev.scenes FOR SELECT TO content_dev_reader_v2
 USING (
  EXISTS (
   SELECT 1 FROM bci_dev.tenant_memberships m
   WHERE m.tenant_id=scenes.tenant_id
    AND m.principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
    AND m.product='content' AND m.active IS TRUE AND m.revoked_at IS NULL
  )
  AND EXISTS (
   SELECT 1 FROM content_dev.content_items i
   JOIN content_dev.campaigns c
    ON c.id=i.campaign_id AND c.tenant_id=i.tenant_id
   WHERE i.id=scenes.content_item_id AND i.tenant_id=scenes.tenant_id
    AND c.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
  )
 );

GRANT USAGE ON SCHEMA bci_dev,content_dev TO content_dev_job_writer_v2,content_dev_job_plan_worker_v1;
GRANT SELECT (tenant_id,principal_id,product,active,revoked_at)
 ON bci_dev.tenant_memberships TO content_dev_job_writer_v2,content_dev_job_plan_worker_v1;
GRANT SELECT (id,tenant_id,owner_principal_id)
 ON content_dev.workspaces TO content_dev_job_writer_v2,content_dev_job_plan_worker_v1;
GRANT SELECT (business_dna) ON content_dev.workspaces TO content_dev_job_plan_worker_v1;
GRANT SELECT (id,tenant_id,workspace_id,owner_principal_id,status,strategy,angles,captions,publish_plan)
 ON content_dev.campaigns TO content_dev_job_writer_v2,content_dev_job_plan_worker_v1;
GRANT SELECT (product_service,description,audience,problem,objective,duration_days,platforms)
 ON content_dev.campaigns TO content_dev_job_plan_worker_v1;
GRANT SELECT (id,tenant_id,campaign_id,requested_by,idempotency_key,status,attempts,error_code)
 ON content_dev.generation_jobs TO content_dev_job_writer_v2,content_dev_job_plan_worker_v1;
GRANT SELECT (id,tenant_id,campaign_id,requested_by,status,attempts,error_code,created_at,claimed_at,completed_at)
 ON content_dev.generation_jobs TO content_dev_reader_v2;
GRANT SELECT (claimed_at,completed_at) ON content_dev.generation_jobs TO content_dev_job_plan_worker_v1;

GRANT INSERT (tenant_id,campaign_id,requested_by,idempotency_key,status,attempts)
 ON content_dev.generation_jobs TO content_dev_job_writer_v2;
GRANT UPDATE (status,attempts,claimed_at,completed_at,error_code)
 ON content_dev.generation_jobs TO content_dev_job_plan_worker_v1;
GRANT UPDATE (strategy,angles,captions,publish_plan) ON content_dev.campaigns TO content_dev_job_plan_worker_v1;
GRANT SELECT (tenant_id,campaign_id) ON content_dev.content_items TO content_dev_job_writer_v2;
GRANT SELECT (id,tenant_id,campaign_id,type,title,body,sort_order,version),
 INSERT (tenant_id,campaign_id,type,title,body,sort_order,version)
 ON content_dev.content_items TO content_dev_job_plan_worker_v1;
GRANT SELECT (id,tenant_id,content_item_id,scene_number,duration_seconds,narration,dialogue,visual_prompt,motion_prompt,continuity_lock),
 INSERT (tenant_id,content_item_id,scene_number,duration_seconds,narration,dialogue,visual_prompt,motion_prompt,continuity_lock)
 ON content_dev.scenes TO content_dev_job_plan_worker_v1;


CREATE POLICY content_hosted_submit_membership_v1 ON bci_dev.tenant_memberships
 FOR SELECT TO content_dev_job_writer_v2
 USING (principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
  AND product='content' AND active AND revoked_at IS NULL);



CREATE POLICY content_hosted_plan_membership_v1 ON bci_dev.tenant_memberships
 FOR SELECT TO content_dev_job_plan_worker_v1
 USING (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
  AND product='content' AND active AND revoked_at IS NULL
  AND (NULLIF(current_setting('bci.principal_id',true),'') IS NULL
       OR principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid));
CREATE POLICY content_hosted_job_workspace_v1 ON content_dev.workspaces
 FOR SELECT TO content_dev_job_writer_v2,content_dev_job_plan_worker_v1
 USING (EXISTS (SELECT 1 FROM bci_dev.tenant_memberships m
   WHERE m.tenant_id=workspaces.tenant_id AND m.principal_id=workspaces.owner_principal_id
     AND m.product='content' AND m.active AND m.revoked_at IS NULL));
CREATE POLICY content_hosted_job_campaign_v1 ON content_dev.campaigns
 FOR SELECT TO content_dev_job_writer_v2,content_dev_job_plan_worker_v1
 USING (EXISTS (SELECT 1 FROM content_dev.workspaces w WHERE w.id=campaigns.workspace_id
   AND w.tenant_id=campaigns.tenant_id AND w.owner_principal_id=campaigns.owner_principal_id));
CREATE POLICY content_hosted_submit_existing_item_v1 ON content_dev.content_items
 FOR SELECT TO content_dev_job_writer_v2
 USING (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
 AND EXISTS (SELECT 1 FROM content_dev.campaigns c WHERE c.id=content_items.campaign_id
   AND c.tenant_id=content_items.tenant_id AND c.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid));
CREATE POLICY content_hosted_job_receipt_v1 ON content_dev.generation_jobs
 FOR SELECT TO content_dev_job_writer_v2,content_dev_job_plan_worker_v1
 USING (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
 AND EXISTS (SELECT 1 FROM content_dev.campaigns c WHERE c.id=generation_jobs.campaign_id
   AND c.tenant_id=generation_jobs.tenant_id AND c.owner_principal_id=generation_jobs.requested_by));
CREATE POLICY content_hosted_job_history_v1 ON content_dev.generation_jobs
 FOR SELECT TO content_dev_reader_v2
 USING (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
 AND requested_by=NULLIF(current_setting('bci.principal_id',true),'')::uuid
 AND EXISTS (SELECT 1 FROM content_dev.campaigns c WHERE c.id=generation_jobs.campaign_id
   AND c.tenant_id=generation_jobs.tenant_id AND c.owner_principal_id=generation_jobs.requested_by));
CREATE POLICY content_hosted_job_enqueue_v1 ON content_dev.generation_jobs
 FOR INSERT TO content_dev_job_writer_v2
 WITH CHECK (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
   AND requested_by=NULLIF(current_setting('bci.principal_id',true),'')::uuid
   AND status='queued' AND attempts=0 AND error_code IS NULL AND claimed_at IS NULL AND completed_at IS NULL
   AND created_at=transaction_timestamp() AND idempotency_key ~ '^[A-Za-z0-9_-]{12,128}$'
   AND EXISTS (SELECT 1 FROM content_dev.campaigns c WHERE c.id=generation_jobs.campaign_id
      AND c.tenant_id=generation_jobs.tenant_id AND c.owner_principal_id=generation_jobs.requested_by
      AND c.status='draft' AND c.strategy IS NULL AND c.angles IS NULL AND c.captions IS NULL AND c.publish_plan IS NULL
      AND NOT EXISTS (SELECT 1 FROM content_dev.content_items i WHERE i.tenant_id=c.tenant_id AND i.campaign_id=c.id)));
CREATE POLICY content_hosted_plan_job_update_v1 ON content_dev.generation_jobs
 FOR UPDATE TO content_dev_job_plan_worker_v1
 USING (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
   AND status IN ('queued','running','failed')
   AND EXISTS (SELECT 1 FROM content_dev.campaigns c WHERE c.id=generation_jobs.campaign_id
     AND c.tenant_id=generation_jobs.tenant_id AND c.owner_principal_id=generation_jobs.requested_by))
 WITH CHECK (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
   AND status IN ('running','completed','failed')
   AND (status <> 'completed' OR (id::text=current_setting('content.plan_job_id',true)
      AND requested_by=NULLIF(current_setting('bci.principal_id',true),'')::uuid))
   AND EXISTS (SELECT 1 FROM content_dev.campaigns c WHERE c.id=generation_jobs.campaign_id
     AND c.tenant_id=generation_jobs.tenant_id AND c.owner_principal_id=generation_jobs.requested_by));
CREATE POLICY content_hosted_plan_campaign_update_v1 ON content_dev.campaigns
 FOR UPDATE TO content_dev_job_plan_worker_v1
 USING (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
   AND owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
   AND NULLIF(current_setting('content.plan_job_id',true),'') IS NOT NULL AND status='draft'
   AND EXISTS (SELECT 1 FROM content_dev.workspaces w WHERE w.id=campaigns.workspace_id
     AND w.tenant_id=campaigns.tenant_id AND w.owner_principal_id=campaigns.owner_principal_id))
 WITH CHECK (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
   AND owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid
   AND NULLIF(current_setting('content.plan_job_id',true),'') IS NOT NULL AND status='draft'
   AND EXISTS (SELECT 1 FROM content_dev.workspaces w WHERE w.id=campaigns.workspace_id
     AND w.tenant_id=campaigns.tenant_id AND w.owner_principal_id=campaigns.owner_principal_id));
CREATE POLICY content_hosted_plan_item_read_v1 ON content_dev.content_items
 FOR SELECT TO content_dev_job_plan_worker_v1
 USING (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
   AND EXISTS (SELECT 1 FROM content_dev.campaigns c WHERE c.id=content_items.campaign_id
     AND c.tenant_id=content_items.tenant_id AND c.owner_principal_id=NULLIF(current_setting('bci.principal_id',true),'')::uuid));
CREATE POLICY content_hosted_plan_item_insert_v1 ON content_dev.content_items
 FOR INSERT TO content_dev_job_plan_worker_v1
 WITH CHECK (tenant_id=NULLIF(current_setting('content.tenant_id',true),'')::uuid
   AND body->'provenance'->>'job_id'=current_setting('content.plan_job_id',true)
   AND EXISTS (SELECT 1 FROM content_dev.generation_jobs j
    WHERE j.id::text=content_items.body->'provenance'->>'job_id'
      AND j.tenant_id=content_items.tenant_id AND j.campaign_id=content_items.campaign_id AND j.status='completed'
      AND j.requested_by=NULLIF(current_setting('bci.principal_id',true),'')::uuid
      AND j.attempts>0 AND j.completed_at=pg_catalog.transaction_timestamp()
      AND j.attempts::text=content_items.body->'provenance'->>'attempt'));
CREATE POLICY content_hosted_plan_scene_read_v1 ON content_dev.scenes
 FOR SELECT TO content_dev_job_plan_worker_v1
 USING (EXISTS (SELECT 1 FROM content_dev.content_items i WHERE i.id=scenes.content_item_id
   AND i.tenant_id=scenes.tenant_id AND i.type='video_scenes'));
CREATE POLICY content_hosted_plan_scene_insert_v1 ON content_dev.scenes
 FOR INSERT TO content_dev_job_plan_worker_v1
 WITH CHECK (EXISTS (SELECT 1 FROM content_dev.content_items i
 JOIN content_dev.generation_jobs j ON j.tenant_id=i.tenant_id AND j.campaign_id=i.campaign_id
   AND j.id::text=i.body->'provenance'->>'job_id'
 WHERE i.id=scenes.content_item_id AND i.tenant_id=scenes.tenant_id AND i.type='video_scenes'
   AND j.id::text=current_setting('content.plan_job_id',true)
   AND j.requested_by=NULLIF(current_setting('bci.principal_id',true),'')::uuid
   AND j.status='completed' AND j.attempts>0
   AND j.attempts::text=i.body->'provenance'->>'attempt'
   AND j.completed_at=pg_catalog.transaction_timestamp()));




CREATE FUNCTION content_dev.enforce_hosted_plan_campaign_job_v1()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $job_fence$
DECLARE
  scoped_job text := NULLIF(pg_catalog.current_setting('content.plan_job_id',true),'');
  scoped_principal text := NULLIF(pg_catalog.current_setting('bci.principal_id',true),'');
  scoped_tenant text := NULLIF(pg_catalog.current_setting('content.tenant_id',true),'');
BEGIN
  IF scoped_job IS NULL OR scoped_principal IS DISTINCT FROM OLD.owner_principal_id::text
      OR scoped_tenant IS DISTINCT FROM OLD.tenant_id::text
      OR OLD.status IS DISTINCT FROM 'draft'
      OR OLD.strategy IS NOT NULL OR OLD.angles IS NOT NULL
      OR OLD.captions IS NOT NULL OR OLD.publish_plan IS NOT NULL
      OR NOT EXISTS (
        SELECT 1 FROM content_dev.generation_jobs j
        WHERE j.id::text = scoped_job
          AND j.tenant_id = OLD.tenant_id
          AND j.campaign_id = OLD.id
          AND j.requested_by = OLD.owner_principal_id
          AND j.status = 'completed'
          AND j.attempts > 0
          AND j.completed_at = pg_catalog.transaction_timestamp()
      ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'CONTENT campaign output requires its completed reviewed job in this transaction';
  END IF;
  RETURN NEW;
END
$job_fence$;
REVOKE ALL ON FUNCTION content_dev.enforce_hosted_plan_campaign_job_v1() FROM PUBLIC;
CREATE TRIGGER content_hosted_plan_campaign_job_fence_v1
 BEFORE UPDATE OF strategy,angles,captions,publish_plan ON content_dev.campaigns
 FOR EACH ROW
 WHEN (current_user = 'content_dev_job_plan_worker_v1'::name)
 EXECUTE FUNCTION content_dev.enforce_hosted_plan_campaign_job_v1();

DO $post$
DECLARE role_name text;
BEGIN
 FOREACH role_name IN ARRAY ARRAY['content_dev_job_writer_v2','content_dev_job_plan_worker_v1','content_dev_reader_v2'] LOOP
  IF has_schema_privilege(role_name,'content_import_dev','USAGE')
   OR has_table_privilege(role_name,'content_dev.credit_ledger','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
   OR has_any_column_privilege(role_name,'content_dev.credit_ledger','SELECT,INSERT,UPDATE')
   OR has_any_column_privilege(role_name,'content_dev.campaigns','INSERT')
   OR has_table_privilege(role_name,'content_dev.campaigns','DELETE,TRUNCATE')
   OR has_table_privilege(role_name,'content_dev.generation_jobs','DELETE,TRUNCATE')
   OR has_table_privilege(role_name,'content_dev.generation_jobs','INSERT')
   OR (role_name='content_dev_reader_v2' AND (
       has_column_privilege(role_name,'content_dev.generation_jobs','idempotency_key','SELECT')
       OR has_any_column_privilege(role_name,'content_dev.content_items','INSERT,UPDATE')
       OR has_any_column_privilege(role_name,'content_dev.scenes','INSERT,UPDATE')
       OR has_any_column_privilege(role_name,'content_dev.campaigns','UPDATE')))
   OR (SELECT ARRAY(SELECT a.attname::text FROM pg_attribute a
      WHERE a.attrelid='content_dev.generation_jobs'::regclass AND a.attnum>0 AND NOT a.attisdropped
        AND has_column_privilege(role_name,a.attrelid,a.attnum,'INSERT') ORDER BY a.attname))
       IS DISTINCT FROM (CASE WHEN role_name='content_dev_job_writer_v2'
        THEN ARRAY['attempts','campaign_id','idempotency_key','requested_by','status','tenant_id']::text[] ELSE ARRAY[]::text[] END)
   OR has_any_column_privilege(role_name,'content_dev.generation_jobs','UPDATE') IS DISTINCT FROM (role_name='content_dev_job_plan_worker_v1') THEN
    RAISE EXCEPTION 'Unexpected effective privilege for %', role_name;
  END IF;
 END LOOP;
END $post$;
