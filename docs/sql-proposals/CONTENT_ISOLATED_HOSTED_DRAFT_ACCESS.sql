-- BROS CONTENT isolated Neon DEV only. Provision policies with role NOLOGIN.
-- Match project, branch, and compute separately; never apply to shared or production data.
BEGIN;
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
COMMIT;
