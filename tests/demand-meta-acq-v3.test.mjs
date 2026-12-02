import test from "node:test";
import assert from "node:assert/strict";
import { demandMetaReportingDate } from "../lib/demand/meta-reporting-date.ts";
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
