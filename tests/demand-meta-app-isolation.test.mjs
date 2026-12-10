import test from "node:test";
import assert from "node:assert/strict";
import { pilotMetaConfiguration } from "../lib/demand/meta-pilot-environment.ts";
import { inspectMetaConnection, DEMAND_META_APP, FIXED_META_APP, FIXED_META_ACCOUNT, FIXED_META_BUSINESS } from "../lib/marketing-operator/meta-connection.ts";

const credentials = {
  BROS_DEMAND_META_APP_ID: DEMAND_META_APP,
  BROS_DEMAND_META_APP_SECRET: "synthetic-demand-app-secret",
  BROS_DEMAND_META_ADS_MANAGEMENT_TOKEN: "synthetic-demand-management-token",
};
const bci = {
  META_APP_ID: FIXED_META_APP, META_APP_SECRET: "synthetic-bci-app-secret",
  META_ADS_MANAGEMENT_TOKEN: "synthetic-bci-management-token",
};

test("standalone never borrows BCI app secrets or management credentials", () => {
  const blank = pilotMetaConfiguration(bci, "demand").environment;
  for (const field of Object.keys(bci)) assert.equal(blank[field], undefined);
  const standalone = pilotMetaConfiguration({ ...credentials, ...bci }, "demand");
  assert.equal(standalone.environment.META_APP_ID, DEMAND_META_APP);
  assert.equal(standalone.environment.META_APP_SECRET, credentials.BROS_DEMAND_META_APP_SECRET);
  assert.equal(standalone.environment.META_ADS_MANAGEMENT_TOKEN, credentials.BROS_DEMAND_META_ADS_MANAGEMENT_TOKEN);
  assert.equal(standalone.configurationChecks.appIdConfigured, true);
  assert.equal(pilotMetaConfiguration(bci).configurationChecks.appIdConfigured, true);
});

test("each product rejects the other's app before contacting Meta", async () => {
  const forbidden = async () => assert.fail("misbound app should not reach Meta");
  const wrongForDemand = await inspectMetaConnection("write", bci, forbidden, 0, "demand");
  const standalone = pilotMetaConfiguration(credentials, "demand").environment;
  const wrongForBci = await inspectMetaConnection("write", standalone, forbidden, 0);
  assert.equal(wrongForDemand.reason, "APP_IDENTITY_MISMATCH");
  assert.equal(wrongForBci.reason, "APP_IDENTITY_MISMATCH");
});

test("standalone verifies its own token, business ownership and ad account using GET only", async () => {
  const standalone = pilotMetaConfiguration(credentials, "demand").environment;
  const timestamp = Date.parse("2026-12-10");
  const run = async (overrides = {}) => {
    const gets = [];
    const result = await inspectMetaConnection("write", standalone, async (url, init) => {
      const path = new URL(url).pathname.split("/").at(-1);
      assert.equal(init.method, "GET");
      gets.push(path);
      if (path === "debug_token") return Response.json({ data: { is_valid: true, app_id: overrides.tokenApp ?? DEMAND_META_APP,
        expires_at: Math.floor(timestamp / 1000) + 3600, scopes: ["ads_management"] } });
      if (path === DEMAND_META_APP) return Response.json({ id: DEMAND_META_APP, name: "BROS DEMAND" });
      if (path === "owned_apps") return Response.json({ data: [{ id: overrides.ownerApp ?? DEMAND_META_APP }] });
      assert.equal(path, FIXED_META_ACCOUNT);
      return Response.json({ id: FIXED_META_ACCOUNT, account_id: FIXED_META_ACCOUNT.slice(4), business: { id: FIXED_META_BUSINESS },
        account_status: 1, currency: "MYR", timezone_name: "Asia/Kuala_Lumpur", user_tasks: ["ADVERTISE"] });
    }, timestamp, "demand");
    return { result, gets };
  };
  assert.deepEqual((await run()).gets, ["debug_token", DEMAND_META_APP, "owned_apps", FIXED_META_ACCOUNT]);
  assert.equal((await run()).result.status, "READY");
  assert.equal((await run({ tokenApp: FIXED_META_APP })).result.reason, "TOKEN_APP_MISMATCH");
  assert.equal((await run({ ownerApp: FIXED_META_APP })).result.reason, "APP_BUSINESS_MISMATCH");
});