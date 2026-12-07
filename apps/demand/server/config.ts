export const operatorEmail = "rasymokh@gmail.com" as const;
export const authBase = "https://ep-fancy-queen-b30g0cjn.neonauth.c-4.ap-southeast-1.aws.neon.tech/bros_intelligence_dev/auth";
export const canonicalDemandHost = "brosdemand.bolehejas.com" as const;
export const releaseRole = "demand_release_membership_reader" as const;
const releaseDatabase = "bros_demand_release";

type Environment = Readonly<Record<string,string|undefined>>;
export type DemandReadScope = Readonly<{
  mode:"preview"|"release"; authBase:string; tenantId:string; membershipUrl:string; token:string; apiVersion:string;
}>;
const validTenant=(x:string|undefined):x is string=>!!x&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const validVersion=(x:string|undefined):x is string=>!!x&&/^v[1-9]\d?\.\d+$/.test(x);
const validToken=(x:string|undefined):x is string=>!!x&&/^[!-~]{20,4096}$/.test(x);
const releaseHostPattern=/^https:\/\/(ep-[a-z0-9-]+)\.neonauth\.(c-\d+\.ap-southeast-1\.aws\.neon\.tech)\/bros_demand_release\/auth$/;
const previewEndpoint=new URL(authBase).hostname.split(".")[0];

export function parseReleaseMembership(value:unknown, releaseAuthBase:unknown) {
  try {
    if (typeof value!=="string" || value.length>4096 || typeof releaseAuthBase!=="string") throw Error();
    const m=releaseAuthBase.match(releaseHostPattern);
    if (!m || m[1]===previewEndpoint) throw Error();
    const url=new URL(value);
    if (!["postgres:","postgresql:"].includes(url.protocol) || ![m[1]+"."+m[2],m[1]+"-pooler."+m[2]].includes(url.hostname) ||
        (url.port && url.port !== "5432") || url.username!==releaseRole || !url.password ||
        url.pathname!=="/"+releaseDatabase || url.hash) throw Error();
    for(const k of url.searchParams.keys()) if (!["sslmode","channel_binding"].includes(k) || url.searchParams.getAll(k).length!==1) throw Error();
    if (url.searchParams.has("sslmode") && !["require","verify-full"].includes(url.searchParams.get("sslmode")!)) throw Error();
    if (url.searchParams.has("channel_binding") && url.searchParams.get("channel_binding")!=="require") throw Error();
    return {host:url.hostname,port:5432,database:releaseDatabase,user:releaseRole,password:decodeURIComponent(url.password),
      ssl:{rejectUnauthorized:true as const,servername:url.hostname},enableChannelBinding:true};
  } catch {throw Error("DEMAND_RELEASE_MEMBERSHIP_CONFIG_INVALID");}
}

/** Preview config stays isolated from production. No production release or GA4 fallback to preview credentials. */
export function resolveReadScope(env:Environment, host:string|null):DemandReadScope|null {
  if (env.VERCEL_ENV==="preview") {
    const expected=env.DEMAND_STANDALONE_HOST, tenant=env.BROS_DEMAND_META_TENANT_ID, version=env.BROS_DEMAND_META_API_VERSION;
    const membership=env.BCI_NEON_DEV_MEMBERSHIP_DATABASE_URL, token=env.BROS_DEMAND_META_ADS_READ_TOKEN;
    if (env.DEMAND_STANDALONE_READS!=="enabled" || !expected || host!==expected ||
        !/^bros-demand(?:-[a-z0-9-]+)?\.vercel\.app$/.test(expected) ||
        !validTenant(tenant) || !validVersion(version) || !membership || !validToken(token)) return null;
    return {mode:"preview",authBase,tenantId:tenant.toLowerCase(),membershipUrl:membership,token,apiVersion:version};
  }
  if (env.VERCEL_ENV!=="production" || env.DEMAND_RELEASE_READS!=="enabled") return null;
  // An explicitly unpromoted, Vercel-Authentication-protected canary admits only
  // its platform-provided unique hostname. Canary mode never serves the canonical host.
  if (env.DEMAND_RELEASE_HOST_MODE==="canary") {
    const canary=env.VERCEL_URL;
    if (!canary || host!==canary || !/^bros-demand-[a-z0-9]+-bolehejassolutions-8492\.vercel\.app$/.test(canary)) return null;
  } else if (env.DEMAND_RELEASE_HOST_MODE!==undefined || host!==canonicalDemandHost) return null;
  const tenant=env.DEMAND_RELEASE_META_TENANT_ID, version=env.DEMAND_RELEASE_META_API_VERSION, membership=env.DEMAND_RELEASE_MEMBERSHIP_DATABASE_URL;
  const token=env.DEMAND_RELEASE_META_ADS_READ_TOKEN, releaseAuth=env.DEMAND_RELEASE_AUTH_BASE;
  if (!validTenant(tenant) || !validVersion(version) || !validToken(token) || !membership || !releaseAuth) return null;
  try {parseReleaseMembership(membership,releaseAuth);}catch{return null;}
  return {mode:"release",authBase:releaseAuth,tenantId:tenant.toLowerCase(),membershipUrl:membership,token,apiVersion:version};
}

export function standaloneReadEnabled(env: Environment, host:string|null):boolean {
  return resolveReadScope(env,host)?.mode==="preview";
}
