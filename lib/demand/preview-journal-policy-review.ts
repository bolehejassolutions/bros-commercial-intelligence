import type {PilotScope} from './meta-pilot-ledger.ts';
import {createPgReadOnlyTransaction, type ReadOnlyPool} from '../bci/neon-readonly-transaction.ts';

export const REVIEWED_DEV_JOURNAL_PLAN='d4ae7fd067f6f6d35027e5c823a1145de3199f569c2c585d6956ffadaba77a2a';
export const REVIEWED_DEV_JOURNAL_EXPIRY='2026-12-11T08:00:00Z';
const pins=[{"policyname":"demand_reviewed_plan_append","digest":"f7f260f47cca72eafda3d21b038eb3a8b1272a79f918c09e3b69ff7992ada0dd"},{"policyname":"demand_reviewed_plan_membership","digest":"9fd516373043f76e753602a1af294e44b3a7b0fbd57959449c1097c82384c9a9"},{"policyname":"demand_reviewed_plan_read","digest":"87957d110ab220cbe25012e7e42d2e483b3e5d09b29699acad4a7bf5c3e9c26a"}] as const;
const catalogSql=`
SELECT
 current_database()='bros_intelligence_dev' AND current_user='bros_demand_preview_journal' AND session_user=current_user
 AND current_setting('transaction_read_only')='on' AS connection_ok,
 EXISTS(SELECT 1 FROM bci_dev.tenant_memberships WHERE tenant_id=$1::uuid AND principal_id=$2::uuid AND product='demand' AND active AND revoked_at IS NULL) AS member_ok,
 EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname='bros_demand_paused_plan_writer' AND NOT (r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
   AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid OR (m.roleid=r.oid AND (m.set_option OR m.inherit_option)))) AS writer_locked,
 (SELECT count(*)=2 FROM pg_class WHERE oid IN ('bci_dev.demand_meta_pilot_events'::regclass,'bci_dev.tenant_memberships'::regclass) AND relrowsecurity AND relforcerowsecurity) AS rls_ok,
 (SELECT jsonb_agg(jsonb_build_object('policyname',policyname,'digest',encode(sha256(convert_to(coalesce(qual,'')||'|'||coalesce(with_check,''),'UTF8')),'hex')) ORDER BY policyname)
   FROM pg_policies WHERE schemaname='bci_dev' AND tablename IN ('demand_meta_pilot_events','tenant_memberships') AND
    (roles && ARRAY['bros_demand_paused_plan_writer','public']::name[])) AS policies,
 clock_timestamp() < $3::timestamptz AS current_window
`;

export type PreviewJournalReview=Readonly<{status:'SCOPED_POLICY_VERIFIED'|'EXPIRED'|'UNVERIFIED';writeEnabled:false}>;
export async function inspectPreviewJournal(getPool:()=>ReadOnlyPool,scope:PilotScope,hash:string,
  now=Date.now()):Promise<PreviewJournalReview | null>{
  if(hash!==REVIEWED_DEV_JOURNAL_PLAN)return null;
  const outcome=(status:PreviewJournalReview['status'])=>({status,writeEnabled:false as const});
  if(!Number.isFinite(now)||now>=Date.parse(REVIEWED_DEV_JOURNAL_EXPIRY))return outcome('EXPIRED');
  try {
    return await createPgReadOnlyTransaction(getPool())(async query=>{
      await query("SET LOCAL TimeZone='UTC'",[]);
      await query("SELECT set_config('bci.tenant_id',$1,true),set_config('bci.principal_id',$2,true),set_config('bci.product','demand',true)",[scope.tenantId,scope.principalId]);
      const result=await query(catalogSql,[scope.tenantId,scope.principalId,REVIEWED_DEV_JOURNAL_EXPIRY]);
      const row=result.rows[0] as {connection_ok?:unknown;member_ok?:unknown;writer_locked?:unknown;rls_ok?:unknown;current_window?:unknown;policies?:{policyname?:unknown;digest?:unknown}[]}|undefined;
      if(result.rows.length!==1||row?.connection_ok!==true||row.member_ok!==true||row.writer_locked!==true||row.rls_ok!==true||
        !Array.isArray(row.policies)||row.policies.length!==pins.length||
        !pins.every((pin,i)=>pin.policyname===row.policies?.[i]?.policyname&&pin.digest===row.policies?.[i]?.digest))return outcome('UNVERIFIED');
      return outcome(row.current_window===true?'SCOPED_POLICY_VERIFIED':'EXPIRED');
    });
  } catch { return outcome('UNVERIFIED'); }
}

