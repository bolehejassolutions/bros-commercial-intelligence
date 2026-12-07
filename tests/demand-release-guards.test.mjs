import assert from "node:assert/strict";
import test from "node:test";
import { resolveReadScope, standaloneReadEnabled, canonicalDemandHost, parseReleaseMembership } from "../apps/demand/server/config.ts";
import { createReleaseMembershipLookup } from "../apps/demand/server/release-membership.ts";

const releaseHost="ep-test-release-123.c-4.ap-southeast-1.aws.neon.tech";
const auth="https://ep-test-release-123.neonauth.c-4.ap-southeast-1.aws.neon.tech/bros_demand_release/auth";
const principal="00000000-0000-4000-8000-000000000002";
const tenant="00000000-0000-4000-8000-000000000001";
const url="postgres://demand_release_membership_reader:fixture@"+releaseHost+"/bros_demand_release?sslmode=require";
const scope={
  VERCEL_ENV:"production",DEMAND_RELEASE_READS:"enabled",DEMAND_RELEASE_AUTH_BASE:auth,
  DEMAND_RELEASE_MEMBERSHIP_DATABASE_URL:url,DEMAND_RELEASE_META_TENANT_ID:tenant,
  DEMAND_RELEASE_META_API_VERSION:"v26.0",DEMAND_RELEASE_META_ADS_READ_TOKEN:"synthetic-release-credential",
};
test("release requires every release-only setting and the exact canonical production hostname",()=>{
  const r=resolveReadScope(scope,canonicalDemandHost);
  assert.equal(r.mode,"release");assert.equal(r.tenantId,tenant);
  for(const key of Object.keys(scope)) {
    const incomplete={...scope};delete incomplete[key];
    assert.equal(resolveReadScope(incomplete,canonicalDemandHost),null,key);
  }
  for(const env of ["preview","development","staging"]) assert.equal(resolveReadScope({...scope,VERCEL_ENV:env},canonicalDemandHost),null);
  for(const h of ["bros-demand.vercel.app",canonicalDemandHost+".example.test",null,canonicalDemandHost+":443"])
    assert.equal(resolveReadScope(scope,h),null);
  assert.equal(standaloneReadEnabled(scope,canonicalDemandHost),false,"Preview-only GA4 guard stays off in release");
  const {DEMAND_RELEASE_META_ADS_READ_TOKEN:_,...withoutToken}=scope;
  assert.equal(resolveReadScope({...withoutToken,BROS_DEMAND_META_ADS_READ_TOKEN:"alternate-credential-for-preview"},canonicalDemandHost),null);
});
test("release membership cannot use DEV, admin, loose TLS, another host, or driver options",()=>{
  assert.equal(parseReleaseMembership(url,auth).ssl.rejectUnauthorized,true);
  const dev=auth.replace("ep-test-release-123","ep-fancy-queen-b30g0cjn");
  assert.throws(()=>parseReleaseMembership(url.replace("ep-test-release-123","ep-fancy-queen-b30g0cjn"),dev));
  for(const invalid of [url.replace("demand_release_membership_reader","admin"),url.replace(releaseHost,"unrelated.example"),
    url.replace("sslmode=require","sslmode=disable"),url+"&options=synthetic",url.replace("/bros_demand_release","/bros_intelligence_dev")])
    assert.throws(()=>parseReleaseMembership(invalid,auth),{message:"DEMAND_RELEASE_MEMBERSHIP_CONFIG_INVALID"});
});
const role="demand_release_membership_reader";
const posture={role,sessionRole:role,db:"bros_demand_release",forcedRls:true,restrictedLogin:true,noParents:true,
  canRead:true,canWrite:false,canCreate:false,noOtherTableAccess:true,noOtherSchemaCreate:true,noDefinerExec:true};
test("release membership accepts only a restricted direct session and scoped verified operator",async()=>{
  let calls=[];
  const tx=fixture=>async cb=>cb(async(sql,params)=>{
    calls.push([sql,params]);
    return {rows:calls.length===1?[fixture]:calls.length===3?[{principalId:principal,tenantId:tenant}]:[]};
  });
  assert.deepEqual(await createReleaseMembershipLookup(tx(posture))(principal),[{principalId:principal,tenantId:tenant,active:true,product:"demand"}]);
  assert.deepEqual(calls[1][1],[principal]);assert.deepEqual(calls[2][1],[principal]);
  for(const fix of [{canWrite:true},{sessionRole:"admin"},{forcedRls:false},{noOtherTableAccess:false},{noDefinerExec:false}]){
    calls=[];await assert.rejects(createReleaseMembershipLookup(tx({...posture,...fix}))(principal));assert.equal(calls.length,1);
  }
  calls=[];await assert.rejects(createReleaseMembershipLookup(tx(posture))("not-a-verified-uuid"));assert.equal(calls.length,0);
});

test("production canary is opt-in, single deployment host only, never Preview or canonical",()=>{
  const own="bros-demand-example-bolehejassolutions-8492.vercel.app";
  const cfg={...scope,DEMAND_RELEASE_HOST_MODE:"canary",VERCEL_URL:own};
  assert.equal(resolveReadScope(cfg,own)?.mode,"release");
  for(const h of [canonicalDemandHost,"bros-demand.vercel.app",own+".example.test",own+":443"]) assert.equal(resolveReadScope(cfg,h),null);
  assert.equal(resolveReadScope({...cfg,VERCEL_ENV:"preview"},own),null);
  assert.equal(resolveReadScope({...cfg,VERCEL_URL:"other-team.vercel.app"},"other-team.vercel.app"),null);
  assert.equal(resolveReadScope({...scope,VERCEL_URL:own},own),null);
  assert.equal(resolveReadScope({...cfg,DEMAND_RELEASE_HOST_MODE:"invalid"},canonicalDemandHost),null);
});
