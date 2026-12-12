import type {KeyObject} from 'node:crypto';
import {demandContentReusePublicKey} from './content-creative-reader.ts';
import {verifyPausedJpgCreativeApproval,type FreshJpgPlanRegistration} from './paused-jpg-creative-approval.ts';
import {recoverPinnedIccOriginal} from './meta-rendition-review.ts';
import {exactJpgReuse} from '../portfolio/content-jpg-reuse-review-contract.ts';
import type {PilotScope} from './meta-pilot-ledger.ts';
import type {PausedCampaignPlan} from './meta-paused-campaign-plan.ts';

type Deps=Readonly<{environment:NodeJS.ProcessEnv;enabled:()=>boolean;now:()=>number;
  reviewOwnerKey:()=>KeyObject|null;authorizeBoth:(jwt:string)=>Promise<PilotScope>;
  readJpg:(imageHash:string,reauthorize:()=>Promise<void>)=>Promise<Buffer|null>}>;

/** Read-only Preview verification. All inputs of authority are server-owned; no creation grant is emitted. */
export function createHostedJpgEligibilityVerifier(deps:Deps){
  return async(scope:PilotScope,plan:PausedCampaignPlan,host:string,jwt:string,reauthorize:()=>Promise<void>)=>{
    try{
      const env=deps.environment;
      if(!deps.enabled()||env.VERCEL_ENV!=='preview'||host!==exactJpgReuse.previewHost||
         plan.status!=='PAUSED'||plan.accountId!==exactJpgReuse.accountId||plan.imageHash!==exactJpgReuse.imageHash)return null;
      const raw=env.BROS_DEMAND_JPG_FRESH_PLAN_REGISTRATION,receipt=env.BROS_DEMAND_JPG_ELIGIBILITY_RECEIPT,
        pem=env.BROS_DEMAND_JPG_ELIGIBILITY_PUBLIC_KEY;
      if(!raw||raw.length>1024||!receipt||receipt.length>4096)return null;
      const approvalKey=demandContentReusePublicKey(pem),reviewKey=deps.reviewOwnerKey();
      if(!approvalKey||!reviewKey||approvalKey.equals(reviewKey))return null;
      const registration=JSON.parse(raw) as FreshJpgPlanRegistration;
      const sameScope=async()=>{const current=await deps.authorizeBoth(jwt);
        if(current.tenantId!==scope.tenantId||current.principalId!==scope.principalId)throw Error('JPG_SCOPE_CHANGED');};
      await sameScope();
      const proof=await verifyPausedJpgCreativeApproval(receipt,{
        environment:'preview',host,scope:{tenantId:scope.tenantId,reviewerId:scope.principalId},
        planSha256:plan.planSha256,accountId:plan.accountId,imageHash:plan.imageHash,
        now:deps.now,creativeApprovalPublicKey:pem,freshPlanRegistration:registration,
        readExactRendition:async(ref)=>{
          if(ref.accountId!==exactJpgReuse.accountId||ref.imageHash!==exactJpgReuse.imageHash)throw Error('JPG_REFERENCE_CHANGED');
          const rendition=await deps.readJpg(ref.imageHash,reauthorize);
          const source=rendition&&recoverPinnedIccOriginal(rendition,exactJpgReuse.sourceSha256,exactJpgReuse.renditionSha256);
          if(!source||!rendition)throw Error('JPG_DIGEST_MISMATCH');
          return {source,rendition};
        },
      });
      if(!proof)return null;
      await sameScope();await reauthorize();
      const after=deps.now();if(!Number.isFinite(after)||after>=Date.parse(proof.expiresAt))return null;
      return proof;
    }catch{return null;}
  };
}
