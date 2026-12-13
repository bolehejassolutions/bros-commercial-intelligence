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


import {inspectHostedDurableJournal} from '../lib/demand/hosted-durable-journal-preflight.ts';
import {parseNeonDevConnection} from '../lib/bci/neon-readonly-transaction.ts';
import {registeredJpgReviewDraft} from '../lib/demand/registered-jpg-review-draft.ts';
import {exactJpgReuse} from '../lib/portfolio/content-jpg-reuse-review-contract.ts';
import {preparePausedCampaignPlan} from '../lib/demand/meta-paused-campaign-plan.ts';
const freshScope={tenantId:'11111111-1111-4111-8111-111111111111',principalId:'22222222-2222-4222-8222-222222222222'};
const stamp=Date.parse('2026-12-13T00:00:00Z'),draft={...registeredJpgReviewDraft,startTime:'2026-12-14T02:00:00.000Z'};
const hash=preparePausedCampaignPlan(freshScope,draft,14000,stamp).planSha256;
const policies=['demand_reviewed_plan_append','demand_reviewed_plan_membership','demand_reviewed_plan_read'].map(policyname=>({policyname,digest:'a'.repeat(64)}));
const reg={...freshScope,planSha256:hash,registeredAt:new Date(stamp-1000).toISOString(),appendUntil:new Date(stamp+60000).toISOString(),policies};
const goodWriter={connection_ok:true,restricted_role:true,rls_ok:true,grants_ok:true,member_ok:true,current_window:true,role_memberships:[],policies};
test('fresh writer preflight is read-only and fails closed on exact scope, catalog drift and expiry',async()=>{
  const queries=[];
  const pool=(row=goodWriter,unexpected=0)=>()=>({connect:async()=>({query:async(sql,params)=>{queries.push([sql,params]);
    return {rows:sql.includes('AS connection_ok')?[row]:sql.includes('AS unexpected')?[{unexpected}]:[]};},release:()=>{}})});
  const run=(p=reg,makePool=pool(),time=stamp)=>inspectHostedDurableJournal(makePool,JSON.stringify(p),freshScope,hash,()=>time);
  const denied=()=>{throw Error('must not connect');};
  for(const invalid of [{...reg,planSha256:'b'.repeat(64)},{...reg,principalId:freshScope.tenantId},
    {...reg,appendUntil:new Date(stamp).toISOString()},{...reg,appendUntil:new Date(stamp+86400000).toISOString()}])
    assert.equal((await run(invalid,denied)).status,'UNVERIFIED');
  assert.equal(queries.length,0);
  const result=await run();
  assert.deepEqual(result,{status:'READ_ONLY_WRITER_PREFLIGHT_PASS',writeEnabled:false,durableAppendVerified:false,providerExecutionVerified:false});
  assert.equal(queries[0][0],'BEGIN READ ONLY');
  assert.ok(!queries.some(([sql])=>/^\s*(INSERT|UPDATE|DELETE|ALTER|GRANT|SET ROLE)\b/i.test(sql)));
  for(const row of [{...goodWriter,restricted_role:false},{...goodWriter,grants_ok:false},
    {...goodWriter,member_ok:false},{...goodWriter,current_window:false},{...goodWriter,rls_ok:false},
    {...goodWriter,policies:[...policies,{policyname:'extra',digest:'b'.repeat(64)}]},
    {...goodWriter,policies:policies.map((p,i)=>i?p:{...p,digest:'b'.repeat(64)})}])
    assert.equal((await run(reg,pool(row))).status,'UNVERIFIED');
  assert.equal((await run(reg,pool(goodWriter,1))).status,'UNVERIFIED');
  assert.equal((await run(reg,denied,stamp+60000)).status,'UNVERIFIED');
});
test('writer login parser never accepts the historical probe or BCI writer as the dedicated role',()=>{
  const prefix='postgresql://',suffix=':fixture@ep-fancy-queen-b30g0cjn.c-4.ap-southeast-1.aws.neon.tech/bros_intelligence_dev';
  const role='bros_demand_paused_plan_writer';
  assert.equal(parseNeonDevConnection(prefix+role+suffix,role).user,role);
  for(const other of ['bros_demand_preview_journal','bci_dev_evidence_writer_restricted'])assert.throws(()=>parseNeonDevConnection(prefix+other+suffix,role));
});
test('hosted durable preflight endpoint cannot accept a caller grant or enable execution',async()=>{
  let checked=0;
  const handler=createPausedCampaignHttpHandler({enabled:()=>true,providerActionsEnabled:()=>false,now:()=>stamp,
    authorize:async()=>freshScope,service:()=>({stage:async()=>{throw Error('must never write');}}),
    inspectDurableJournal:async(s,h)=>{checked++;assert.equal(h,hash);return {status:'READ_ONLY_WRITER_PREFLIGHT_PASS',writeEnabled:false,durableAppendVerified:false,providerExecutionVerified:false};}});
  const origin='https://'+exactJpgReuse.previewHost;
  const send=(data,where=origin)=>handler(new Request(where+'/api/internal/demand-meta-campaigns',{method:'POST',
    headers:{Origin:where,'Content-Type':'application/json',Authorization:'Bearer a.b.c'},body:JSON.stringify(data)}));
  const request={action:'verify_durable_journal_preflight',draft};
  assert.equal((await send({...request,grant:reg})).status,400);
  assert.equal((await send(request,'https://other.test')).status,400);
  assert.equal(checked,0);
  const res=await send(request);assert.equal(res.status,200);const body=await res.json();
  assert.equal(body.writeEnabled,false);assert.equal(body.durableAppendVerified,false);assert.equal(body.creationAuthorized,false);
  assert.equal(checked,1);
  assert.equal((await send({action:'create_paused',draft,planSha256:hash,authorization:'CREATE_PAUSED_ONLY'})).status,403);
});

