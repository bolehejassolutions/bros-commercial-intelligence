import assert from "node:assert/strict";
import test from "node:test";
import { dashboardAttention, validAcqWindow } from "../lib/demand/acq-dashboard.ts";

test("read a prior MYT day, a moved date window, and the inclusive 31-day boundary", () => {
  assert.equal(validAcqWindow("2026-12-02", "2026-12-02", "2026-12-04"), true);
  assert.equal(validAcqWindow("2026-11-03", "2026-12-03", "2026-12-04"), true);
  assert.equal(validAcqWindow("2026-11-02", "2026-12-03", "2026-12-04"), false);
  assert.equal(validAcqWindow("2026-12-05", "2026-12-05", "2026-12-04"), false);
  assert.equal(validAcqWindow("2026-12-03", "2026-12-02", "2026-12-04"), false);
  assert.equal(validAcqWindow("2026-11-31", "2026-12-02", "2026-12-04"), false);
});

const blank = { state: "NO_ROWS_NOT_ZERO", conflictingPurchases: false, purchases: null,
  linkClicks: null, landingPageViews: null } as const;
test("separates a missing row, unreported LPV, and reported zero", () => {
  assert.match(dashboardAttention(blank), /does not mean zero/);
  assert.match(dashboardAttention({...blank, state: "PROVIDER_ROW", linkClicks: 9}), /did not return landing-page views/);
  assert.match(dashboardAttention({...blank, state: "PROVIDER_ROW", linkClicks: 9, landingPageViews: 0}), /fewer landing-page views/);
  assert.match(dashboardAttention({...blank, state: "PROVIDER_ROW", conflictingPurchases: true}), /conflicting/);
  assert.match(dashboardAttention({...blank, state: "PROVIDER_ROW", purchases: 1}), /Reconcile/);
});
