import test from "node:test";
import assert from "node:assert/strict";
import { demandMetaSignInRedirect, isDemandMetaPreviewUiEnabled, DEMAND_META_PREVIEW_BRANCH } from "../lib/demand/meta-preview-ui-gate.ts";

test("DEMAND operator test page admits only its exact Preview branch", () => {
  assert.equal(isDemandMetaPreviewUiEnabled({
    VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: DEMAND_META_PREVIEW_BRANCH,
  }), true);
  for (const env of [
    { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: DEMAND_META_PREVIEW_BRANCH },
    { VERCEL_ENV: "development", VERCEL_GIT_COMMIT_REF: DEMAND_META_PREVIEW_BRANCH },
    { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "main" },
    { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "feat/neon-bci-dev-ledger-20261025" },
    { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "feat/demand-meta-funnel-readonly-20261026" },
    { VERCEL_ENV: "preview" },
    {},
  ]) assert.equal(isDemandMetaPreviewUiEnabled(env), false);
});

test("DEMAND operator test UI can expose safe OFF-mode probes without enabling provider reads", () => {
  // The UI must not change the server-side feature flag. It only checks branch scope.
  assert.equal(isDemandMetaPreviewUiEnabled({
    VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: DEMAND_META_PREVIEW_BRANCH,
    BROS_DEMAND_META_DIRECT_READS: "disabled",
  }), true);
  assert.equal(isDemandMetaPreviewUiEnabled({
    VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: DEMAND_META_PREVIEW_BRANCH,
    BROS_DEMAND_META_DIRECT_READS: undefined,
  }), true);
});

test("DEMAND opens sign-in on the registered branch origin", () => {
  const trusted = "bros-commercial-intelligence-git-e0a70b-bolehejassolutions-8492.vercel.app";
  assert.equal(demandMetaSignInRedirect(trusted), null);
  for (const host of ["brosdemand.bolehejas.com", "bros-commercial-intelligence-18deglsvv-bolehejassolutions-8492.vercel.app", null]) {
    assert.equal(demandMetaSignInRedirect(host), `https://${trusted}/internal/demand-meta-test`);
  }
});

test("the dashboard opens on the approved origin without falling back to the diagnostics path", () => {
  const trusted = "bros-commercial-intelligence-git-e0a70b-bolehejassolutions-8492.vercel.app";
  assert.equal(demandMetaSignInRedirect(trusted, "/internal/demand"), null);
  assert.equal(demandMetaSignInRedirect("brosdemand.bolehejas.com", "/internal/demand"),
    `https://${trusted}/internal/demand`);
});
