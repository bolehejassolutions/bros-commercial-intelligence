import type { AcqReport } from "./acq-v3-report.ts";

const zeroBudget = { additionalBudgetMYR: 0, status: "DRAFT_NOT_RUN", executionAllowed: false } as const;

export function planAcqV4Measurement(report: AcqReport) {
  if (report.view !== "acq-v4") return null;
  const campaign = report.objects.find(row => row.kind === "campaign");
  const row = campaign?.insights;
  if (!campaign || !row || row.state !== "PROVIDER_ROW") return null;
  const { linkClicks, landingPageViews, spend, purchases, conflictingPurchases } = row;
  const hasTraffic = landingPageViews !== null && landingPageViews > 0;
  const signalNeedsReview = conflictingPurchases || !hasTraffic || linkClicks === null || linkClicks === 0 || (landingPageViews !== null && landingPageViews > linkClicks);
  const check = signalNeedsReview ? "TRAFFIC_MEASUREMENT" : "CHECKOUT_MEASUREMENT";
  const observed = { linkClicks, landingPageViews, spendMYR: spend,
    metaPurchaseEvents: conflictingPurchases ? null : purchases, verifiedPaidOrders: null };
  const hypothesis = signalNeedsReview
    ? "A tagged mobile visit can be observed independently on the destination before the traffic figures are used to judge the campaign."
    : "A tagged mobile visit can reach checkout and retain its campaign source without creating a real order.";
  return {
    schema: "BROS_DEMAND_MEASUREMENT_DRAFT_V1" as const, ...zeroBudget, check,
    source: report.source, currency: report.currency, timezone: report.timezone,
    baseline: { campaignId: campaign.id, since: report.since, until: report.until, collectedAt: report.collectedAt, ...observed },
    finding: signalNeedsReview ? "Verify traffic measurement before judging performance."
      : "Meta recorded landing-page traffic; paid orders are not verified in this report.",
    limitation: conflictingPurchases ? "Meta purchase labels disagree. Do not attribute any sale from those labels."
      : "Meta signals are not GA4 sessions or proof of paid orders. This check does not measure conversion lift.",
    hypothesis,
    protocol: signalNeedsReview
      ? "Use one mobile visit on a separately tagged QA link. Check that the intended page loads and the QA tag is visible in a first-party trace, without changing the live campaign or mixing QA with buyer traffic."
      : "Use one mobile session on a separately tagged QA link. Check the landing page and checkout entry, then stop before payment. Confirm the QA tag can be traced on the site or in approved first-party evidence; keep QA separate from buyer traffic.",
    primaryMetric: signalNeedsReview ? "Traceable tagged landing visits / 1 QA visit"
      : "Traceable tagged checkout entries / 1 QA visit",
    decisionRule: "Pass: 1 of 1 with independent trace evidence. Fail: an observed break in the path. Inconclusive: no independent trace is available.",
    durationMinutes: 15,
  };
}
