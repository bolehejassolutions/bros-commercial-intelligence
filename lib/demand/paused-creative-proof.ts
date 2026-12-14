import { verify } from "node:crypto";
import { demandContentReusePublicKey } from "./content-creative-reader.ts";
import { bindDemandCreativeForReview } from "./creative-plan-binding.ts";
import type { createDemandCreativeAdmission } from "./creative-admission.ts";
import type { PausedCampaignPlan } from "./meta-paused-campaign-plan.ts";
import type { PilotScope } from "./meta-pilot-ledger.ts";

type Intake = Awaited<ReturnType<ReturnType<typeof createDemandCreativeAdmission>>>;
type Asset = Readonly<{assetId:string;creativeVersion:string}>;
type Binding = Asset & Readonly<{tenantId:string;accountId:string;planSha256:string;imageHash:string;
  mediaSha256:string;approvalEvidenceId:string;expiresAt:string}>;
const fields = ["tenantId","accountId","planSha256","imageHash","assetId","creativeVersion",
  "mediaSha256","approvalEvidenceId","expiresAt"] as const;
const id = /^[a-zA-Z0-9][a-zA-Z0-9:_-]{7,127}$/;
const sha = /^[a-f0-9]{64}$/;
const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const sameFields = (obj:unknown, keys:readonly string[]) => obj !== null && typeof obj === "object" &&
  Object.getPrototypeOf(obj)===Object.prototype && Object.keys(obj).length===keys.length &&
  keys.every(k=>Object.hasOwn(obj,k));

export function pausedCreativeBindingBytes(binding:Binding) {
  return Buffer.from(JSON.stringify(["BROS_DEMAND_PAUSED_CREATIVE_PROOF_V1", ...fields.map(k=>binding[k])]));
}

/** Signed proof is issued by the trusted reviewer after independently matching
 * the Meta image and reviewed copy to CONTENT. Client payloads cannot supply it. */
export function createPausedCreativeProofVerifier(deps:Readonly<{
  approval:()=>{receipt?:string;publicKey?:string}; now:()=>number;
  admit:(scope:PilotScope,asset:Asset)=>Promise<Intake|null>;
}>) {
  return async (scope:PilotScope,plan:PausedCampaignPlan)=>{
    try {
      const a=deps.approval(), stamp=deps.now();
      if (!a.receipt || a.receipt.length>4096 || !Number.isFinite(stamp)) return null;
      const key=demandContentReusePublicKey(a.publicKey);
      const e=JSON.parse(a.receipt);
      if (!key || !sameFields(e,["payload","signature"]) || !sameFields(e.payload,fields) ||
          typeof e.signature!=="string" || !/^[A-Za-z0-9_-]{86}$/.test(e.signature)) return null;
      const p=e.payload as Binding;
      if(!fields.every(k=>typeof p[k]==="string") ||
         p.tenantId!==scope.tenantId || p.accountId!==plan.accountId || p.planSha256!==plan.planSha256 ||
         p.imageHash!==plan.imageHash || !sha.test(p.planSha256) || !sha.test(p.mediaSha256) ||
         !id.test(p.assetId) || !id.test(p.creativeVersion) || !id.test(p.approvalEvidenceId) ||
         !iso.test(p.expiresAt)) return null;
      const expires=Date.parse(p.expiresAt);
      if(!Number.isFinite(expires)||new Date(expires).toISOString()!==p.expiresAt||
         expires<=stamp||expires-stamp>86400000||
         !verify(null,pausedCreativeBindingBytes(p),key,Buffer.from(e.signature,"base64url")))return null;
      const intake=await deps.admit(scope,{assetId:p.assetId,creativeVersion:p.creativeVersion});
      if(!intake || intake.assetId!==p.assetId || intake.creativeVersion!==p.creativeVersion ||
         intake.mediaSha256!==p.mediaSha256 || intake.approvalEvidenceId!==p.approvalEvidenceId ||
         !Number.isFinite(deps.now()) || deps.now()>=expires) return null;
      const review=bindDemandCreativeForReview(intake,{
        tenantId:scope.tenantId,accountId:plan.accountId,campaignPlanDigest:plan.planSha256,
      });
      return {intake,reviewDigest:review.digest,accountId:plan.accountId,planSha256:plan.planSha256,imageHash:plan.imageHash};
    } catch {return null;}
  };
}
