import "server-only";
import { Pool } from "pg";
import { ACQ_V3, isAcqView } from "@/lib/demand/acq-v3-report.ts";
import { createDemandOperatorStatusHandler } from "@/lib/demand/meta-operator-http.ts";
import { createNeonAuthPrincipalVerifier } from "@/lib/bci/neon-auth-principal.ts";
import { createNeonDevMembershipLookup } from "@/lib/bci/neon-dev-membership-rows.ts";
import { createPgReadOnlyTransaction, parseNeonDevConnection } from "@/lib/bci/neon-readonly-transaction.ts";
import { authBase, operatorEmail, standaloneReadEnabled } from "./config";

const origin = new URL(authBase).origin;
const identity = createNeonAuthPrincipalVerifier({
  issuer: origin, audience: origin, jwksUrl: authBase + "/.well-known/jwks.json",
  approvedOperator: { email: operatorEmail }
});

let pool: Pool | undefined;
export async function authorize(jwt: string) {
  const subject = await identity(jwt).catch(() => null);
  if (!subject?.authenticated) throw Error("DEMAND_SESSION_REJECTED");
  const grants = await Promise.resolve().then(async () => {
    if (!pool) {
      const config = parseNeonDevConnection(process.env.BCI_NEON_DEV_MEMBERSHIP_DATABASE_URL, "bci_dev_membership_reader");
      pool = new Pool({...config, max: 2, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000,
        query_timeout: 7000, allowExitOnIdle: true, application_name: "demand-standalone-staging"});
      pool.on("error", () => {});
    }
    return createNeonDevMembershipLookup(createPgReadOnlyTransaction(pool))(subject.userId, "demand");
  }).catch(() => { throw Error("DEMAND_MEMBERSHIP_UNAVAILABLE"); });
  const grant = grants[0];
  if (grants.length !== 1 || !grant?.active || grant.product !== "demand" ||
      grant.principalId !== subject.userId ||
      grant.tenantId.toLowerCase() !== process.env.BROS_DEMAND_META_TENANT_ID?.toLowerCase()) throw Error("MEMBERSHIP_DENIED");
  return { tenantId: grant.tenantId.toLowerCase(), principalId: subject.userId };
}

async function safeGraphBody(response: Response) {
  if (!response.body) throw Error("EMPTY_PROVIDER_BODY");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", {fatal: true});
  const chunks: string[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 65536) throw Error("PROVIDER_BODY_LIMIT");
      chunks.push(decoder.decode(value, {stream:true}));
    }
    chunks.push(decoder.decode());
    return JSON.parse(chunks.join("")) as unknown;
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

const report = createDemandOperatorStatusHandler({
  acqV3: true, acqV4: true, enabled: () => standaloneReadEnabled(process.env, process.env.DEMAND_STANDALONE_HOST ?? null),
  accountId: ACQ_V3.account, campaignId: ACQ_V3.campaign,
  apiVersion: process.env.BROS_DEMAND_META_API_VERSION ?? "v26.0",
  authorize, readToken: () => process.env.BROS_DEMAND_META_ADS_READ_TOKEN ?? null,
  now: () => new Date(), transport: async (url, init) => {
    if (new URL(url).origin !== "https://graph.facebook.com" || init.method !== "GET") throw Error("PROVIDER_SCOPE");
    const r = await fetch(url, {...init, redirect:"error"});
    return {ok:r.ok, status:r.status, json:() => safeGraphBody(r)};
  }
});
const headers={"Cache-Control":"private, no-store, max-age=0","Pragma":"no-cache",
  "Vary":"Authorization","X-Content-Type-Options":"nosniff"};
const reject=(status:number,error:string)=>Response.json({error},{status,headers});

export async function standaloneReport(request: Request) {
  if (request.method !== "GET") return reject(405, "METHOD_NOT_ALLOWED");
  const url = new URL(request.url);
  if (!standaloneReadEnabled(process.env, url.hostname)) return reject(404, "DEMAND_STATUS_DISABLED");
  // The shared handler also supports a legacy status view. This app deliberately does not expose it.
  if (!isAcqView(url.searchParams.get("view")) || url.searchParams.getAll("view").length !== 1)
    return reject(404, "DEMAND_STATUS_DISABLED");
  return report(request);
}
