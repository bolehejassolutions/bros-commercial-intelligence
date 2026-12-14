import test from "node:test";
import assert from "node:assert/strict";
import { demandMetaReportingDate } from "../lib/demand/meta-reporting-date.ts";
import { reviewAcqFlight, landingFunnel, attributionHandoff } from "../lib/demand/acq-v3-review.ts";
import { ACQ_V3, acqObjects, metricKeys, parseAcqReport } from "../lib/demand/acq-v3-report.ts";
import { createDemandOperatorStatusHandler } from "../lib/demand/meta-operator-http.ts";
import { createPausedCampaignHttpHandler } from "../lib/demand/meta-paused-campaign-http.ts";
import { createPilotHttpHandler } from "../lib/demand/meta-pilot-http.ts";
import { acqFixture } from "./browser/demand-monitor-acq-fixture.ts";

const query = "https://preview.example/api/internal/demand-meta?view=acq-v3&since=2026-12-01&until=2026-12-01";
const jwt = {authorization:"Bearer synthetic.operator.token"};
const scope = {tenantId:"tenant_acq_demo",principalId:"operator_acq_demo"};
const response = body => ({ok:true,status:200,json:async()=>body});
function monitor({change=(body)=>body, authorize=async()=>scope, ...overrides}={}) {
  const reads=[];
  const handler=createDemandOperatorStatusHandler({
    acqV3:true,enabled:()=>true,accountId:ACQ_V3.account,campaignId:"123456",apiVersion:"v26.0",
    authorize, readToken:()=>"synthetic-read-only-credential",now:()=>new Date("2026-12-03T01:00:00Z"),
    transport:async(input,init)=>{
      const url=new URL(input);reads.push(url.pathname);
      assert.equal(url.origin,"https://graph.facebook.com");
      assert.equal(init.method,"GET");assert.equal(init.redirect,"error");assert.equal(init.cache,"no-store");
      assert.equal(init.headers.Authorization,"Bearer synthetic-read-only-credential");
      assert.ok(!input.includes("credential"));
      return response(change(acqFixture(url),url));
    },...overrides,
  });
  return {reads,run:(target=query,method="GET",headers=jwt)=>handler(new Request(target,{method,headers}))};
}

test("authenticated ACQ-V3 reads six pinned objects and six scoped reports, preserves sen, nulls and explicit zeros",async()=>{
  const m=monitor();const r=await m.run();assert.equal(r.status,200);const data=await r.json();
  assert.deepEqual(parseAcqReport(data,"2026-12-01","2026-12-01"),data);
  assert.deepEqual(data.objects.map(x=>x.id),acqObjects.map(x=>x.id));assert.equal(m.reads.length,12);
  assert.equal(data.objects[1].settings.lifetimeBudgetMinor,35000);assert.equal(data.objects[1].settings.dailyBudgetMinor,null);
  assert.equal(data.objects[1].settings.start,"2026-12-01T00:00:00.000Z");
  assert.deepEqual(data.objects[2].settings.countries,["MY"]);assert.equal(data.objects[2].settings.dataset,"1636131111400103");
  const campaign=data.objects[1].insights;
  assert.deepEqual([campaign.spend,campaign.reach,campaign.ctr,campaign.cpc,campaign.cpm,campaign.purchases,campaign.cpa],[12.34,88,2,6.17,123.4,2,6.17]);
  assert.equal(data.objects[4].insights.purchases,0);assert.equal(data.objects[4].insights.cpa,null);
  assert.equal(data.objects[5].insights.state,"NO_ROWS_NOT_ZERO");
  assert.ok(metricKeys.every(k=>data.objects[5].insights[k]===null));
  assert.equal(data.verifiedPaidOrders,null);assert.equal(data.executionAllowed,false);
  assert.ok(!JSON.stringify(data).includes(scope.tenantId));
});

