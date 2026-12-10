import assert from "node:assert/strict";
import test from "node:test";
import { createStandalonePausedHandler, standalonePausedEnabled, standaloneCreatorPath } from "../apps/demand/server/standalone-paused.ts";
import { createPausedCampaignHttpHandler } from "../lib/demand/meta-paused-campaign-http.ts";

const env = {
  VERCEL_ENV: "preview", DEMAND_STANDALONE_PAUSED_PREVIEW: "enabled",
  DEMAND_STANDALONE_READS: "enabled", DEMAND_STANDALONE_HOST: "bros-demand-test.vercel.app",
  BROS_DEMAND_META_TENANT_ID: "00000000-0000-4000-8000-000000000001",
  BROS_DEMAND_META_API_VERSION: "v26.0", BCI_NEON_DEV_MEMBERSHIP_DATABASE_URL: "synthetic-membership",
  BROS_DEMAND_META_ADS_READ_TOKEN: "synthetic-read-credential-only",
};
const origin = "https://" + env.DEMAND_STANDALONE_HOST;
const url = origin + standaloneCreatorPath;

test("standalone creator is opt-in, exact Preview-host only, and never reaches the handler otherwise", async () => {
  let hits = 0;
  for (const [cfg, uri] of [
    [{...env, DEMAND_STANDALONE_PAUSED_PREVIEW: undefined}, url],
    [{...env, VERCEL_ENV: "production"}, url],
    [{...env, VERCEL_ENV: "development"}, url],
    [{...env, DEMAND_STANDALONE_READS: undefined}, url],
    [env, url.replace(".vercel.app", ".vercel.app.example.test")],
    [env, url.replace(".vercel.app", ".vercel.app:8443")],
    [env, origin + "/"],
  ]) {
    const res = await createStandalonePausedHandler(cfg, async () => { hits++; return new Response(); })(new Request(uri));
    assert.equal(res.status, 404);
    assert.match(res.headers.get("cache-control"), /no-store/);
  }
  assert.equal(hits, 0);
  assert.equal(standalonePausedEnabled(env, env.DEMAND_STANDALONE_HOST), true);
});

test("standalone route retains signed operator and separate live-action checks", async () => {
  let admitted = 0, posted = 0;
  const shared = createPausedCampaignHttpHandler({
    enabled: () => true, providerActionsEnabled: () => false,
    authorize: async () => { admitted++; return { principalId: "owner", tenantId: "fixture" }; },
    service: () => ({ readiness: async () => ({ OK: true }), stage: async () => { posted++; } }),
  });
  const run = createStandalonePausedHandler(env, shared);
  assert.equal((await run(new Request(url))).status, 401);
  const auth = { Authorization: "Bearer fixture.jwt.sig" };
  assert.equal((await run(new Request(url, { headers: auth }))).status, 200);
  const payload = JSON.stringify({ action: "create_paused", draft: {}, planSha256: "a".repeat(64), authorization: "CREATE_PAUSED_ONLY" });
  const send = (o) => run(new Request(url, { method: "POST", body: payload, headers: {...auth, Origin: o, "Content-Type": "application/json" }}));
  assert.equal((await send("https://elsewhere.example")).status, 403);
  assert.equal((await send(origin)).status, 403);
  assert.equal(admitted, 2);
  assert.equal(posted, 0);
});
test("DEMAND journal credential is accepted only with the dedicated development login", async () => {
  const { parseNeonDevConnection } = await import("../lib/bci/neon-readonly-transaction.ts");
  const dev = "postgresql://bros_demand_preview_journal:fixture@ep-fancy-queen-b30g0cjn.c-4.ap-southeast-1.aws.neon.tech/bros_intelligence_dev?sslmode=verify-full&channel_binding=require";
  const role = "bros_demand_preview_journal";
  assert.equal(parseNeonDevConnection(dev, role).user, role);
  for (const uri of [
    dev.replace(role, "bci_dev_evidence_writer_restricted"),
    dev.replace("/bros_intelligence_dev", "/bros_intelligence_prod"),
    dev.replace("ep-fancy-queen-b30g0cjn", "ep-unapproved"),
    dev.replace("verify-full", "disable"),
  ]) assert.throws(() => parseNeonDevConnection(uri, role));
});
