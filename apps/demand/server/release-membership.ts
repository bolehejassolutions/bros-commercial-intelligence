import type { MembershipTransaction } from "../../../lib/bci/neon-dev-membership-rows.ts";
import { releaseRole } from "./config.ts";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const obj=(e:unknown):e is Record<string,unknown>=>!!e && typeof e==="object"&&!Array.isArray(e);
const table="demand_release.operator_memberships";

export function createReleaseMembershipLookup(tx: MembershipTransaction) {
  return async (verifiedPrincipal:string) => {
    if(!uuid.test(verifiedPrincipal)) throw Error("DEMAND_MEMBERSHIP_DENIED");
    return tx(async query=>{
      const posture=await query(`
        SELECT current_user AS "role", session_user AS "sessionRole", current_database() AS "db",
          c.relrowsecurity AND c.relforcerowsecurity AS "forcedRls",
          r.rolcanlogin AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolinherit) AS "restrictedLogin",
          NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) AS "noParents",
          has_table_privilege(current_user, '${table}', 'SELECT') AS "canRead",
          has_table_privilege(current_user, '${table}', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') AS "canWrite",
          has_schema_privilege(current_user, 'demand_release', 'CREATE') OR
            has_database_privilege(current_user, current_database(), 'CREATE,TEMP') AS "canCreate",
          NOT EXISTS (
            SELECT 1 FROM pg_class other JOIN pg_namespace ns ON ns.oid=other.relnamespace
            WHERE ns.nspname NOT IN ('pg_catalog','information_schema')
              AND left(ns.nspname,3)<>'pg_' AND other.oid<>c.oid AND other.relkind IN ('r','p','v','m','f')
              AND has_table_privilege(current_user,other.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
          ) AS "noOtherTableAccess",
          NOT EXISTS (
            SELECT 1 FROM pg_namespace extra
            WHERE extra.nspname NOT IN ('pg_catalog','information_schema')
              AND left(extra.nspname,3)<>'pg_' AND has_schema_privilege(current_user,extra.oid,'CREATE')
          ) AS "noOtherSchemaCreate",
          NOT EXISTS (
            SELECT 1 FROM pg_proc f JOIN pg_namespace ns ON ns.oid=f.pronamespace
            WHERE ns.nspname NOT IN ('pg_catalog','information_schema')
              AND left(ns.nspname,3)<>'pg_' AND f.prosecdef
              AND has_function_privilege(current_user,f.oid,'EXECUTE')
          ) AS "noDefinerExec"
        FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE r.rolname=current_user AND c.relname='operator_memberships' AND n.nspname='demand_release' AND c.relkind='r'`,[]);
      const p=posture.rows[0];
      if(posture.rows.length!==1||!obj(p)||p.role!==releaseRole||p.sessionRole!==releaseRole||p.db!=="bros_demand_release"||
          p.forcedRls!==true||p.restrictedLogin!==true||p.noParents!==true||p.canRead!==true||p.canWrite!==false||
          p.canCreate!==false||p.noOtherTableAccess!==true||p.noOtherSchemaCreate!==true||p.noDefinerExec!==true) throw Error("DEMAND_MEMBERSHIP_UNAVAILABLE");
      // A scoped GUC is a query filter only; the JWT was independently verified by the server.
      await query("SELECT set_config('demand.operator_id',$1::text,true)",[verifiedPrincipal]);
      const result=await query(`
        SELECT principal_id::text AS "principalId", tenant_id::text AS "tenantId"
        FROM demand_release.operator_memberships
        WHERE principal_id=$1::uuid AND active IS TRUE AND revoked_at IS NULL LIMIT 2`,[verifiedPrincipal]);
      return result.rows.map(r=>{
        if(!obj(r)||r.principalId!==verifiedPrincipal||typeof r.tenantId!=="string"||!uuid.test(r.tenantId))
          throw Error("DEMAND_MEMBERSHIP_DENIED");
        return {principalId:verifiedPrincipal,tenantId:r.tenantId,active:true as const,product:"demand" as const};
      });
    });
  };
}
