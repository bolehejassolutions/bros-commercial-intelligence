import { acqObjectsFor, acqScope, type AcqView, type AcqInsights, type AcqKind, type AcqObject, type AcqSettings } from "./acq-v3-report.ts";
import { readCampaignActionCounts, projectCampaignPurchases } from "./meta-insights-funnel.ts";
import { isDemandMetaStatus } from "./meta-status-codes.ts";
import { parseMetaSpend } from "./meta-insights-readonly.ts";
import type { MetaStatusTransport } from "./meta-status-readonly.ts";

type Json = Record<string, unknown>;
type Query = { accountId: string; apiVersion: string; since: string; until: string };
const invalid = (): never => { throw Error("DEMAND_META_PROVIDER_SCHEMA"); };
const record = (x: unknown): x is Json => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown): string | null => x == null ? null :
  typeof x === "string" && x.length > 0 && x.length <= 512 ? x : invalid();
const count = (x: unknown): number | null => {
  if (x == null) return null;
  if (typeof x === "string" && /^(0|[1-9]\d*)$/.test(x)) x = Number(x);
  return typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : invalid();
};
const decimal = (x: unknown): number | null => {
  if (x == null) return null;
  if (typeof x !== "string" || !/^\d+(?:\.\d+)?$/.test(x) || !Number.isFinite(Number(x))) return invalid();
  return Number(x);
};
function instant(x: unknown) {
  if (x == null) return null;
  if (typeof x !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)$/.test(x) ||
      !Number.isFinite(Date.parse(x))) return invalid();
  return new Date(x).toISOString();
}
const ratio = (a: number | null, b: number | null, scale = 1) => a === null || b === null || b === 0 ? null : a / b * scale;

function observeSettings(body: Json): AcqSettings {
  const target = body.targeting, promoted = body.promoted_object;
  if ((target != null && !record(target)) || (promoted != null && !record(promoted))) return invalid();
  const geo = target?.geo_locations;
  if (geo != null && !record(geo)) return invalid();
  const countries = geo?.countries;
  if (countries != null && (!Array.isArray(countries) || countries.length > 250 ||
      !countries.every(v => typeof v === "string" && /^[A-Z]{2}$/.test(v)))) return invalid();
  const dataset = text(promoted?.pixel_id);
  if (dataset !== null && !/^\d{5,30}$/.test(dataset)) return invalid();
  return { lifetimeBudgetMinor: count(body.lifetime_budget), dailyBudgetMinor: count(body.daily_budget),
    remainingBudgetMinor: count(body.budget_remaining), start: instant(body.start_time), end: instant(body.end_time ?? body.stop_time),
    countries: countries ?? null, ageMin: count(target?.age_min), ageMax: count(target?.age_max),
    dataset, event: text(promoted?.custom_event_type) };
}

function checkParents(row: Json, kind: AcqKind, scope: ReturnType<typeof acqScope>) {
  if (row.account_id !== scope.account.slice(4) ||
      ((kind === "adset" || kind === "ad") && row.campaign_id !== scope.campaign) ||
      (kind === "ad" && row.adset_id !== scope.adset)) return invalid();
}

function observeObject(row: Json, kind: AcqKind, id: string, scope: ReturnType<typeof acqScope>) {
  if (row.id !== id) return invalid();
  checkParents(row, kind, scope);
  if (kind === "account") {
    const status = count(row.account_status);
    if (row.currency !== "MYR" || row.timezone_name !== "Asia/Kuala_Lumpur" || status === null || status < 1) return invalid();
    return { name: text(row.name), status: String(status), effectiveStatus: null, settings: null };
  }
  if (!isDemandMetaStatus(row.status) || !isDemandMetaStatus(row.effective_status)) return invalid();
  return { name: text(row.name), status: row.status, effectiveStatus: row.effective_status,
    settings: kind === "ad" ? null : observeSettings(row) };
}

