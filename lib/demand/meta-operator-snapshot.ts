import { readDemandMetaAccountInsights, readDemandMetaCampaignInsights, type InsightsRequest, type InsightsTransport } from "./meta-insights-readonly.ts";
import { readDemandMetaAccountStatus, readDemandMetaStatusSnapshot, type MetaStatusBinding, type MetaStatusTransport } from "./meta-status-readonly.ts";

/** Server-only composition; HTTP authentication and membership resolution are external prerequisites. */
export type VerifiedDemandScope = Readonly<{principalId:string;tenantId:string;accountId:string;permission:"DEMAND_META_READ";verifiedAt:string}>;
export type DemandOperatorRead = Readonly<{accountId:string;apiVersion:string;since:string;until:string;objects:readonly Readonly<{objectId:string;kind:"campaign"|"adset"|"ad"}>[]}>;
const fail=():never=>{throw Error("BROS_DEMAND_OPERATOR_READ_DENIED");};
const validId=(x:unknown):x is string=>typeof x==="string" && /^[a-zA-Z0-9_-]{8,128}$/.test(x);
const ownKeys=(value:object,expected:readonly string[])=>{
 const keys=Object.keys(value);
 return keys.length===expected.length && keys.every(k=>expected.includes(k));
};
const validDate=(value:unknown):value is string=>
 typeof value==="string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
 Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;

function freshScope(scope: VerifiedDemandScope | null, accountId: string, at: Date): scope is VerifiedDemandScope {
  if (!scope || !validId(scope.principalId) || !validId(scope.tenantId) ||
      scope.permission !== "DEMAND_META_READ" || scope.accountId !== accountId ||
      !(at instanceof Date) || !Number.isFinite(at.getTime()) ||
      typeof scope.verifiedAt !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(scope.verifiedAt)) return false;
  const age = at.getTime() - Date.parse(scope.verifiedAt);
  return age >= -5000 && age <= 60000;
}

/** Recheck the same tenant and operator before releasing any provider observations. */
export async function withVerifiedDemandRead<T>(
  accountId: string, resolveScope: () => Promise<VerifiedDemandScope | null>,
  getToken: (scope: VerifiedDemandScope) => Promise<string>, now: () => Date,
  observe: (token: string, observedAt: string) => Promise<T>,
) {
  const scope = await resolveScope();
  const started = now();
  if (!freshScope(scope, accountId, started)) return fail();
  const observedAt = started.toISOString();
  const data = await observe(await getToken(scope), observedAt);
  const final = await resolveScope();
  const finished = now();
  if (!freshScope(final, accountId, finished) || final.principalId !== scope.principalId ||
      final.tenantId !== scope.tenantId || Date.parse(final.verifiedAt) < Date.parse(scope.verifiedAt) ||
      finished < started) return fail();
  return { ...data, tenantId: scope.tenantId, accountId, observedAt,
    collectedAt: finished.toISOString(), executionAllowed: false as const };
}

/** resolveScope must independently authenticate the principal and freshly verify tenant membership.
 * Never pass caller-supplied scope or browser credentials as trusted server authority. */
export async function readDemandOperatorSnapshot(
 request:DemandOperatorRead,resolveScope:()=>Promise<VerifiedDemandScope|null>,
 getServerToken:(scope:VerifiedDemandScope)=>Promise<string>,
 transport:InsightsTransport & MetaStatusTransport,now:()=>Date=()=>new Date()
){
 try {
  if(!request||typeof request!=="object"||Array.isArray(request)||
    !ownKeys(request,["accountId","apiVersion","since","until","objects"])||
    typeof resolveScope!=="function"||typeof getServerToken!=="function"||
    typeof transport!=="function"||typeof now!=="function")fail();
  if(!validDate(request.since)||!validDate(request.until)||request.since>request.until||
    (Date.parse(request.until)-Date.parse(request.since))/86400000>=31||
    !Array.isArray(request.objects)||request.objects.length<1||request.objects.length>20||
    typeof request.apiVersion!=="string"||typeof request.since!=="string"||
    typeof request.until!=="string")fail();
  if(request.objects.some(item=>!item||typeof item!=="object"||Array.isArray(item)||
    !ownKeys(item,["objectId","kind"])))fail();
  const campaign = request.objects.find(item => item.kind === "campaign");
  const adset = request.objects.find(item => item.kind === "adset");
  const kinds = new Set(request.objects.map(item => item.kind));
  if (!campaign || kinds.size !== request.objects.length || (kinds.has("ad") && !adset)) return fail();
  const bindings: MetaStatusBinding[] = request.objects.map(item => ({
    accountId: request.accountId, apiVersion: request.apiVersion, ...item,
    campaignId: item.kind === "campaign" ? undefined : campaign.objectId,
    adsetId: item.kind === "ad" ? adset?.objectId : undefined,
  }));
  const ids=new Set<string>();
  if(!/^act_\d{5,30}$/.test(request.accountId)||!/^v[1-9]\d?\.\d+$/.test(request.apiVersion)||
    bindings.some(b=>typeof b.objectId!=="string"||!/^\d{5,30}$/.test(b.objectId)||
      !["campaign","adset","ad"].includes(b.kind)))fail();
  for(const b of bindings){if(ids.has(b.objectId))fail();ids.add(b.objectId);}
  return await withVerifiedDemandRead(request.accountId, resolveScope, getServerToken, now, async (token, observedAt) => {
    const insightsRequest: InsightsRequest = {accountId: request.accountId, apiVersion: request.apiVersion,
      since: request.since, until: request.until, observedAt};
    const insights = await readDemandMetaAccountInsights(insightsRequest, token, transport);
    const status = await readDemandMetaStatusSnapshot(bindings, token, observedAt, transport);
    const account = await readDemandMetaAccountStatus(request.accountId, request.apiVersion, token, observedAt, transport);
    const campaignInsights = await readDemandMetaCampaignInsights(insightsRequest, campaign.objectId, token, transport);
    return {account, insights, campaignInsights, status};
  });
 }catch{return fail();}
}
