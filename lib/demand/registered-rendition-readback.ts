import { REGISTERED_JPG_PLAN_SHA256 } from './registered-jpg-plan-ref.ts';
import type { PausedCampaignPlan } from './meta-paused-campaign-plan.ts';

// Internal evidence for one owner-authorized image deposit; not a CONTENT or campaign approval.
const reviewed = {
  imageHash: "52180a6b20a5780e9c340158c04ef475",
  sourceSha256: "c29639cc9f8b0168bf46c5746ae268420c682810cacb6634050830981f63bae6",
  renditionSha256: "dc3eb53c7e177c9cf35727bd0aae81ac142919c9a4e1b3686bc5f691eac730fb",
  expiresAt: "2026-12-11T20:30:00.000Z",
} as const;

export type RegisteredJpgPlan = Pick<PausedCampaignPlan,'planSha256'|'imageHash'|'status'>;

export function createRegisteredRenditionReadback(now: () => number, match: (ref:string, digest:string) =>
  Promise<"EXACT_BYTES"|"DIFFERENT_BYTES"|"UNVERIFIED">) {
  return async () => {
    const fresh = () => Number.isFinite(now()) && now() < Date.parse(reviewed.expiresAt);
    const result = fresh() ? await match(reviewed.imageHash, reviewed.renditionSha256) : "UNVERIFIED";
    return {
      source: "BROS_DEMAND_REGISTERED_RENDITION_READ_ONLY",
      state: fresh() && result === "EXACT_BYTES" ? "REVIEWED_META_RENDITION_MATCH" :
        fresh() && result === "DIFFERENT_BYTES" ? "PROVIDER_RENDITION_CHANGED" : "UNVERIFIED",
      imageHash: reviewed.imageHash,
      sourceSha256: reviewed.sourceSha256,
      renditionSha256: reviewed.renditionSha256,
      contentApprovalVerified: false, metaUploadAllowed: false, campaignExecutionAllowed: false, spendAuthorized: false,
    } as const;
  };
}

/** Read-only review evidence for one frozen plan, not a CONTENT approval receipt. */
export async function reviewRegisteredOriginalJpgForPlan(plan:RegisteredJpgPlan, now:()=>number,
  match:Parameters<typeof createRegisteredRenditionReadback>[1]) {
  if(plan.planSha256!==REGISTERED_JPG_PLAN_SHA256||plan.imageHash!==reviewed.imageHash||plan.status!=='PAUSED')return null;
  const result=await createRegisteredRenditionReadback(now,match)();
  return Object.freeze({
    format:'BROS_DEMAND_ORIGINAL_JPG_REVIEW_V1' as const,
    version:1 as const,
    state:result.state,
    planSha256:plan.planSha256,
    image:Object.freeze({title:'Saya fikir dulu',version:'v01',mime:'image/jpeg',width:1080,height:1350,
      imageHash:result.imageHash,sourceSha256:result.sourceSha256,renditionSha256:result.renditionSha256}),
    expiresAt:reviewed.expiresAt,
    reviewOnly:true as const,contentApprovalVerified:false as const,metaUploadAllowed:false as const,
    campaignExecutionAllowed:false as const,activationAuthorized:false as const,spendAuthorized:false as const,
  });
}
