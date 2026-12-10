import assert from 'node:assert/strict';
import test from 'node:test';
import {inspectPreviewJournal,REVIEWED_DEV_JOURNAL_EXPIRY,REVIEWED_DEV_JOURNAL_PLAN} from '../lib/demand/preview-journal-policy-review.ts';
import {createPausedCampaignHttpHandler} from '../lib/demand/meta-paused-campaign-http.ts';

const scope={tenantId:'fixture-tenant',principalId:'fixture-owner'}, now=Date.parse(REVIEWED_DEV_JOURNAL_EXPIRY)-1000;
const good={connection_ok:true,member_ok:true,writer_locked:true,rls_ok:true,current_window:true,policies:[{"policyname":"demand_reviewed_plan_append","digest":"f7f260f47cca72eafda3d21b038eb3a8b1272a79f918c09e3b69ff7992ada0dd"},{"policyname":"demand_reviewed_plan_membership","digest":"9fd516373043f76e753602a1af294e44b3a7b0fbd57959449c1097c82384c9a9"},{"policyname":"demand_reviewed_plan_read","digest":"87957d110ab220cbe25012e7e42d2e483b3e5d09b29699acad4a7bf5c3e9c26a"}]};
test('exact journal window is verified from a READ ONLY connection; no writes or role switching',async()=>{
  const queries=[];
  const pool=()=>({connect:async()=>({query:async(sql,params)=>{queries.push([sql,params]);return {rows:sql.includes('AS connection_ok')?[good]:[]};},release:()=>{}})});
  assert.deepEqual(await inspectPreviewJournal(pool,scope,REVIEWED_DEV_JOURNAL_PLAN,now),{status:'SCOPED_POLICY_VERIFIED',writeEnabled:false});
  assert.equal(queries[0][0],'BEGIN READ ONLY');
  assert.deepEqual(queries.at(-2)[1],[scope.tenantId,scope.principalId,REVIEWED_DEV_JOURNAL_EXPIRY]);
  assert.equal(queries.at(-1)[0],'COMMIT');
  assert.ok(!queries.some(([sql])=>/^\s*(INSERT|UPDATE|DELETE|GRANT|ALTER|SET ROLE)\b/i.test(sql)));
  const forbidden=()=>{throw Error('Connection must not be opened');};
  assert.equal(await inspectPreviewJournal(forbidden,scope,'b'.repeat(64),now),null);
  assert.deepEqual(await inspectPreviewJournal(forbidden,scope,REVIEWED_DEV_JOURNAL_PLAN,now+1000),{status:'EXPIRED',writeEnabled:false});
});
test('policy drift, different owner, privileged role and expiry fail closed',async()=>{
  for (const bad of [{...good,member_ok:false},{...good,writer_locked:false},{...good,rls_ok:false},
    {...good,connection_ok:false},{...good,policies:good.policies.slice(0,2)},
    {...good,policies:[...good.policies,{policyname:'public',digest:'extra'}]},
    {...good,policies:good.policies.map((p,i)=>i?p:{...p,digest:'changed'})},{...good,current_window:false}]){
    const pool=()=>({connect:async()=>({query:async sql=>({rows:sql.includes('AS connection_ok')?[bad]:[]}),release:()=>{}})});
    assert.deepEqual(await inspectPreviewJournal(pool,scope,REVIEWED_DEV_JOURNAL_PLAN,now),
      {status:bad.current_window===false?'EXPIRED':'UNVERIFIED',writeEnabled:false});
  }
});
test('signed owner review cannot unlock a campaign even with a verified policy',async()=>{
  let checks=0, writes=0, admissions=0;
  const handle=createPausedCampaignHttpHandler({enabled:()=>true,providerActionsEnabled:()=>false,
    authorize:async()=>{admissions++;return scope;},inspectJournal:async(s,h)=>{
      checks++;assert.deepEqual(s,scope);assert.equal(h,REVIEWED_DEV_JOURNAL_PLAN);return {status:'SCOPED_POLICY_VERIFIED',writeEnabled:false};
    },service:()=>({preview:async()=>({plan:{planSha256:REVIEWED_DEV_JOURNAL_PLAN},blockers:['DURABLE_JOURNAL_NOT_ENABLED'],canCreate:false,activationAvailable:false}),
      stage:async()=>{writes++;}})});
  const origin='https://fixture.example';
  const send=(action,authorization=true)=>handle(new Request(origin+'/api/internal/demand-meta-campaigns',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(authorization?{Authorization:'Bearer fixture.jwt.sig'}:{})},body:JSON.stringify(action)}));
  const review={action:'preview',draft:{}};
  assert.equal((await send(review,false)).status,401);
  assert.equal(checks,0);
  const res=await send(review);
  assert.equal(res.status,200);
  const response=await res.json();
  assert.deepEqual(response.journalReview,{status:'SCOPED_POLICY_VERIFIED',writeEnabled:false});
  assert.deepEqual(response.blockers,['DURABLE_JOURNAL_NOT_ENABLED','LIVE_ACCEPTANCE_LOCKED']);
  assert.equal(response.canCreate,false);
  assert.equal(admissions,2);
  assert.equal((await send({action:'create_paused',draft:{},planSha256:REVIEWED_DEV_JOURNAL_PLAN,authorization:'CREATE_PAUSED_ONLY'})).status,403);
  assert.equal(writes,0);
});

