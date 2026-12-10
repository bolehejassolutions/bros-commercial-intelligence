import "server-only";
import { parseAcqReport } from "./acq-v3-report.ts";
import { demandMetaPilotRuntime, handleDemandMetaOperatorStatus } from "./meta-direct-runtime.ts";
import { createPilotLedger } from "./meta-pilot-ledger.ts";
import { createPausedCampaignService } from "./meta-paused-campaign-service.ts";
import { createPausedCampaignHttpHandler } from "./meta-paused-campaign-http.ts";
import { createDemandPreviewCreativeSource } from "./content-creative-preview.ts";
import { readContentCreativeOriginal } from "../portfolio/content-review-source.mjs";
import { demandCampaignBudgetCap } from "./meta-paused-campaign-plan.ts";
import { createPausedCreativeProofVerifier } from "./paused-creative-proof.ts";

type CampaignRuntime = Pick<typeof demandMetaPilotRuntime,"enabled"|"providerActionsEnabled"|"authorize"|"authorizeContentDemand"|"campaignTransaction"|"verifyCampaignLedger">;

export function createDemandPausedCampaignRuntimeHandler(runtime:CampaignRuntime,
  readAcq?:Parameters<typeof createPausedCampaignHttpHandler>[0]["readAcq"], standalone=false) {
  const source = createDemandPreviewCreativeSource({
    demandPreviewEnabled: runtime.enabled,
    env: process.env,
    readOriginal: readContentCreativeOriginal,
    authorizeBoth: runtime.authorizeContentDemand,
    maximumBudgetMinor: () => demandCampaignBudgetCap(process.env),
    now: Date.now,
  }, standalone ? () => process.env.BROS_DEMAND_CONTENT_CREATIVE_REVIEW==="enabled" &&
    process.env.BCI_CONTENT_DEMAND_REUSE==="enabled" : undefined);

  return createPausedCampaignHttpHandler({
    enabled:runtime.enabled, providerActionsEnabled:runtime.providerActionsEnabled,
    authorize:runtime.authorize, creativeReview:()=>source()?.review??null, readAcq,
    verifyReviewedMetaImage:standalone,
    // One owner-approved read-only comparison. Historical SHA is not a CONTENT grant.
    registeredImageReview:standalone?{imageHash:'ccfc4df81ba563b0c8e1a1bb917f001c',
      referenceSha256:'37845fa92439901e418623d09f9f9da32738a9ed25a6b8680210670c574018c7',
      expiresAt:Date.parse('2026-12-11T00:00:00Z')}:undefined,
    service:(_scope,reauthorize,jwt)=>createPausedCampaignService({
      environment:process.env,application:standalone ? 'demand' : 'bci',reauthorize,now:Date.now,
      verifyLedger:runtime.verifyCampaignLedger,journalProbeOnly:standalone,
      verifyCreativeForPlan:standalone ? createPausedCreativeProofVerifier({
        approval:()=>({receipt:process.env.BROS_DEMAND_PAUSED_CREATIVE_BINDING,
          publicKey:process.env.BROS_DEMAND_PAUSED_BINDING_PUBLIC_KEY}),
        now:Date.now,
        admit:async(scope,asset)=>await source()?.admit(scope,jwt,asset)??null,
      }) : undefined,
      ledger:(scope,sha)=>createPilotLedger(runtime.campaignTransaction,scope,{pausedCampaignPlanSha256:sha}),
    }),
  });
}

export const handleDemandPausedCampaign=createDemandPausedCampaignRuntimeHandler(demandMetaPilotRuntime,
  async (jwt,since,until)=>{
    const query=new URLSearchParams({view:"acq-v3",since,until});
    const request=new Request("https://demand.internal/api/internal/demand-meta?"+query,{
      headers:{Authorization:"Bearer "+jwt},method:"GET",
    });
    const response=await handleDemandMetaOperatorStatus(request);
    return response.ok ? parseAcqReport(await response.json(),since,until) : null;
  });
