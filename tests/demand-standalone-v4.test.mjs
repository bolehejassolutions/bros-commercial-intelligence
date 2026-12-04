import test from "node:test";
import assert from "node:assert/strict";
import { ACQ_V3, ACQ_V4, acqObjectsFor, parseAcqReport } from "../lib/demand/acq-v3-report.ts";
import { createDemandOperatorStatusHandler } from "../lib/demand/meta-operator-http.ts";

const endpoint = "https://preview.example/api/internal/demand-meta?view=acq-v4&since=2026-12-04&until=2026-12-04";
const jwt = { authorization:"Bearer synthetic.operator.token" };
const scope = {tenantId:"synthetic_tenant",principalId:"synthetic_operator"};

function fixture({v4=true, corrupt=false, authorize=async()=>scope}={}) {
  const reads = [];
  const handler = createDemandOperatorStatusHandler({
    acqV3:true, acqV4:v4, enabled:()=>true,
    accountId:ACQ_V4.account, campaignId:ACQ_V3.campaign, apiVersion:"v26.0",
    authorize, readToken:()=>"synthetic-read-only-credential",now:()=>new Date("2026-12-05T00:00:00Z"),
    transport:async(raw,init)=>{
      assert.equal(init.method,"GET");
      const url=new URL(raw);
      assert.equal(url.origin,"https://graph.facebook.com");
      const [,version,id,insights]=url.pathname.split("/");
      assert.equal(version,"v26.0");
      const item=acqObjectsFor("acq-v4").find(x=>x.id===id);
      assert.ok(item, "Object must be a pinned V4 member");
      reads.push(id+(insights?"/insights":""));
      const row = {id, account_id:ACQ_V4.account.slice(4), name:item.kind, status:"ACTIVE", effective_status:"ACTIVE"};
      const configs = item.kind==="account" ? {account_status:1, currency:"MYR", timezone_name:"Asia/Kuala_Lumpur"} :
        item.kind==="campaign" ? {} : {campaign_id:corrupt ? ACQ_V3.campaign : ACQ_V4.campaign};
      Object.assign(row, configs);
      if (item.kind==="ad") row.adset_id=ACQ_V4.adset;
      if (!insights) return {ok:true,json:async()=>row};
      if (item.kind==="ad" && id===ACQ_V4.ads[5]) return {ok:true,json:async()=>({data:[]})};
      const collection={...row,[item.kind+"_id"]:item.kind==="account"?ACQ_V4.account.slice(4):id,account_currency:"MYR",date_start:"2026-12-04",date_stop:"2026-12-04",
        spend:"2.63", impressions:"742", clicks:"17", reach:"678",
        actions:[{action_type:"link_click",value:"13"},{action_type:"landing_page_view",value:"12"},{action_type:"omni_landing_page_view",value:"12"}]};
      return {ok:true,json:async()=>({data:[collection]})};
    }
  });
  return {reads,run:(url=endpoint,method="GET",headers=jwt)=>handler(new Request(url,{method,headers}))};
}

test("V4 reads only its pinned account hierarchy; duplicate LPV aliases are not added",async()=>{
  const f=fixture();const r=await f.run();assert.equal(r.status,200);
  assert.match(r.headers.get("cache-control"),/no-store/);assert.equal(r.headers.get("vary"),"Authorization");
  const report=await r.json();
  assert.equal(report.objects.length,9);assert.equal(f.reads.length,18);
  assert.deepEqual(parseAcqReport(report,"2026-12-04","2026-12-04","acq-v4"),report);
  assert.equal(parseAcqReport(report,"2026-12-04","2026-12-04"),null);
  assert.equal(report.objects[1].insights.landingPageViews,12);
  assert.equal(report.objects[1].insights.purchases,null);
  assert.equal(report.objects[8].insights.state,"NO_ROWS_NOT_ZERO");
  assert.equal(report.verifiedPaidOrders,null);assert.equal(report.executionAllowed,false);
  assert.equal(parseAcqReport({...report,objects:report.objects.map((o,i)=>i===1?{...o,id:ACQ_V3.campaign}:o)},"2026-12-04","2026-12-04","acq-v4"),null);
});

test("V4 is opt-in, rejects unapproved IDs and mutation methods without provider calls",async()=>{
  for(const [f,args,expected] of [
    [fixture({v4:false}),[],404],[fixture(),[endpoint+"&account_id="+ACQ_V4.account],400],
    [fixture(),[endpoint+"&view=acq-v3"],400],[fixture(),[endpoint,"GET",{}],401],
    [fixture(),[endpoint,"POST"],405],
  ]){assert.equal((await f.run(...args)).status,expected);assert.equal(f.reads.length,0);}
});

test("V4 refuses cross-campaign rows and revalidates the operator before returning data",async()=>{
  assert.equal((await fixture({corrupt:true}).run()).status,502);
  let c=0;
  const r=await fixture({authorize:async()=>++c===1?scope:{...scope,tenantId:"different_tenant"}}).run();
  assert.equal(r.status,403);assert.equal(c,2);assert.equal((await r.json()).objects,undefined);
});
