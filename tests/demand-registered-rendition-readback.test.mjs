import assert from "node:assert/strict";
import test from "node:test";
import { createPausedCampaignHttpHandler } from "../lib/demand/meta-paused-campaign-http.ts";

const origin="https://bros-demand-test.vercel.app", url=origin+"/api/internal/demand-meta-campaigns";
const scope={principalId:"fixture-owner",tenantId:"fixture-tenant"};
const pinned=["52180a6b20a5780e9c340158c04ef475","dc3eb53c7e177c9cf35727bd0aae81ac142919c9a4e1b3686bc5f691eac730fb"];
function fixture({match="EXACT_BYTES",on=true,expiry=false,deny=false}={}){
  let hits=0, writes=0;
  const run=createPausedCampaignHttpHandler({
    enabled:()=>true, providerActionsEnabled:()=>false, registeredRenditionReview:on,
    authorize:async()=>{if(deny)throw Error();return scope},
    now:()=>Date.parse(expiry?"2026-12-11T20:30:00.000Z":"2026-12-10T21:00:00.000Z"),
    service:()=>({ matchReviewedImage:async(...args)=>{hits++;assert.deepEqual(args,pinned);return match;},
      stage:async()=>{writes++;throw Error("Unexpected live write")} }),
  });
  return { counts:()=>[hits,writes], async send(payload, opts={}){
    return run(new Request(url,{method:"POST",
      headers:{Authorization:"Bearer fixture.jwt.sig",Origin:origin,"Content-Type":"application/json",...opts},body:JSON.stringify(payload)}));
  }};
}
const request={action:"review_registered_rendition"};
test("protected readback checks one exact Meta rendition, never grants approval",async()=>{
  const f=fixture(),res=await f.send(request),data=await res.json();
  assert.equal(res.status,200);
  assert.match(res.headers.get("cache-control"),/no-store/);
  assert.equal(data.state,"REVIEWED_META_RENDITION_MATCH");
  for(const field of ["contentApprovalVerified","metaUploadAllowed","campaignExecutionAllowed","spendAuthorized"])
    assert.equal(data[field],false);
  assert.deepEqual(f.counts(),[1,0]);
  const deny = await f.send({action:"create_paused",draft:{},planSha256:"a".repeat(64),authorization:"CREATE_PAUSED_ONLY"});
  assert.equal(deny.status,403);
  assert.deepEqual(f.counts(),[1,0]);
});
test("not available outside standalone, expired, or unauthenticated; rejects caller fields",async()=>{
  const f=fixture();
  assert.equal((await f.send({...request,imageHash:pinned[0]})).status,400);
  assert.equal((await f.send({...request,url:"https://example.com/img",digest:pinned[1]})).status,400);
  assert.equal((await f.send(request,{Origin:"https://example.com"})).status,403);
  assert.deepEqual(f.counts(),[0,0]);
  for(const [opts,status] of [[{on:false},400],[{deny:true},403],[{expiry:true},200]]){
    const fixed=fixture(opts),r=await fixed.send(request);
    assert.equal(r.status,status);
    if(opts.expiry)assert.equal((await r.json()).state,"UNVERIFIED");
    assert.deepEqual(fixed.counts(),[0,0]);
  }
});
test("a changed or unavailable provider file is not verified",async()=>{
  for(const [match,state] of [["DIFFERENT_BYTES","PROVIDER_RENDITION_CHANGED"],["UNVERIFIED","UNVERIFIED"]]){
    const f=fixture({match}); assert.equal((await (await f.send(request)).json()).state,state);
    assert.deepEqual(f.counts(),[1,0]);
  }
});

import { reviewRegisteredOriginalJpgForPlan } from '../lib/demand/registered-rendition-readback.ts';
import { REGISTERED_JPG_PLAN_SHA256 } from '../lib/demand/registered-jpg-plan-ref.ts';
const exact={planSha256:REGISTERED_JPG_PLAN_SHA256,imageHash:pinned[0],status:'PAUSED'};
const time=Date.parse('2026-12-10T21:00:00.000Z');
test('one original JPG gives immutable unsigned review evidence on the exact PAUSED plan',async()=>{
  let hits=0;
  const result=await reviewRegisteredOriginalJpgForPlan(exact,()=>time,async(...args)=>{hits++;assert.deepEqual(args,pinned);return 'EXACT_BYTES'});
  assert.equal(result.format,'BROS_DEMAND_ORIGINAL_JPG_REVIEW_V1');
  assert.equal(result.state,'REVIEWED_META_RENDITION_MATCH');
  assert.equal(result.image.mime,'image/jpeg');
  assert.equal(result.image.renditionSha256,pinned[1]);
  assert.notEqual(result.image.sourceSha256,result.image.renditionSha256);
  assert.equal(result.reviewOnly,true);assert.equal(hits,1);
  for(const k of ['contentApprovalVerified','metaUploadAllowed','campaignExecutionAllowed','activationAuthorized','spendAuthorized'])assert.equal(result[k],false);
  assert.equal(Object.hasOwn(result,'signature'),false);
});
test('other plan or JPG never hits Meta; expired, changed and uncertain bytes never pass',async()=>{
  const no=()=>{throw Error('Provider must stay untouched');};
  for(const p of [{...exact,planSha256:'a'.repeat(64)},{...exact,imageHash:'a'.repeat(32)},{...exact,status:'ACTIVE'}]){
    assert.equal(await reviewRegisteredOriginalJpgForPlan(p,()=>time,no),null);
  }
  const e=Date.parse('2026-12-11T20:30:00.000Z');
  assert.equal((await reviewRegisteredOriginalJpgForPlan(exact,()=>e,no)).state,'UNVERIFIED');
  let t=time;
  assert.equal((await reviewRegisteredOriginalJpgForPlan(exact,()=>t,async()=>{t=e;return 'EXACT_BYTES'})).state,'UNVERIFIED');
  assert.equal((await reviewRegisteredOriginalJpgForPlan(exact,()=>time,async()=>'DIFFERENT_BYTES')).state,'PROVIDER_RENDITION_CHANGED');
});
test('new path rejects supplied evidence, unapproved plan, and legacy environment',async()=>{
  const payload={action:'review_registered_jpg_plan',draft:{}};
  const f=fixture(),legacy=fixture({on:false});
  assert.equal((await f.send({...payload,sourceSha256:pinned[1]})).status,400);
  assert.equal((await f.send(payload)).status,409);
  assert.equal((await legacy.send(payload)).status,400);
  assert.deepEqual(f.counts(),[0,0]);
  assert.deepEqual(legacy.counts(),[0,0]);
});
