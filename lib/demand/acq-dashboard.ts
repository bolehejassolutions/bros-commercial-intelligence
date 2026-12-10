import type { AcqInsights } from "./acq-v3-report.ts";

function validDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

export function validAcqWindow(from: string, through: string, today: string): boolean {
  return validDay(from) && validDay(through) && from <= through && through <= today &&
    Date.parse(through) - Date.parse(from) < 31 * 86_400_000;
}

type AttentionInputs = Pick<AcqInsights,
  "state" | "conflictingPurchases" | "purchases" | "linkClicks" | "landingPageViews">;

export function dashboardAttention(data: AttentionInputs): string {
  if (data.state === "NO_ROWS_NOT_ZERO") return "Meta returned no data for these dates. Try a date in the campaign schedule. No data does not mean zero activity.";
  if (data.conflictingPurchases) return "Meta returned conflicting purchase counts. Check attribution before relying on purchase totals or CPA.";
  if (data.purchases !== null && data.purchases > 0) return "Meta reported purchase activity. Reconcile it with Analytics and paid-order evidence before attributing sales.";
  if (data.linkClicks !== null && data.linkClicks > 0 && data.landingPageViews === null) return "Meta reported link clicks but did not return landing-page views. Check the landing-page event before judging traffic quality.";
  if (data.linkClicks !== null && data.landingPageViews !== null && data.linkClicks > data.landingPageViews) return "Meta reported fewer landing-page views than link clicks. Check the destination and landing-page event coverage.";
  if (data.purchases === null) return "Meta did not return a purchase count. That does not establish zero purchases.";
  return "Review the reporting window and event coverage before making a spend decision.";
}