test('combined review binds both checks to one plan, rechecks creative expiry, and never unlocks writes',async()=>{
  let time=stamp,creativeCalls=0,journalCalls=0,mode='pass';
  const handler=createPausedCampaignHttpHandler({enabled:()=>true,providerActionsEnabled:()=>false,now:()=>time,
    authorize:async()=>freshScope,service:()=>({stage:async()=>{throw Error('must never write');}}),
    verifyJpgEligibility:async(s,p,h)=>{creativeCalls++;assert.deepEqual(s,freshScope);assert.equal(p.planSha256,hash);
      assert.equal(h,exactJpgReuse.previewHost);return mode==='missing'?null:{state:'PAUSED_JPG_CREATIVE_ELIGIBILITY_VERIFIED',
        planSha256:mode==='wrong'?'b'.repeat(64):hash,imageHash:p.imageHash,expiresAt:new Date(stamp+60000).toISOString(),
        creationAuthorized:false,activationAuthorized:false,spendAuthorized:false};},
    inspectDurableJournal:async(s,h)=>{journalCalls++;assert.deepEqual(s,freshScope);assert.equal(h,hash);
      if(mode==='expired')time=stamp+60000;
      return {status:mode==='journal'?'UNVERIFIED':'READ_ONLY_WRITER_PREFLIGHT_PASS',writeEnabled:false,
        durableAppendVerified:false,providerExecutionVerified:false};}});
  const origin='https://'+exactJpgReuse.previewHost;
  const send=(data,where=origin)=>handler(new Request(where+'/api/internal/demand-meta-campaigns',{method:'POST',
    headers:{Origin:where,'Content-Type':'application/json',Authorization:'Bearer a.b.c'},body:JSON.stringify(data)}));
  const request={action:'review_single_plan_acceptance',draft};
  assert.equal((await send({...request,approval:true})).status,400);
  assert.equal((await send(request,'https://other.test')).status,400);
  assert.equal(creativeCalls+journalCalls,0);
  for(mode of ['pass','missing','wrong','journal','expired']){
    time=stamp;const res=await send(request);assert.equal(res.status,200);
    const body=await res.json();assert.equal(body.status,mode==='pass'?'READ_ONLY_GATES_VERIFIED':'READ_ONLY_GATES_INCOMPLETE');
    assert.equal(body.planSha256,hash);assert.equal(body.canCreate,false);assert.equal(body.creationAuthorized,false);
    assert.equal(body.durableAppendVerified,false);assert.ok(body.blockers.includes('LIVE_ACCEPTANCE_LOCKED'));
  }
  assert.equal(creativeCalls,5);assert.equal(journalCalls,5);
  assert.equal((await send({action:'create_paused',draft,planSha256:hash,authorization:'CREATE_PAUSED_ONLY'})).status,403);
});