function observeInsights(body: Json, q: Query, id: string, kind: AcqKind, scope: ReturnType<typeof acqScope>): AcqInsights {
  if (!Array.isArray(body.data) || body.data.length > 1 ||
      (body.paging !== undefined && (!record(body.paging) || Object.keys(body.paging).some(k => k !== "cursors")))) return invalid();
  const row = body.data[0];
  if (row === undefined) return { state: "NO_ROWS_NOT_ZERO", spend: null, reach: null, impressions: null,
    clicks: null, ctr: null, cpc: null, cpm: null, purchases: null, cpa: null, purchaseAction: null,
    conflictingPurchases: false, linkClicks: null, landingPageViews: null };
  if (!record(row) || row.account_currency !== "MYR" || row.date_start !== q.since || row.date_stop !== q.until ||
      (kind !== "account" && row[kind + "_id"] !== id)) return invalid();
  checkParents(row, kind, scope);
  const spend = row.spend == null ? null : parseMetaSpend(row.spend);
  const impressions = count(row.impressions), clicks = count(row.clicks);
  const actions = readCampaignActionCounts(row.actions ?? undefined);
  const {metaAttributedPurchases, omniPurchases, pixelPurchaseEvents, actionAliasMismatch} = projectCampaignPurchases(actions);
  const purchases = metaAttributedPurchases ?? omniPurchases ?? pixelPurchaseEvents;
  const purchaseAction = metaAttributedPurchases !== null ? "purchase" : omniPurchases !== null ? "omni_purchase" :
    pixelPurchaseEvents !== null ? "offsite_conversion.fb_pixel_purchase" : null;
  return { state: "PROVIDER_ROW", spend, impressions, clicks, reach: count(row.reach),
    ctr: decimal(row.ctr) ?? ratio(clicks, impressions, 100), cpc: decimal(row.cpc) ?? ratio(spend, clicks),
    cpm: decimal(row.cpm) ?? ratio(spend, impressions, 1000), purchases, purchaseAction, cpa: ratio(spend, purchases),
    conflictingPurchases: actionAliasMismatch, linkClicks: actions.get("link_click") ?? null,
    landingPageViews: actions.get("landing_page_view") ?? actions.get("omni_landing_page_view") ?? null };
}

const configFields: Record<AcqKind, string> = {
  account: "id,account_id,name,account_status,currency,timezone_name",
  campaign: "id,account_id,name,status,effective_status,lifetime_budget,daily_budget,budget_remaining,start_time,stop_time",
  adset: "id,account_id,campaign_id,name,status,effective_status,lifetime_budget,daily_budget,budget_remaining,start_time,end_time,targeting,promoted_object",
  ad: "id,account_id,campaign_id,adset_id,name,status,effective_status",
};
const insightFields = "account_id,account_currency,date_start,date_stop,spend,impressions,reach,clicks,ctr,cpc,cpm,actions";
const parents: Record<AcqKind, string> = {account: "", campaign: ",campaign_id", adset: ",campaign_id,adset_id", ad: ",campaign_id,adset_id,ad_id"};

/** All inputs except dates originate on the server. Configuration amounts are in sen, Insights spend in MYR. */
export async function readAcq(q: Query, token: string, transport: MetaStatusTransport, view: AcqView) {
  const scope = acqScope(view), acqObjects = acqObjectsFor(view);
  if (q.accountId !== scope.account || !/^v[1-9]\d?\.\d+$/.test(q.apiVersion)) return invalid();
  const origin = "https://graph.facebook.com/" + q.apiVersion + "/";
  async function get(path: string, params: Record<string, string>): Promise<Json> {
    const response = await transport(origin + path + "?" + new URLSearchParams(params), {
      method: "GET", headers: {Authorization: "Bearer " + token, Accept: "application/json"},
      signal: AbortSignal.timeout(8000), redirect: "error", cache: "no-store",
    });
    const body: unknown = await response.json();
    if (!response.ok || !record(body) || Object.hasOwn(body, "error")) return invalid();
    return body;
  }
  async function readObject({id, kind}: (typeof acqObjects)[number]): Promise<AcqObject> {
    const current = observeObject(await get(id, {fields: configFields[kind]}), kind, id, scope);
    const response = await get(id + "/insights", {fields: insightFields + parents[kind], level: kind,
      time_range: JSON.stringify({since: q.since, until: q.until}), limit: "2"});
    return {kind, id, ...current, insights: observeInsights(response, q, id, kind, scope)};
  }
  // Verify the account, then the campaign hierarchy. Up to three concurrent reads, always in fixed order.
  const account = await readObject(acqObjects[0]);
  const campaign = await readObject(acqObjects[1]);
  const adset = await readObject(acqObjects[2]);
  const ads: AcqObject[] = [];
  for (let i = 3; i < acqObjects.length; i += 3) {
    ads.push(...await Promise.all(acqObjects.slice(i, i + 3).map(readObject)));
  }
  return {view, currency: "MYR" as const, timezone: "Asia/Kuala_Lumpur" as const,
    since: q.since, until: q.until, apiVersion: q.apiVersion, objects: [account, campaign, adset, ...ads]};
}

/** Backward-compatible V3 entry point for existing BCI callers. */
export function readAcqV3(q: Query, token: string, transport: MetaStatusTransport) {
  return readAcq({...q}, token, transport, "acq-v3");
}
