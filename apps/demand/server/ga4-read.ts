import { isAcqView, type AcqView } from "../../../lib/demand/acq-v3-report.ts";
import { validAcqWindow } from "../../../lib/demand/acq-dashboard.ts";
import { demandMetaReportingDate } from "../../../lib/demand/meta-reporting-date.ts";

export const GA4_PROPERTY = "554239455";
const subject = "owner:bolehejassolutions-8492:project:bros-demand:environment:preview";
const oidcIssuer = "https://oidc.vercel.com/bolehejassolutions-8492";
const oidcAudience = "https://vercel.com/bolehejassolutions-8492";
const readonlyScope = "https://www.googleapis.com/auth/analytics.readonly";
const propertyUrl = "https://analyticsdata.googleapis.com/v1beta/properties/" + GA4_PROPERTY + ":runReport";
const reportMetrics = ["sessions", "engagedSessions"] as const;
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

type GA4Config = { audience: string; email: string };
export function ga4Config(env: Readonly<Record<string,string|undefined>>): GA4Config | null {
  const audience = env.DEMAND_GA4_WIF_AUDIENCE;
  const email = env.DEMAND_GA4_SERVICE_ACCOUNT;
  return env.DEMAND_GA4_READS === "enabled" && audience &&
    /^\/\/iam\.googleapis\.com\/projects\/\d{6,20}\/locations\/global\/workloadIdentityPools\/[a-z][a-z0-9-]{3,31}\/providers\/[a-z][a-z0-9-]{3,31}$/.test(audience) &&
    email && /^demand-ga4-reader@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/.test(email)
    ? {audience,email} : null;
}

type ReportProjection = { state:"reported"|"no_rows"|"withheld"|"timezone_mismatch"; sessions:number|null; engagedSessions:number|null };
export function projectGA4(body: unknown): ReportProjection | null {
  if (!record(body)) return null;
  const metricHeaders = body.metricHeaders;
  if (!Number.isInteger(body.rowCount ?? 0) || (body.rowCount !== undefined && body.rowCount !== 0 && body.rowCount !== 1) ||
      !Array.isArray(metricHeaders) || metricHeaders.length !== 2 ||
      !reportMetrics.every((name,i) => record(metricHeaders[i]) && metricHeaders[i].name === name) ||
      !record(body.metadata) || typeof body.metadata.timeZone !== "string" ||
      (body.metadata.subjectToThresholding !== undefined && typeof body.metadata.subjectToThresholding !== "boolean") ||
      (body.metadata.dataLossFromOtherRow !== undefined && typeof body.metadata.dataLossFromOtherRow !== "boolean") ||
      (body.rows !== undefined && !Array.isArray(body.rows))) return null;
  const rows = body.rows ?? [];
  if (rows.length !== (body.rowCount ?? 0)) return null;
  if (body.metadata.timeZone !== "Asia/Kuala_Lumpur")
    return {state:"timezone_mismatch",sessions:null,engagedSessions:null};
  if (body.metadata.subjectToThresholding === true || body.metadata.dataLossFromOtherRow === true)
    return {state:"withheld",sessions:null,engagedSessions:null};
  if (!rows.length) return {state:"no_rows",sessions:null,engagedSessions:null};
  const row = rows[0];
  if (!record(row) || (row.dimensionValues !== undefined && (!Array.isArray(row.dimensionValues) || row.dimensionValues.length !== 0)) ||
      !Array.isArray(row.metricValues) || row.metricValues.length !== 2) return null;
  const parsed = row.metricValues.map(v => record(v) && typeof v.value === "string" && /^(0|[1-9]\d*)$/.test(v.value) ? Number(v.value) : -1);
  if (!parsed.every(x => Number.isSafeInteger(x) && x >= 0) || parsed[1] > parsed[0]) return null;
  return {state:"reported",sessions:parsed[0],engagedSessions:parsed[1]};
}

const exact = (fieldName: string, value: string) => ({filter:{fieldName,stringFilter:{matchType:"EXACT",value,caseSensitive:true}}});
export function ga4Query(view: AcqView, since: string, until: string) {
  return {dateRanges:[{startDate:since,endDate:until}],metrics:reportMetrics.map(name=>({name})),
    dimensionFilter:{andGroup:{expressions:[exact("sessionManualCampaignName","bros-sell-"+view),exact("sessionManualMedium","paid_social")]}},
    limit:"1",keepEmptyRows:false};
}
type Transport = (request: string, init: RequestInit) => Promise<Response>;