test('a server-owned Preview admin pin permits only the exact single non-inheritable and non-assumable edge',async()=>{
  let queries=0;
  const pin={grantee:'fixture_operator',grantor:'fixture_cloud_admin'};
  const edge={role:'bros_demand_paused_plan_writer',...pin,admin:true,inherit:false,canSet:false};
  const pinned={...reg,previewAdminGrant:pin};
  const run=(registration,edges,extra={})=>inspectHostedDurableJournal(()=>({connect:async()=>({
    query:async(sql)=>{queries++;return {rows:sql.includes('AS connection_ok')?[{...goodWriter,...extra,role_memberships:edges}]:sql.includes('AS unexpected')?[{unexpected:0}]:[]};},release:()=>{}})}),
    JSON.stringify(registration),freshScope,hash,()=>stamp);
  for(const invalid of [null,{...pin,arbitrary:true},{...pin,grantee:'bros_demand_paused_plan_writer'},{...pin,grantor:'bad grantor'}])
    assert.equal((await run({...reg,previewAdminGrant:invalid},[edge])).status,'UNVERIFIED');
  assert.equal(queries,0);
  assert.deepEqual(await run(pinned,[edge]),{status:'READ_ONLY_WRITER_PREFLIGHT_PASS',writeEnabled:false,durableAppendVerified:false,providerExecutionVerified:false});
  assert.equal((await run(reg,[edge])).status,'UNVERIFIED');
  assert.equal((await run(pinned,[edge],{grants_ok:false})).status,'UNVERIFIED');
  for(const edges of [undefined,[],[edge,edge],[{...edge,grantee:'other'}],[{...edge,grantor:'other'}],
    [{...edge,role:'other',grantee:edge.role}],[{...edge,admin:false}],[{...edge,inherit:true}],[{...edge,canSet:true}]])
    assert.equal((await run(pinned,edges)).status,'UNVERIFIED');
});

