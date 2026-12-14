import assert from "node:assert/strict";
import test from "node:test";
import { createGA4Handler, ga4Config, ga4Query, projectGA4, GA4_PROPERTY } from "../apps/demand/server/ga4-read.ts";

const time=new Date("2026-12-05T01:00:00Z");
const conf=ga4Config({DEMAND_GA4_READS:"enabled",
  DEMAND_GA4_WIF_AUDIENCE:"//iam.googleapis.com/projects/1234567890/locations/global/workloadIdentityPools/demand-preview/providers/vercel-preview",
  DEMAND_GA4_SERVICE_ACCOUNT:"demand-ga4-reader@sample-ga4.iam.gserviceaccount.com"});
assert.ok(conf);
const base="https://demo.vercel.app/api/internal/demand-ga4?view=acq-v4&since=2026-12-04&until=2026-12-04";
const identity={tenantId:"test",principalId:"owner"};
function headers(overrides={}) {
  const b=Buffer.from(JSON.stringify({iss:"https://oidc.vercel.com/bolehejassolutions-8492",aud:"https://vercel.com/bolehejassolutions-8492",
    sub:"owner:bolehejassolutions-8492:project:bros-demand:environment:preview",exp:time.getTime()/1000+600,...overrides})).toString("base64url");
  return {authorization:"Bearer test.operator.token","x-vercel-oidc-token":"fixture."+b+".mock"};
}
const metricHeaders=[{name:"sessions"},{name:"engagedSessions"}];
const metadata={timeZone:"Asia/Kuala_Lumpur"};
const row=(sessions,engaged)=>({metricValues:[{value:String(sessions)},{value:String(engaged)}]});
function fixture({authorize=async()=>identity,config=()=>conf, projected={metadata,metricHeaders,rowCount:1,rows:[row(11,7)]},status=200}={}) {
  const calls=[];
  const invoke=createGA4Handler({authorize,config,now:()=>time,transport:async(url,init)=>{
    calls.push({url,init,body:JSON.parse(init.body)});
    if(url.startsWith("https://sts.googleapis.com/"))return Response.json({access_token:"synthetic.exchange.credential"});
    if(url.startsWith("https://iamcredentials.googleapis.com/"))return Response.json({accessToken:"synthetic.analytics.credential"});
    return Response.json(projected,{status});
  }});
  return {calls,run:(url=base,method="GET",h=headers())=>invoke(new Request(url,{method,headers:h}))};
}
test("missing or broader credentials cannot enable the GA4 reader",()=>{
  assert.equal(ga4Config({}),null);
  assert.equal(ga4Config({DEMAND_GA4_READS:"enabled",DEMAND_GA4_WIF_AUDIENCE:"https://evil.invalid",
    DEMAND_GA4_SERVICE_ACCOUNT:conf.email}),null);
  assert.equal(ga4Config({DEMAND_GA4_READS:"enabled",DEMAND_GA4_WIF_AUDIENCE:conf.audience,
    DEMAND_GA4_SERVICE_ACCOUNT:"admin@sample-ga4.iam.gserviceaccount.com"}),null);
});
test("scope is property, exact campaign and medium, matching dates, read-only token, and safe projection",async()=>{
  const f=fixture();const response=await f.run();assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control"),/no-store/);
  assert.equal(response.headers.get("vary"),"Authorization");
  assert.equal(f.calls.length,3);
  assert.ok(f.calls.every(c=>c.init.method==="POST"&&c.init.redirect==="error"&&c.init.cache==="no-store"));
  assert.equal(f.calls[0].body.audience,conf.audience);
  assert.deepEqual(f.calls[1].body.scope,["https://www.googleapis.com/auth/analytics.readonly"]);
  assert.equal(f.calls[2].url,"https://analyticsdata.googleapis.com/v1beta/properties/"+GA4_PROPERTY+":runReport");
  assert.deepEqual(f.calls[2].body,ga4Query("acq-v4","2026-12-04","2026-12-04"));
  const filters=f.calls[2].body.dimensionFilter.andGroup.expressions.map(x=>x.filter.stringFilter.value);
  assert.deepEqual(filters,["bros-sell-acq-v4","paid_social"]);
  assert.deepEqual(await response.json(),{source:"GA4_DATA_API",view:"acq-v4",since:"2026-12-04",until:"2026-12-04",state:"reported",sessions:11,engagedSessions:7});
});
test("deny bad requests, missing operator, and non-Preview workload identities before Google",async()=>{
  for(const [f,args,status] of [
    [fixture({config:()=>null}),[],404],[fixture(),[base,"POST"],405],
    [fixture(),[base+"&property=1"],400],[fixture(),[base.replace("acq-v4","anything")],400],
    [fixture(),[base.replace("until=2026-12-04","until=2026-12-06")],400],[fixture(),[base,"GET",{}],401],
    [fixture(),[base,"GET",headers({sub:"owner:bolehejassolutions-8492:project:bros-demand:environment:production"})],503],
    [fixture({authorize:async()=>{throw Error("denied");}}),[],403],
  ]) {
    assert.equal((await f.run(...args)).status,status);
    assert.equal(f.calls.length,0);
  }
});
test("no rows, privacy flags, timezone mismatch and explicit zero stay distinct",()=>{
  assert.equal(projectGA4({metadata,metricHeaders,rowCount:0}).state,"no_rows");
  assert.deepEqual(projectGA4({metadata,metricHeaders,rowCount:1,rows:[row(0,0)]}),{state:"reported",sessions:0,engagedSessions:0});
  assert.equal(projectGA4({metadata:{...metadata,subjectToThresholding:true},metricHeaders,rowCount:1,rows:[row(5,3)]}).sessions,null);
  assert.equal(projectGA4({metadata:{timeZone:"UTC"},metricHeaders,rowCount:1,rows:[row(5,3)]}).state,"timezone_mismatch");
  assert.equal(projectGA4({metadata,metricHeaders,rowCount:1,rows:[row(1,2)]}),null);
});
test("GA4 access, quota and generic provider failures stay distinct without exposing error bodies",async()=>{
  for(const [status,expectedStatus,code] of [
    [401,502,"GA4_PROPERTY_ACCESS_REJECTED"],
    [403,502,"GA4_PROPERTY_ACCESS_REJECTED"],
    [429,503,"GA4_PROVIDER_BUSY"],
    [500,502,"GA4_PROPERTY_UNAVAILABLE"],
  ]) {
    const f=fixture({status,projected:{message:"private upstream detail",sessions:99}});
    const r=await f.run();
    assert.equal(r.status,expectedStatus);
    assert.deepEqual(await r.json(),{error:code});
    assert.match(r.headers.get("cache-control"),/no-store/);
    assert.equal(f.calls.length,3);
  }
});

test("revocation after a rejected property response hides the GA4 diagnostic",async()=>{
  let checks=0;
  const f=fixture({status:403,authorize:async()=>++checks===1?identity:{...identity,principalId:"another"}});
  const r=await f.run();
  assert.equal(r.status,403);
  assert.deepEqual(await r.json(),{error:"GA4_NOT_AUTHORIZED"});
});

test("changed tenant after provider read returns no metrics",async()=>{
  let checks=0;
  const f=fixture({authorize:async()=>++checks===1?identity:{...identity,tenantId:"different"}});
  const r=await f.run();assert.equal(r.status,403);assert.equal((await r.json()).sessions,undefined);
});
