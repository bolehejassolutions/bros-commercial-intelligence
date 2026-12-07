-- MANUAL ONLY. Never apply to a shared / DEV database. Require a fresh independent
-- release branch and database, verified rollback, and review before provisioning.
-- No password or real grant belongs in source control.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'bros_demand_release' THEN
    RAISE EXCEPTION 'Require the dedicated BROS DEMAND release database';
  END IF;
END $$;
CREATE ROLE demand_release_membership_reader
  LOGIN NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD NULL;

-- PostgreSQL roles are branch-wide. Revoke defaults only in this dedicated database.
REVOKE CREATE, TEMP ON DATABASE bros_demand_release FROM PUBLIC;
GRANT CONNECT ON DATABASE bros_demand_release TO demand_release_membership_reader;
CREATE SCHEMA demand_release;
REVOKE ALL ON SCHEMA demand_release FROM PUBLIC;
GRANT USAGE ON SCHEMA demand_release TO demand_release_membership_reader;
CREATE TABLE demand_release.operator_memberships (
  principal_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  active boolean NOT NULL DEFAULT false,
  revoked_at timestamptz,
  PRIMARY KEY (principal_id, tenant_id)
);
ALTER TABLE demand_release.operator_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE demand_release.operator_memberships FORCE ROW LEVEL SECURITY;
-- Allows the dedicated schema owner to seed/revoke grants without a role switch.
CREATE POLICY owner_manage_demand_grants ON demand_release.operator_memberships
  FOR ALL TO CURRENT_USER USING (true) WITH CHECK (true);
CREATE POLICY operator_only ON demand_release.operator_memberships
  FOR SELECT TO demand_release_membership_reader
  USING (
    principal_id::text = current_setting('demand.operator_id', true)
    AND active IS TRUE AND revoked_at IS NULL
  );
GRANT SELECT ON demand_release.operator_memberships TO demand_release_membership_reader;
COMMIT;
