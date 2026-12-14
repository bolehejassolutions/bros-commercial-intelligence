import { ACQ_V3, type AcqObject, type AcqReport } from "./acq-v3-report.ts";

export const acqFlight = {
  budgetMinor: 35000, country: "MY", ageMin: 20, ageMax: 55,
  dataset: "1636131111400103", event: "PURCHASE",
  start: "2026-12-01T00:00:00.000Z", end: "2026-12-08T00:00:00.000Z",
} as const;

export type PlanCheck = { label: string; expected: string; observed: string | null; state: "Matches" | "Differs" | "Unknown" };

export function reviewAcqFlight(report: AcqReport): PlanCheck[] {
  const campaign = report.objects.find(row => row.kind === "campaign" && row.id === ACQ_V3.campaign)?.settings;
  const adset = report.objects.find(row => row.kind === "adset" && row.id === ACQ_V3.adset)?.settings;
  function check(label: string, expected: string, observed?: string | null): PlanCheck {
    return { label, expected, observed: observed ?? null, state: observed == null ? "Unknown" : expected === observed ? "Matches" : "Differs" };
  }
  const cash = (minor: number | null | undefined) => minor == null ? null : "RM" + (minor / 100).toFixed(2);
  const instant = (iso: string | null | undefined) => iso == null ? null : new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 16).replace("T", " ") + " MYT";
  // Compare the full instants. Display precision must not hide a changed second.
  function schedule(label: string, expected: string, observed: string | null | undefined): PlanCheck {
    const result = check(label, expected, observed);
    return { ...result, expected: instant(expected)!, observed: instant(observed) };
  }
  return [
    check("Campaign lifetime budget", cash(acqFlight.budgetMinor)!, cash(campaign?.lifetimeBudgetMinor)),
    check("Ad set countries", acqFlight.country, adset?.countries?.join(", ")),
    check("Minimum age", String(acqFlight.ageMin), adset?.ageMin?.toString()),
    check("Maximum age", String(acqFlight.ageMax), adset?.ageMax?.toString()),
    check("Purchase dataset", acqFlight.dataset, adset?.dataset),
    check("Conversion event", acqFlight.event, adset?.event),
    schedule("Campaign start", acqFlight.start, campaign?.start),
    schedule("Campaign end", acqFlight.end, campaign?.end),
    schedule("Ad set start", acqFlight.start, adset?.start),
    schedule("Ad set end", acqFlight.end, adset?.end),
  ];
}

export function landingFunnel(row: AcqObject) {
  const { linkClicks, landingPageViews, spend } = row.insights;
  const viewRate = linkClicks !== null && linkClicks > 0 && landingPageViews !== null
    ? 100 * landingPageViews / linkClicks : null;
  const costPerView = spend !== null && landingPageViews !== null && landingPageViews > 0 ? spend / landingPageViews : null;
  return { linkClicks, landingPageViews, viewRate, costPerView };
}

export const acquisitionAnalytics = {
  property: "554239455",
  url: "https://analytics.google.com/analytics/web/#/a408071418p554239455/reports/intelligenthome",
  medium: "paid_social", campaign: "bros-sell-acq-v3",
} as const;

export function attributionHandoff(report: AcqReport) {
  const campaign = report.objects[1];
  return {
    schema: "BROS_DEMAND_BCI_ACQ_REVIEW_V1", source: report.source,
    collectedAt: report.collectedAt, apiVersion: report.apiVersion, since: report.since, until: report.until,
    timezone: report.timezone, account: ACQ_V3.account, campaign: ACQ_V3.campaign, adset: ACQ_V3.adset,
    currency: report.currency, spend: campaign.insights.spend,
    linkClicks: campaign.insights.linkClicks, landingPageViews: campaign.insights.landingPageViews,
    metaAttributedPurchases: campaign.insights.purchases, metaCpa: campaign.insights.cpa,
    ga4Property: acquisitionAnalytics.property, utmCampaign: acquisitionAnalytics.campaign, utmMedium: acquisitionAnalytics.medium,
    ga4Sessions: null, paidOrders: null, settledOrders: null, settledRevenue: null,
    reconciliation: "AWAITING_SCOPED_GA4_AND_BCI_MERCHANT_EVIDENCE",
  };
}