async function safeJson(response: Response, code: string): Promise<unknown> {
  if (!response.ok || !response.body) throw Error(code);
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8",{fatal:true});
  let length=0, body="";
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      if ((length+=value.length)>32768) throw Error(code);
      body += decoder.decode(value,{stream:true});
    }
    return JSON.parse(body+decoder.decode());
  } catch {throw Error(code);}
  finally {void reader.cancel().catch(()=>{});reader.releaseLock();}
}
function confinedToken(token: string | null, now: Date): token is string {
  // This is only a preflight. Google STS performs signature and trust verification.
  if (!token || token.length > 12000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return false;
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1],"base64url").toString("utf8"));
    return claims.iss===oidcIssuer && claims.aud===oidcAudience && claims.sub===subject &&
      Number.isInteger(claims.exp) && claims.exp > now.getTime()/1000;
  } catch {return false;}
}
const bearer = (x:unknown) => typeof x==="string" && /^[A-Za-z0-9._~+\/-]{20,4096}={0,2}$/.test(x);
export async function runGA4(config: GA4Config, runtimeOIDC: string, view: AcqView, since: string, until: string, network: Transport, signal: AbortSignal) {
  const post = (url:string, body:unknown, token?:string) => network(url,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json",
    ...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body),cache:"no-store",redirect:"error",signal});
  const exchange = await safeJson(await post("https://sts.googleapis.com/v1/token",{
    audience:config.audience, grantType:"urn:ietf:params:oauth:grant-type:token-exchange",
    requestedTokenType:"urn:ietf:params:oauth:token-type:access_token",
    subjectTokenType:"urn:ietf:params:oauth:token-type:jwt",subjectToken:runtimeOIDC,
    scope:"https://www.googleapis.com/auth/cloud-platform",
  }),"GA4_IDENTITY_UNAVAILABLE");
  if (!record(exchange) || !bearer(exchange.access_token)) throw Error("GA4_IDENTITY_UNAVAILABLE");
  const temporary = await safeJson(await post(
    "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"+encodeURIComponent(config.email)+":generateAccessToken",
    {scope:[readonlyScope],lifetime:"600s"},String(exchange.access_token)),"GA4_IDENTITY_UNAVAILABLE");
  if (!record(temporary) || !bearer(temporary.accessToken)) throw Error("GA4_IDENTITY_UNAVAILABLE");
  const propertyResponse = await post(propertyUrl,ga4Query(view,since,until),String(temporary.accessToken));
  if (!propertyResponse.ok) {
    // Never read or forward Google's error body: it may contain account details.
    void propertyResponse.body?.cancel().catch(()=>{});
    if (propertyResponse.status===401 || propertyResponse.status===403) throw Error("GA4_PROPERTY_ACCESS_REJECTED");
    if (propertyResponse.status===429) throw Error("GA4_PROVIDER_BUSY");
    throw Error("GA4_PROPERTY_UNAVAILABLE");
  }
  const result = await safeJson(propertyResponse,"GA4_PROPERTY_UNAVAILABLE");
  const report = projectGA4(result);
  if (!report) throw Error("GA4_PROPERTY_UNAVAILABLE");
  return {source:"GA4_DATA_API" as const,view,since,until,...report};
}

type Deps = {
  config: (host:string) => GA4Config | null;
  authorize: (jwt:string) => Promise<{tenantId:string;principalId:string}>;
  now: () => Date;
  transport: Transport;
};
export function createGA4Handler(deps:Deps) {
  let inFlight=0;
  const headers={"Cache-Control":"private, no-store, max-age=0","Pragma":"no-cache","Vary":"Authorization","X-Content-Type-Options":"nosniff"};
  const reply=(code:number,body:unknown)=>Response.json(body,{status:code,headers});
  return async (request: Request): Promise<Response> => {
    if (request.method!=="GET") return reply(405,{error:"METHOD_NOT_ALLOWED"});
    const url=new URL(request.url), config=deps.config(url.hostname);
    if (url.pathname!=="/api/internal/demand-ga4" || !config) return reply(404,{error:"GA4_NOT_CONNECTED"});
    const auth=request.headers.get("authorization");
    if (!auth || auth.length>16007 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth))
      return reply(401,{error:"UNAUTHORIZED"});
    const view=url.searchParams.get("view"),since=url.searchParams.get("since"),until=url.searchParams.get("until");
    const now=deps.now();
    if (request.url.length>2048 || request.headers.has("transfer-encoding") ||
        Number(request.headers.get("content-length")||0)!==0 ||
        ["x-tenant-id","x-user-id","x-role","x-admin","x-account-id"].some(k=>request.headers.has(k)) ||
        url.searchParams.size!==3 || !isAcqView(view) || !since || !until ||
        since<"2020-01-01" || !validAcqWindow(since,until,demandMetaReportingDate(now)))
      return reply(400,{error:"INVALID_REQUEST"});
    if (inFlight>=2) return reply(429,{error:"GA4_BUSY"});
    inFlight++;
    try {
      const identity = await deps.authorize(auth.slice(7)).catch(()=>null);
      if (!identity) return reply(403,{error:"GA4_NOT_AUTHORIZED"});
      const token=request.headers.get("x-vercel-oidc-token");
      if (!confinedToken(token,now)) return reply(503,{error:"GA4_IDENTITY_UNAVAILABLE"});
      const signal=AbortSignal.any([request.signal,AbortSignal.timeout(16000)]);
      const outcome=await runGA4(config,token,view,since,until,deps.transport,signal).then(
        result=>({ok:true as const,result}),
        (error:unknown)=>({ok:false as const,error}),
      );
      const again=await deps.authorize(auth.slice(7)).catch(()=>null);
      if (!again || again.tenantId!==identity.tenantId || again.principalId!==identity.principalId)
        return reply(403,{error:"GA4_NOT_AUTHORIZED"});
      if (outcome.ok) return reply(200,outcome.result);
      const code=outcome.error instanceof Error ? outcome.error.message : null;
      if (code==="GA4_PROVIDER_BUSY") return reply(503,{error:code});
      if (code==="GA4_PROPERTY_ACCESS_REJECTED" || code==="GA4_IDENTITY_UNAVAILABLE") return reply(502,{error:code});
      return reply(502,{error:"GA4_PROPERTY_UNAVAILABLE"});
    } finally {inFlight--;}
  };
}
