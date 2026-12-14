import {createPublicKey,sign,type KeyObject} from 'node:crypto';
import {demandContentReusePublicKey} from './content-creative-reader.ts';
import {inspectIccOnlyRendition} from './meta-rendition-review.ts';
import {pausedJpgCreativeApprovalBytes,verifyPausedJpgCreativeApproval,type FreshJpgPlanRegistration} from './paused-jpg-creative-approval.ts';
import {preparePausedCampaignPlan} from './meta-paused-campaign-plan.ts';
import {exactJpgReuse,pinnedJpgReuseScope,jpgReuseChecks,checksMatch,type JpgReuseScope} from '../portfolio/content-jpg-reuse-review-contract.ts';

const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>
  !!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&
  Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const instant=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v?Date.parse(v):NaN;
export const eligibilityConfirmationPurpose='APPROVE_EXACT_JPG_ELIGIBILITY_ONLY' as const;

type Inputs=Readonly<{scope:JpgReuseScope;registration:FreshJpgPlanRegistration;draft:unknown;
  confirmation:unknown;source:Buffer;rendition:Buffer;privateKey:KeyObject;
  approvalPublicKey:string;reviewPublicKey:string;now:()=>number}>;

/** Offline only. The caller must be the separately authorized human issuer, with a
 * trusted registration and a fresh affirmative review. Never expose this function
 * to a hosted request, derive its confirmation from an expired receipt, or log the key. */
export async function issuePausedJpgEligibilityReceipt(input:Inputs){
  try{
    const at=input.now(),r=input.registration;
    if(!Number.isFinite(at)||!exact(r,['tenantId','reviewerId','planSha256','registeredAt','expiresAt'])||
       r.tenantId!==input.scope.tenantId||r.reviewerId!==input.scope.reviewerId||
       r.planSha256===exactJpgReuse.planSha256)return null;
    const start=instant(r.registeredAt),end=instant(r.expiresAt);
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<Date.parse(exactJpgReuse.expiresAt)||
       start>at||end<=at||end-start>86400000)return null;
    const plan=preparePausedCampaignPlan({tenantId:input.scope.tenantId,principalId:input.scope.reviewerId},input.draft,14000,at);
    if(plan.planSha256!==r.planSha256||plan.imageHash!==exactJpgReuse.imageHash||
       plan.accountId!==exactJpgReuse.accountId||plan.status!=='PAUSED')return null;
    const c=input.confirmation;
    if(!exact(c,['purpose','planSha256','checks','confirmedAt'])||
       c.purpose!==eligibilityConfirmationPurpose||c.planSha256!==plan.planSha256||!checksMatch(c.checks))return null;
    const confirmedAt=instant(c.confirmedAt);
    if(!Number.isFinite(confirmedAt)||confirmedAt<start||confirmedAt>at||at-confirmedAt>300000)return null;
    const approvalKey=demandContentReusePublicKey(input.approvalPublicKey),reviewKey=demandContentReusePublicKey(input.reviewPublicKey);
    if(!approvalKey||!reviewKey||approvalKey.equals(reviewKey)||input.privateKey.type!=='private'||
       input.privateKey.asymmetricKeyType!=='ed25519'||!createPublicKey(input.privateKey).equals(approvalKey))return null;
    const matched=inspectIccOnlyRendition(input.source,input.rendition);
    if(!matched||matched.sourceSha256!==exactJpgReuse.sourceSha256||matched.renditionSha256!==exactJpgReuse.renditionSha256)return null;
    const issued=input.now();
    if(!Number.isFinite(issued)||issued<at||issued>=end||issued-confirmedAt>300000)return null;
    const payload={purpose:'PAUSED_JPG_CREATIVE_ELIGIBILITY_ONLY',...pinnedJpgReuseScope(input.scope),
      planSha256:plan.planSha256,issuedAt:new Date(issued).toISOString(),expiresAt:new Date(Math.min(end,issued+3600000)).toISOString()};
    const receipt=JSON.stringify({payload,signature:sign(null,pausedJpgCreativeApprovalBytes(payload),input.privateKey).toString('base64url')});
    const proof=await verifyPausedJpgCreativeApproval(receipt,{environment:'preview',host:exactJpgReuse.previewHost,
      scope:input.scope,planSha256:plan.planSha256,accountId:plan.accountId,imageHash:plan.imageHash,
      creativeApprovalPublicKey:input.approvalPublicKey,freshPlanRegistration:r,now:input.now,
      readExactRendition:async()=>({source:input.source,rendition:input.rendition})});
    if(!proof)return null;
    return Object.freeze({receipt,planSha256:plan.planSha256,expiresAt:proof.expiresAt,
      creationAuthorized:false as const,activationAuthorized:false as const,spendAuthorized:false as const});
  }catch{return null;}
}
export {jpgReuseChecks};
