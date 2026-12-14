import 'server-only';
import {parseAcqReport} from './acq-v3-report.ts';
import {demandMetaPilotRuntime as runtime,handleDemandMetaOperatorStatus} from './meta-direct-runtime.ts';
import {createPilotLedger} from './meta-pilot-ledger.ts';
import {createPausedCampaignService} from './meta-paused-campaign-service.ts';
import {createPausedCampaignHttpHandler} from './meta-paused-campaign-http.ts';
import {createDemandPreviewCreativeReview} from './content-creative-preview.ts';
import {readContentCreativeOriginal} from '../portfolio/content-review-source.mjs';
import {demandCampaignBudgetCap} from './meta-paused-campaign-plan.ts';

const creativeReview = createDemandPreviewCreativeReview({
  demandPreviewEnabled: runtime.enabled,
  env: process.env,
  readOriginal: readContentCreativeOriginal,
  authorizeBoth: runtime.authorizeContentDemand,
  maximumBudgetMinor: () => demandCampaignBudgetCap(process.env),
  now: Date.now,
});

export const handleDemandPausedCampaign=createPausedCampaignHttpHandler({enabled:runtime.enabled, providerActionsEnabled:runtime.providerActionsEnabled,
  authorize:runtime.authorize,creativeReview,
  readAcq:async (jwt,since,until)=>{
    const query=new URLSearchParams({view:'acq-v3',since,until});
    const request=new Request('https://demand.internal/api/internal/demand-meta?'+query,{
      headers:{Authorization:'Bearer '+jwt},method:'GET',
    });
    const response=await handleDemandMetaOperatorStatus(request);
    return response.ok ? parseAcqReport(await response.json(),since,until) : null;
  },
  service:(_scope,reauthorize)=>createPausedCampaignService({
    environment:process.env,reauthorize,now:Date.now,
    verifyLedger:runtime.verifyCampaignLedger,
    ledger:(scope,sha)=>createPilotLedger(runtime.campaignTransaction,scope,{pausedCampaignPlanSha256:sha})})});
