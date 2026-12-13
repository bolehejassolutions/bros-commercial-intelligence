import "server-only";
import { parseAcqReport } from "./acq-v3-report.ts";
import { demandMetaPilotRuntime, handleDemandMetaOperatorStatus } from "./meta-direct-runtime.ts";
import { createPilotLedger } from "./meta-pilot-ledger.ts";
import { createPausedCampaignService } from "./meta-paused-campaign-service.ts";
import { createPausedCampaignHttpHandler } from "./meta-paused-campaign-http.ts";
import { createDemandPreviewCreativeSource } from "./content-creative-preview.ts";
import { readContentCreativeOriginal } from "../portfolio/content-review-source.mjs";
import { demandCampaignBudgetCap } from "./meta-paused-campaign-plan.ts";
import { demandContentReusePublicKey } from "./content-creative-reader.ts";
import { createPausedCreativeProofVerifier } from "./paused-creative-proof.ts";
import { createHostedJpgEligibilityVerifier } from "./hosted-jpg-eligibility.ts";

import type {DurableJournalPreflight} from "./hosted-durable-journal-preflight.ts";
import type {PreviewJournalReview} from "./preview-journal-policy-review.ts";
import {createHostedSinglePausedExecution,hasStandalonePausedExecutionConfiguration} from "./hosted-single-paused-execution.ts";
import type {PilotTransaction} from "./meta-pilot-ledger.ts";
import type {PilotScope} from "./meta-pilot-ledger.ts";

type CampaignRuntime = Pick<typeof demandMetaPilotRuntime,"enabled"|"providerActionsEnabled"|"authorize"|"authorizeContentDemand"|"campaignTransaction"|"verifyCampaignLedger"> & {inspectJournal?:(scope:PilotScope,hash:string)=>Promise<PreviewJournalReview|null>;inspectDurableJournal?:(scope:PilotScope,hash:string)=>Promise<DurableJournalPreflight>;boundedPreviewTransaction?:PilotTransaction};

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

  const reviewOwnerKey=()=>{
    try {
      const raw=process.env.BROS_JPG_V01_PREVIEW_REVIEWER_PUBLIC_KEY ?? process.env.BROS_DEMAND_JPG_REVIEW_OWNER_PUBLIC_KEY;
      if(process.env.VERCEL_ENV!=='preview'||!raw||raw.length>1024)return null;
      const record=JSON.parse(raw);
      if(!record||Object.keys(record).sort().join(',')!=='keyId,publicKeyPem'||
         typeof record.keyId!=='string'||!/^content-owner-[a-f0-9]{24}$/.test(record.keyId)||
         typeof record.publicKeyPem!=='string')return null;
      return demandContentReusePublicKey(record.publicKeyPem);
    } catch {return null;}
  };
  const verifyJpgEligibility=standalone?createHostedJpgEligibilityVerifier({
      environment:process.env,enabled:runtime.enabled,now:Date.now,reviewOwnerKey,
      authorizeBoth:runtime.authorizeContentDemand,
      readJpg:async(imageHash,reauthorize)=>createPausedCampaignService({
        environment:process.env,application:'demand',reauthorize,now:Date.now,journalProbeOnly:true,
        ledger:()=>{throw Error('JPG_ELIGIBILITY_READ_ONLY');},
      }).readReviewedJpg(imageHash),
    }):undefined;
  const boundedPreviewOperation=standalone && verifyJpgEligibility && runtime.inspectDurableJournal && runtime.boundedPreviewTransaction
    ? (req:Parameters<NonNullable<Parameters<typeof createPausedCampaignHttpHandler>[0]['boundedPreviewOperation']>>[0])=>
      createHostedSinglePausedExecution({
        environment:process.env,enabled:runtime.enabled,now:Date.now,
        inspectJournal:runtime.inspectDurableJournal!,
        stageTiming:(stage,ms)=>console.info('demand_preview_paused_timing',{stage,ms}),
        transaction:()=>runtime.boundedPreviewTransaction!,
        verifyJpg:(scope,plan)=>verifyJpgEligibility(scope,plan,req.host,req.jwt,req.reauthorize),
      })(req)
    :undefined;
  return createPausedCampaignHttpHandler({
    enabled:runtime.enabled, providerActionsEnabled:standalone?()=>false:runtime.providerActionsEnabled,
    authorize:runtime.authorize, creativeReview:()=>source()?.review??null, readAcq,
    verifyReviewedMetaImage:standalone, registeredRenditionReview:standalone,
    inspectJournal:standalone?runtime.inspectJournal:undefined,
    inspectDurableJournal:standalone?runtime.inspectDurableJournal:undefined,
    authorizeJpgReview:standalone?runtime.authorizeContentDemand:undefined,
    jpgReviewOwnerKey:standalone?reviewOwnerKey:undefined,
    verifyJpgEligibility,
    boundedPreviewOperation,
    boundedPreviewConfigured:boundedPreviewOperation
      ?(scope,hash,host)=>runtime.enabled()&&hasStandalonePausedExecutionConfiguration(process.env,host,scope,hash,Date.now())
      :undefined,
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
