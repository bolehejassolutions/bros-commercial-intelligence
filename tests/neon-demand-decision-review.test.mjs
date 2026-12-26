import test from "node:test";
import assert from "node:assert/strict";
import {parseDemandDecisionReview} from "../lib/bci/demand-decision-review-contract.ts";
import {createDemandDecisionReviewHttpHandler} from "../lib/bci/neon-demand-decision-review-http.ts";
const origin="https://bci.example.test";
const path=origin+"/api/internal/neon-lineage-receipt?operation=demand-meta-review-v1";
const preview={VERCEL_ENV:"preview",VERCEL_GIT_COMMIT_REF:"feat/neon-bci-dev-ledger-20261025",BCI_NEON_DEV_PRIVATE_READS:"enabled"};
const result={scope:"internal-development",historical:true,periodStart:"2026-10-07T16:00:00.000Z",periodEnd:"2026-10-27T15:59:59.000Z",
  observed:{spendMinor:12493,inlineLinkClicks:63,landingPageViews:33,metaAttributedPurchases:1,pixelPurchaseEvents:1},
  evidenceRoot:"confirmed",signal:"not_confirmed",caseLink:"review",nextStep:"confirm_signal",
  providerAttested:false,actionAuthorized:false,outcomeVerified:false,learningRecorded:false,verifiedPaidOrders:null,verifiedCpaMinor:null,causalLift:null};
const req=(url=path,headers={},method="GET")=>new Request(url,{method,headers:{authorization:"Bearer aaa.bbb.ccc",...headers}});
test("review route only permits fixed DEV GET, no production or unsigned access",async()=>{
  let calls=0;
  const h=createDemandDecisionReviewHttpHandler({env:()=>preview,review:async()=>{calls++;return result;}});
  for(const [request,status] of [[req(path,{},"POST"),405],[req(path.replace("operation=","tenant=")),400],
    [req(path+"&product=content"),400],[req(path,{"x-tenant-id":"foreign"}),400],
    [req(path,{"x-bci-tenant-id":"foreign"}),400],[req(path,{origin:"https://else.test"}),403],
    [req(path,{"sec-fetch-site":"cross-site"}),403],[req(path,{authorization:""}),401]]) {
    assert.equal((await h(request)).status,status);
  }assert.equal(calls,0);
  const success=await h(req());assert.equal(success.status,200);assert.match(success.headers.get("cache-control"),/no-store/);
  assert.deepEqual(await success.json(),result);assert.equal(calls,1);
  const prod=createDemandDecisionReviewHttpHandler({env:()=>({...preview,VERCEL_ENV:"production"}),review:async()=>{calls++;return result;}});
  assert.equal((await prod(req())).status,404);assert.equal(calls,1);
});
test("strict client/server contract rejects authority, unknown fields and accessor values",async()=>{
  assert.deepEqual(parseDemandDecisionReview(result),result);
  for(const delta of [{historical:false},{actionAuthorized:true},{verifiedPaidOrders:1},{learningRecorded:true},
    {nextStep:"reconcile_paid_order"},{providerAttested:true},{secret:"private"},{observed:{...result.observed,metaAttributedPurchases:-1}}])
    assert.throws(()=>parseDemandDecisionReview({...result,...delta}),/BCI_DEMAND_REVIEW_DENIED/);
  let getterCalls=0;const v={...result};Object.defineProperty(v,"signal",{enumerable:true,get(){getterCalls++;return "confirmed";}});
  assert.throws(()=>parseDemandDecisionReview(v));assert.equal(getterCalls,0);
  const h=createDemandDecisionReviewHttpHandler({env:()=>preview,review:async()=>({...result,verifiedPaidOrders:1})});
  assert.equal((await h(req())).status,403);
});