test("omitted metrics and conflicting purchase aliases stay unknown without discarding the other observed metrics",async()=>{
  const m=monitor({change:(body,url)=>{
    if(url.pathname.endsWith(ACQ_V3.campaign+"/insights")){
      const row=body.data[0];delete row.reach;delete row.spend;row.actions[1].value="1";
    }
    return body;
  }});
  const data=await (await m.run()).json();const i=data.objects[1].insights;
  assert.equal(i.reach,null);assert.equal(i.spend,null);assert.equal(i.cpa,null);assert.equal(i.purchases,null);
  assert.equal(i.conflictingPurchases,true);assert.equal(i.impressions,100);
  assert.equal(parseAcqReport({...data,objects:[...data.objects].reverse()},data.since,data.until),null);
});

test("every configuration and Insights row must belong to the approved hierarchy and requested window",async()=>{
  for(const change of [
    (b,u)=>u.pathname.endsWith(ACQ_V3.ads[0])?{...b,adset_id:"999999"}:b,
    (b,u)=>u.pathname.endsWith(ACQ_V3.adset+"/insights")?{data:[{...b.data[0],campaign_id:"999999"}]}:b,
    (b,u)=>u.pathname.endsWith(ACQ_V3.campaign+"/insights")?{...b,paging:{next:"more"}}:b,
    (b,u)=>u.pathname.endsWith(ACQ_V3.account+"/insights")?{data:[{...b.data[0],date_stop:"2026-12-02"}]}:b,
  ]){
    const r=await monitor({change}).run();assert.equal(r.status,502);assert.equal((await r.json()).objects,undefined);
  }
});

test("wrong account, missing session, extra object IDs, future windows, and non-GET do not reach Graph",async()=>{
  for (const [opts,target,method,headers,status] of [
    [{acqV3:false},query,"GET",jwt,404],[{accountId:"act_999999"},query,"GET",jwt,503],
    [{},query,"GET",{},401],[{},query+"&campaign_id=123456","GET",jwt,400],[{},query,"POST",jwt,405],
    [{},query.replace("until=2026-12-01","until=2027-01-01"),"GET",jwt,400],
  ]){
    const m=monitor(opts);assert.equal((await m.run(target,method,headers)).status,status);assert.equal(m.reads.length,0);
  }
  let checks=0;
  const m=monitor({authorize:async()=>++checks===1?scope:{...scope,tenantId:"tenant_reassigned"}});
  const r=await m.run();assert.equal(r.status,403);assert.equal((await r.json()).objects,undefined);assert.equal(checks,2);
});

test("both campaign execution endpoints default to closed before a journal or provider operation",async()=>{
  const origin="https://preview.example";
  const deps={enabled:()=>true,authorize:async()=>scope,service:()=>({})};
  const form=new FormData();form.set("action","pause");
  const r=await createPilotHttpHandler(deps)(new Request(origin+"/api/internal/demand-meta-pilot",
    {method:"POST",headers:{...jwt,origin},body:form}));assert.equal(r.status,403);
  const creator=createPausedCampaignHttpHandler(deps);
  for (const [action,authorization] of [["create_paused","CREATE_PAUSED_ONLY"],["reconcile","RECONCILE_PAUSED_ONLY"],["retry_creative","RETRY_RECONCILED_PAUSED_CREATIVE"]]) {
    const body={action,authorization,draft:{},planSha256:"0".repeat(64),...(action==="retry_creative"?{recoveryReceipt:"fixture"}:{})};
    const r=await creator(new Request(origin+"/api/internal/demand-meta-campaigns",{method:"POST",
      headers:{...jwt,origin,"content-type":"application/json"},body:JSON.stringify(body)}));assert.equal(r.status,403);
  }
});

test("HTML date values roll over at Malaysian midnight regardless of the host timezone", () => {
  assert.equal(demandMetaReportingDate(new Date("2026-12-02T15:59:59Z")), "2026-12-02");
  assert.equal(demandMetaReportingDate(new Date("2026-12-02T16:00:00Z")), "2026-12-03");
});

