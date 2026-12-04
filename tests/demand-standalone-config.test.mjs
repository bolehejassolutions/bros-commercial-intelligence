import assert from "node:assert/strict";
import test from "node:test";
import { standaloneReadEnabled } from "../apps/demand/server/config.ts";

const hostname = "bros-demand-git-work-bolehejassolutions-8492.vercel.app";
const readScope = {
  VERCEL_ENV:"preview", DEMAND_STANDALONE_READS:"enabled",
  DEMAND_STANDALONE_HOST:hostname,
  BROS_DEMAND_META_TENANT_ID:"00000000-0000-4000-8000-000000000001",
  BCI_NEON_DEV_MEMBERSHIP_DATABASE_URL:"fixture-only",
  BROS_DEMAND_META_ADS_READ_TOKEN:"synthetic-test-read-key",
  BROS_DEMAND_META_API_VERSION:"v26.0",
};

test("standalone reads require Preview, explicit enablement, exact host and read settings", () => {
  assert.equal(standaloneReadEnabled(readScope,hostname),true);
  assert.equal(standaloneReadEnabled({},hostname),false);
  assert.equal(standaloneReadEnabled({...readScope,VERCEL_ENV:"production"},hostname),false);
  assert.equal(standaloneReadEnabled(readScope,"brosdemand.bolehejas.com"),false);
  assert.equal(standaloneReadEnabled(readScope,hostname+".example.org"),false);
  for(const field of Object.keys(readScope)) {
    const subset={...readScope}; delete subset[field];
    assert.equal(standaloneReadEnabled(subset,hostname),false,field);
  }
});