test('read-only Preview queries verify actual PostgreSQL memberships and policy pins', {skip:!process.env.PGLITE_QA_MODULE},async()=>{
  const {PGlite}=await import(process.env.PGLITE_QA_MODULE);
  const db=new PGlite(),writer='bros_demand_paused_plan_writer';
  try{
    await db.exec(`
      CREATE ROLE ${writer} LOGIN NOINHERIT;
      CREATE ROLE fixture_operator NOLOGIN;
      CREATE SCHEMA bci_dev;
      CREATE TABLE bci_dev.tenant_memberships(tenant_id uuid, principal_id uuid, product text, active boolean, revoked_at timestamptz);
      CREATE TABLE bci_dev.demand_meta_pilot_events(tenant_id uuid, principal_id uuid, product text, policy_key text);
      INSERT INTO bci_dev.tenant_memberships VALUES ('${freshScope.tenantId}','${freshScope.principalId}','demand',true,NULL);
      ALTER TABLE bci_dev.tenant_memberships ENABLE ROW LEVEL SECURITY;
      ALTER TABLE bci_dev.tenant_memberships FORCE ROW LEVEL SECURITY;
      ALTER TABLE bci_dev.demand_meta_pilot_events ENABLE ROW LEVEL SECURITY;
      ALTER TABLE bci_dev.demand_meta_pilot_events FORCE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA bci_dev TO ${writer};
      GRANT SELECT(tenant_id,principal_id,product,active,revoked_at) ON bci_dev.tenant_memberships TO ${writer};
      GRANT SELECT,INSERT ON bci_dev.demand_meta_pilot_events TO ${writer};
      CREATE POLICY demand_reviewed_plan_membership ON bci_dev.tenant_memberships FOR SELECT TO ${writer}
        USING (tenant_id::text=current_setting('bci.tenant_id',true) AND principal_id::text=current_setting('bci.principal_id',true) AND product='demand');
      CREATE POLICY demand_reviewed_plan_read ON bci_dev.demand_meta_pilot_events FOR SELECT TO ${writer}
        USING (tenant_id::text=current_setting('bci.tenant_id',true) AND principal_id::text=current_setting('bci.principal_id',true)
          AND product='demand' AND policy_key='bros-demand-paused-v1:${hash}');
      CREATE POLICY demand_reviewed_plan_append ON bci_dev.demand_meta_pilot_events FOR INSERT TO ${writer} WITH CHECK (false);
      GRANT ${writer} TO fixture_operator WITH ADMIN TRUE, INHERIT FALSE, SET FALSE;
    `);
    const p=await db.query(`SELECT policyname,encode(sha256(convert_to(jsonb_build_array(tablename,policyname,permissive,roles,cmd,qual,with_check)::text,'UTF8')),'hex') AS digest
      FROM pg_policies WHERE schemaname='bci_dev' ORDER BY policyname`);
    const now=Date.now(), registration={...reg,policies:p.rows,
      registeredAt:new Date(now-1000).toISOString(),appendUntil:new Date(now+60000).toISOString()};
    const names=(await db.query('SELECT current_database() AS database, current_user AS grantor')).rows[0];
    assert.ok(['postgres','template1'].includes(names.database));
    const pin={grantee:'fixture_operator',grantor:names.grantor};
    await db.exec('SET SESSION AUTHORIZATION '+writer);
    const queries=[];
    const pool=()=>({connect:async()=>({query:async(sql,params=[])=>{
      queries.push(sql);
      // PGlite's disposable DB name differs by version; live still pins its DEV database.
      return db.query(sql.replace("current_database()='bros_intelligence_dev'","current_database()='"+names.database+"'"),params);
    },release:()=>{}})});
    const run=(cfg)=>inspectHostedDurableJournal(pool,JSON.stringify(cfg),freshScope,hash);
    assert.equal((await run(registration)).status,'UNVERIFIED');
    assert.equal((await run({...registration,previewAdminGrant:{...pin,grantor:'someone_else'}})).status,'UNVERIFIED');
    assert.deepEqual(await run({...registration,previewAdminGrant:pin}),{status:'READ_ONLY_WRITER_PREFLIGHT_PASS',
      writeEnabled:false,durableAppendVerified:false,providerExecutionVerified:false});
    assert.equal(queries.filter(q=>q==='BEGIN READ ONLY').length,3);
    assert.ok(!queries.some(q=>/^\s*(INSERT|UPDATE|DELETE|ALTER|GRANT|SET ROLE)\b/i.test(q)));
  }finally{await db.close();}
});

test('bounded standalone HTTP operations cannot fall back to legacy creation or retry',async()=>{
  let legacy=0,entered=[];
  const handler=createPausedCampaignHttpHandler({enabled:()=>true,providerActionsEnabled:()=>false,
    authorize:async()=>freshScope,service:()=>({stage:async()=>{legacy++;},reconcile:async()=>{legacy++;},retryCreative:async()=>{legacy++;}}),
    boundedPreviewOperation:async req=>{entered.push(req.operation);assert.equal(req.hash,hash);
      assert.deepEqual(req.scope,freshScope);assert.equal(req.host,exactJpgReuse.previewHost);await req.reauthorize();return null;}});
  const origin='https://'+exactJpgReuse.previewHost;
  const send=data=>handler(new Request(origin+'/api/internal/demand-meta-campaigns',{method:'POST',headers:{
    Origin:origin,'Content-Type':'application/json',Authorization:'Bearer a.b.c'},body:JSON.stringify(data)}));
  const base={draft,planSha256:hash};
  for(const [action,authorization] of [['create_paused','CREATE_PAUSED_ONLY'],['reconcile','RECONCILE_PAUSED_ONLY']])
    assert.equal((await send({action,authorization,...base})).status,403);
  assert.equal((await send({action:'retry_creative',authorization:'RETRY_RECONCILED_PAUSED_CREATIVE',recoveryReceipt:'fixture',...base})).status,403);
  assert.equal((await send({action:'create_paused',authorization:'CREATE_PAUSED_ONLY',ownerApproved:true,...base})).status,400);
  assert.equal(legacy,0);
  assert.deepEqual(entered,['stage','reconcile']);
});
