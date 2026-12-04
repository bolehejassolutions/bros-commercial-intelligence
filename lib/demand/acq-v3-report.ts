/** Approved campaign scopes. The browser may select a named view, never an account or object ID. */
export const ACQ_V3 = {
  account: "act_1997776120879476",
  campaign: "120251707764480697",
  adset: "120251707764790697",
  ads: ["120251708400240697", "120251708401650697", "120251708403380697"],
} as const;

export const ACQ_V4 = {
  account: ACQ_V3.account,
  campaign: "120251783002840697",
  adset: "120251783003260697",
  ads: ["120251783005310697", "120251783614240697", "120251785087130697",
    "120251785093950697", "120251785138740697", "120251785098410697"],
} as const;
export type AcqView = "acq-v3" | "acq-v4";
export const isAcqView = (value: unknown): value is AcqView => value === "acq-v3" || value === "acq-v4";
export const acqScope = (view: AcqView) => view === "acq-v4" ? ACQ_V4 : ACQ_V3;

export const acqObjects = [
  {kind: "account", id: ACQ_V3.account}, {kind: "campaign", id: ACQ_V3.campaign},
  {kind: "adset", id: ACQ_V3.adset}, ...ACQ_V3.ads.map(id => ({kind: "ad" as const, id})),
] as const;
export type AcqKind = (typeof acqObjects)[number]["kind"];
export function acqObjectsFor(view: AcqView): readonly {kind: AcqKind; id: string}[] {
  if (view === "acq-v3") return acqObjects;
  return [
    {kind:"account", id:ACQ_V4.account}, {kind:"campaign", id:ACQ_V4.campaign},
    {kind:"adset", id:ACQ_V4.adset}, ...ACQ_V4.ads.map(id => ({kind:"ad" as const,id})),
  ];
}

export const metricKeys = ["spend", "impressions", "reach", "clicks", "ctr", "cpc", "cpm",
  "purchases", "cpa", "linkClicks", "landingPageViews"] as const;
export type AcqMetrics = Record<(typeof metricKeys)[number], number | null>;
export type AcqInsights = AcqMetrics & {
  state: "PROVIDER_ROW" | "NO_ROWS_NOT_ZERO";
  purchaseAction: "purchase" | "omni_purchase" | "offsite_conversion.fb_pixel_purchase" | null;
  conflictingPurchases: boolean;
};
export type AcqSettings = {
  dailyBudgetMinor: number | null; lifetimeBudgetMinor: number | null; remainingBudgetMinor: number | null;
  start: string | null; end: string | null;
  countries: string[] | null; ageMin: number | null; ageMax: number | null;
  dataset: string | null; event: string | null;
};
export type AcqObject = {
  kind: AcqKind; id: string; name: string | null; status: string | null; effectiveStatus: string | null;
  settings: AcqSettings | null; insights: AcqInsights;
};
export type AcqReport = {
  source: "META_GRAPH_API_UNATTESTED"; view: AcqView; apiVersion: string;
  since: string; until: string; currency: "MYR"; timezone: "Asia/Kuala_Lumpur";
  observedAt: string; collectedAt: string; objects: AcqObject[];
  executionAllowed: false; verifiedPaidOrders: null; providerAuthorizationIndependentlyAttested: false;
};

const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const dateTime = (x: unknown): x is string => typeof x === "string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x;
const integer = (x: unknown) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const numeric = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0;
const nullableText = (x: unknown) => x === null || (typeof x === "string" && x.length > 0 && x.length <= 512);

function validSettings(x: unknown) {
  if (!record(x)) return false;
  return [x.dailyBudgetMinor, x.lifetimeBudgetMinor, x.remainingBudgetMinor, x.ageMin, x.ageMax].every(v => v === null || integer(v)) &&
    [x.start, x.end].every(v => v === null || dateTime(v)) &&
    (x.countries === null || (Array.isArray(x.countries) && x.countries.length <= 250 &&
      x.countries.every(v => typeof v === "string" && /^[A-Z]{2}$/.test(v)))) &&
    (x.dataset === null || (typeof x.dataset === "string" && /^\d{5,30}$/.test(x.dataset))) && nullableText(x.event);
}

function validInsights(x: unknown) {
  if (!record(x) || typeof x.conflictingPurchases !== "boolean" ||
      !metricKeys.every(k => x[k] === null || numeric(x[k])) ||
      !["impressions", "reach", "clicks", "purchases", "linkClicks", "landingPageViews"].every(k => x[k] === null || integer(x[k]))) return false;
  if (x.state === "NO_ROWS_NOT_ZERO") return metricKeys.every(k => x[k] === null) && x.purchaseAction === null && !x.conflictingPurchases;
  if (x.state !== "PROVIDER_ROW" || (x.conflictingPurchases && x.purchases !== null)) return false;
  const knownAction = x.purchaseAction === "purchase" || x.purchaseAction === "omni_purchase" || x.purchaseAction === "offsite_conversion.fb_pixel_purchase";
  if (x.purchases === null ? x.purchaseAction !== null : !knownAction) return false;
  const expectedCpa = typeof x.spend === "number" && typeof x.purchases === "number" && x.purchases > 0 ? x.spend / x.purchases : null;
  return x.cpa === expectedCpa;
}

export function parseAcqReport(x: unknown, since: string, until: string, view: AcqView = "acq-v3"): AcqReport | null {
  const expected = acqObjectsFor(view);
  if (!record(x) || x.source !== "META_GRAPH_API_UNATTESTED" || x.view !== view ||
      x.since !== since || x.until !== until || x.currency !== "MYR" || x.timezone !== "Asia/Kuala_Lumpur" ||
      x.executionAllowed !== false || x.verifiedPaidOrders !== null || x.providerAuthorizationIndependentlyAttested !== false ||
      typeof x.apiVersion !== "string" || !/^v[1-9]\d?\.\d+$/.test(x.apiVersion) ||
      !dateTime(x.observedAt) || !dateTime(x.collectedAt) || x.collectedAt < x.observedAt ||
      !Array.isArray(x.objects) || x.objects.length !== expected.length) return null;
  for (const [i, row] of x.objects.entries()) {
    if (!record(row) || row.kind !== expected[i].kind || row.id !== expected[i].id ||
        !nullableText(row.name) || !nullableText(row.status) || !nullableText(row.effectiveStatus) ||
        !validInsights(row.insights) || ((row.kind === "campaign" || row.kind === "adset") ? !validSettings(row.settings) : row.settings !== null)) return null;
  }
  return x as AcqReport;
}