test("operator flight checks distinguish changed, missing and exact Meta values", async () => {
  const report = await (await monitor().run()).json();
  assert.ok(reviewAcqFlight(report).every(check => check.state === "Matches"));
  report.objects[1].settings.lifetimeBudgetMinor = 14000;
  report.objects[2].settings.ageMin = null;
  report.objects[2].settings.countries = ["MY","SG"];
  const checks = Object.fromEntries(reviewAcqFlight(report).map(check=>[check.label,check]));
  assert.equal(checks["Campaign lifetime budget"].state, "Differs");
  assert.equal(checks["Minimum age"].state, "Unknown");
  assert.equal(checks["Ad set countries"].state, "Differs");
  assert.equal(checks["Maximum age"].state, "Matches");
  const row = report.objects[1];
  Object.assign(row.insights,{spend:35.93,linkClicks:13,landingPageViews:1});
  assert.equal(landingFunnel(row).viewRate,100/13);
  assert.equal(landingFunnel(row).costPerView,35.93);
  Object.assign(row.insights,{spend:0,landingPageViews:0});
  assert.equal(landingFunnel(row).viewRate,0);
  assert.equal(landingFunnel(row).costPerView,null);
  row.insights.linkClicks=null;
  assert.equal(landingFunnel(row).viewRate,null);
  const handoff=attributionHandoff(report);
  assert.equal(handoff.utmCampaign,"bros-sell-acq-v3");
  assert.equal(handoff.ga4Property,"554239455");
  assert.equal(handoff.paidOrders,null);
  assert.equal(handoff.settledRevenue,null);
});

test("operator simulation is bound to tenant, exact operation and current flight before approval",async()=>{
  const report=await (await monitor().run()).json();
  const clock=Date.parse("2026-12-03T04:00:00.000Z");
  let now=clock, activeScope=scope, writes=0;
  const handler=createPausedCampaignHttpHandler({
    enabled:()=>true, now:()=>now, authorize:async()=>activeScope,
    readAcq:async()=>structuredClone(report),
    service:()=>{writes++;throw Error("Unreachable management transport");},
  });
  const api="https://preview.example/api/internal/demand-meta-campaigns";
  const post=payload=>handler(new Request(api,{method:"POST",headers:{...jwt,origin:"https://preview.example","content-type":"application/json"},
    body:JSON.stringify(payload)}));
  const draft=(operation,name="")=>({action:"review_acq_operation",since:report.since,until:report.until,draft:{operation,name}});
  for (const row of [["pause","","PAUSED",1],["activate","","ACTIVE",0],["edit","Revised draft name","ACTIVE",1],["create","New paused draft","PAUSED",3]]) {
    const proposal=draft(row[0],row[1]);
    const reviewed=await post(proposal);
    assert.equal(reviewed.status,200);const preview=await reviewed.json();
    assert.equal(preview.state,"REVIEWED");assert.equal(preview.after,row[2]);assert.equal(preview.changes.length,row[3]);
    const approve={...proposal,action:"rehearse_acq_operation",approvedDigest:preview.digest,expiresAt:preview.expiresAt};
    const result=await (await post(approve)).json();
    assert.equal(result.state,"REHEARSED");assert.equal(result.providerWrites,0);
    assert.deepEqual(await (await post(approve)).json(),result);
    assert.equal((await post({...approve,approvedDigest:"0".repeat(64)})).status,409);
    activeScope={...scope,tenantId:"other_tenant"};
    assert.equal((await post(approve)).status,409);activeScope=scope;
    now=preview.expiresAt;
    assert.equal((await post(approve)).status,409);now=clock;
  }
  const proposal=draft("edit","Review only");
  assert.equal((await post({...proposal,draft:{...proposal.draft,budget:90000}})).status,400);
  assert.equal((await post({...proposal,accountId:"9999"})).status,400);
  const first=await (await post(proposal)).json();
  report.objects[1].name="Changed outside DEMAND";
  assert.equal((await post({...proposal,action:"rehearse_acq_operation",approvedDigest:first.digest,expiresAt:first.expiresAt})).status,409);
  report.objects[2].settings.ageMax=45;
  assert.equal((await post(proposal)).status,409);
  assert.equal(writes,0);
});
