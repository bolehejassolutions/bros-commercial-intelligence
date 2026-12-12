import {createPgReadOnlyTransaction,type ReadOnlyPool} from '../bci/neon-readonly-transaction.ts';
import type {PilotScope} from './meta-pilot-ledger.ts';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const SHA=/^[a-f0-9]{64}$/;
const policyNames=['demand_reviewed_plan_append','demand_reviewed_plan_membership','demand_reviewed_plan_read'] as const;
type Pin=Readonly<{policyname:typeof policyNames[number];digest:string}>;
type Registration=Readonly<PilotScope & {planSha256:string;registeredAt:string;appendUntil:string;policies:readonly Pin[]}>;
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown> =>
  !!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const instant=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v?Date.parse(v):NaN;
export function readDurableJournalRegistration(raw:unknown,scope:PilotScope,hash:string,now:number):Registration|null{
  try{
    if(typeof raw!=='string'||raw.length>4096||!UUID.test(scope.tenantId)||!UUID.test(scope.principalId)||!SHA.test(hash)||!Number.isFinite(now))return null;
    const p:unknown=JSON.parse(raw);
    if(!exact(p,['tenantId','principalId','planSha256','registeredAt','appendUntil','policies'])||
       p.tenantId!==scope.tenantId||p.principalId!==scope.principalId||p.planSha256!==hash)return null;
    const start=instant(p.registeredAt),end=instant(p.appendUntil);
    if(!Number.isFinite(start)||!Number.isFinite(end)||start>now||end<=now||end-start>86400000)return null;
    if(!Array.isArray(p.policies)||p.policies.length!==policyNames.length||!policyNames.every((name,i)=>{
      const q=p.policies as unknown[];const pin=q[i];
      return exact(pin,['policyname','digest'])&&pin.policyname===name&&typeof pin.digest==='string'&&SHA.test(pin.digest);
    }))return null;
    return p as unknown as Registration;
  }catch{return null;}
}

// Pins are captured independently from the approved DEV policy installation.
// Include policy relation, command, mode and roles as well as both expressions.
// No caller-controlled SQL, SET ROLE, INSERT or provider transport.
const catalogSql=`
SELECT
 current_database()='bros_intelligence_dev' AND current_user='bros_demand_paused_plan_writer'
 AND session_user=current_user AND current_setting('transaction_read_only')='on' AS connection_ok,
 EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname=current_user AND r.rolcanlogin
  AND NOT (r.rolinherit OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
  AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid OR m.roleid=r.oid)) AS restricted_role,
 (SELECT count(*)=2 FROM pg_class WHERE oid IN ('bci_dev.demand_meta_pilot_events'::regclass,'bci_dev.tenant_memberships'::regclass)
   AND relrowsecurity AND relforcerowsecurity AND relowner<>(SELECT oid FROM pg_roles WHERE rolname=current_user)) AS rls_ok,
 has_table_privilege(current_user,'bci_dev.demand_meta_pilot_events','SELECT')
 AND has_table_privilege(current_user,'bci_dev.demand_meta_pilot_events','INSERT')
 AND NOT has_table_privilege(current_user,'bci_dev.demand_meta_pilot_events','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 AND NOT has_any_column_privilege(current_user,'bci_dev.demand_meta_pilot_events','UPDATE,REFERENCES')
 AND NOT has_table_privilege(current_user,'bci_dev.tenant_memberships','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 AND NOT has_any_column_privilege(current_user,'bci_dev.tenant_memberships','INSERT,UPDATE,REFERENCES') AS grants_ok,
 (SELECT count(*)=1 FROM bci_dev.tenant_memberships WHERE tenant_id=$1::uuid AND principal_id=$2::uuid AND product='demand' AND active AND revoked_at IS NULL) AS member_ok,
 (SELECT jsonb_agg(jsonb_build_object('policyname',policyname,'digest',encode(sha256(convert_to(jsonb_build_array(tablename,policyname,permissive,roles,cmd,qual,with_check)::text,'UTF8')),'hex')) ORDER BY policyname)
 FROM pg_policies WHERE schemaname='bci_dev' AND tablename IN ('demand_meta_pilot_events','tenant_memberships')
 AND roles && ARRAY['bros_demand_paused_plan_writer','public']::name[]) AS policies,
 clock_timestamp() < $3::timestamptz AS current_window
`;
export type DurableJournalPreflight=Readonly<{status:'READ_ONLY_WRITER_PREFLIGHT_PASS'|'UNVERIFIED';writeEnabled:false;durableAppendVerified:false;providerExecutionVerified:false}>;
const outcome=(status:DurableJournalPreflight['status']):DurableJournalPreflight=>({status,writeEnabled:false,durableAppendVerified:false,providerExecutionVerified:false});

export async function inspectHostedDurableJournal(getPool:()=>ReadOnlyPool,raw:unknown,scope:PilotScope,hash:string,now:()=>number=Date.now):Promise<DurableJournalPreflight>{
  const registration=readDurableJournalRegistration(raw,scope,hash,now());
  if(!registration)return outcome('UNVERIFIED');
  try{
    const verified=await createPgReadOnlyTransaction(getPool())(async query=>{
      await query("SET LOCAL TimeZone='UTC'",[]);
      await query("SELECT set_config('bci.tenant_id',$1,true),set_config('bci.principal_id',$2,true),set_config('bci.product','demand',true)",[scope.tenantId,scope.principalId]);
      const result=await query(catalogSql,[scope.tenantId,scope.principalId,registration.appendUntil]);
      const row=result.rows[0] as Record<string,unknown>|undefined;
      if(result.rows.length!==1||!row||!['connection_ok','restricted_role','rls_ok','grants_ok','member_ok','current_window'].every(k=>row[k]===true))return false;
      const policies=row.policies;
      if(!Array.isArray(policies)||policies.length!==registration.policies.length||!registration.policies.every((p,i)=>exact(policies[i],['policyname','digest'])&&p.policyname===policies[i].policyname&&p.digest===policies[i].digest))return false;
      const outside=await query("SELECT count(*)::integer AS unexpected FROM bci_dev.demand_meta_pilot_events WHERE tenant_id<>$1::uuid OR principal_id<>$2::uuid OR product<>'demand' OR policy_key<>$3",[scope.tenantId,scope.principalId,'bros-demand-paused-v1:'+hash]);
      return outside.rows.length===1&&(outside.rows[0] as {unexpected?:unknown}).unexpected===0;
    });
    return outcome(verified&&!!readDurableJournalRegistration(raw,scope,hash,now())?'READ_ONLY_WRITER_PREFLIGHT_PASS':'UNVERIFIED');
  }catch{return outcome('UNVERIFIED');}
}
