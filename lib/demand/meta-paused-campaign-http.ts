import type { AcqReport } from "./acq-v3-report.ts";
import { readAcqDraft, reviewAcqOperation, rehearseAcqOperation } from "./acq-operation-review.ts";
import type {PilotScope} from './meta-pilot-ledger.ts';
import {PilotReconciliationRequired} from './meta-pilot-ledger.ts';
import type {createPausedCampaignService} from './meta-paused-campaign-service.ts';
import type {createDemandCreativeReview} from './creative-review.ts';
import type { KeyObject } from 'node:crypto';
import { verifyExactOriginalJpgReview } from '../portfolio/content-jpg-reuse-review-verifier.ts';
import { exactJpgReuse } from '../portfolio/content-jpg-reuse-review-contract.ts';
import {registeredJpgReviewDraft,registeredJpgDraftAvailable} from './registered-jpg-review-draft.ts';
import type {DurableJournalPreflight} from './hosted-durable-journal-preflight.ts';
import type {PreviewJournalReview} from './preview-journal-policy-review.ts';
import {preparePausedCampaignPlan,type PausedCampaignPlan} from './meta-paused-campaign-plan.ts';
import type {verifyPausedJpgCreativeApproval} from './paused-jpg-creative-approval.ts';
import {createRegisteredRenditionReadback, reviewRegisteredOriginalJpgForPlan} from './registered-rendition-readback.ts';
type Deps={enabled:()=>boolean;providerActionsEnabled?:()=>boolean;authorize:(jwt:string)=>Promise<PilotScope>;
  readAcq?: (jwt: string, since: string, until: string) => Promise<AcqReport | null>;
  now?: () => number;
  verifyReviewedMetaImage?:boolean;
  registeredRenditionReview?:boolean;
  jpgReviewOwnerKey?:()=>KeyObject|null;
  authorizeJpgReview?:(jwt:string)=>Promise<PilotScope>;
  verifyJpgEligibility?:(scope:PilotScope,plan:PausedCampaignPlan,host:string,jwt:string,reauthorize:()=>Promise<void>)=>ReturnType<typeof verifyPausedJpgCreativeApproval>;
  boundedPreviewConfigured?:(scope:PilotScope,hash:string,host:string)=>boolean;
  boundedPreviewOperation?:(input:{operation:'stage'|'reconcile';host:string;scope:PilotScope;draft:unknown;hash:string;jwt:string;startedAt:number;reauthorize:()=>Promise<void>})=>Promise<unknown|null>;
  inspectJournal?:(scope:PilotScope,hash:string)=>Promise<PreviewJournalReview|null>;
  inspectDurableJournal?:(scope:PilotScope,hash:string)=>Promise<DurableJournalPreflight>;
  creativeReview?:()=>ReturnType<typeof createDemandCreativeReview>|null;
  service:(scope:PilotScope,reauthorize:()=>Promise<void>,jwt:string)=>ReturnType<typeof createPausedCampaignService>};
const headers={'Cache-Control':'private, no-store, max-age=0',Pragma:'no-cache',Vary:'Authorization','X-Content-Type-Options':'nosniff'};
const json=(body:unknown,status:number)=>Response.json(body,{status,headers});
async function body(request:Request){
  const reader=request.body?.getReader();if(!reader)throw Error();const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>32768)throw Error();chunks.push(r.value);}}
  finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
  const length=request.headers.get('content-length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)!==size))throw Error();
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  const p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!p||typeof p!=='object'||Array.isArray(p))throw Error();return p as Record<string,unknown>;
}
export function createPausedCampaignHttpHandler(deps:Deps){
  return async(request:Request)=>{
    if(!deps.enabled())return json({error:'Private campaign creator unavailable.'},404);
    if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed.'},405);
    const url=new URL(request.url);
    if(url.pathname!=='/api/internal/demand-meta-campaigns'||url.search||url.hash||
       ['x-tenant-id','x-user-id','x-role','x-admin','x-product','x-bci-tenant-id','x-meta-token','x-principal-id'].some(k=>request.headers.has(k))||
       request.headers.has('transfer-encoding')||Number(request.headers.get('content-length')??0)>32768||
       request.method==='GET'&&request.body!==null)return json({error:'Campaign request rejected.'},400);
    if(request.method==='POST'&&(request.headers.get('origin')!==url.origin||
       !/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||'')||
       request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin'))return json({error:'Campaign request rejected.'},403);
    const startedAt=(deps.now??Date.now)();
    const auth=request.headers.get('authorization');
    if(!auth||auth.length>16007||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth))return json({error:'Sign in to prepare a campaign.'},401);
    let scope:PilotScope;try{scope=await deps.authorize(auth.slice(7));}catch{return json({error:'Operator access denied.'},403);}
    const reauthorize=async()=>{const current=await deps.authorize(auth.slice(7));
      if(current.tenantId!==scope.tenantId||current.principalId!==scope.principalId)throw Error();};
    try{
      if(request.method==='GET')return json(await deps.service(scope,reauthorize,auth.slice(7)).readiness(),200);
      let p:Record<string,unknown>;try{p=await body(request);}catch{return json({error:'Invalid campaign form.'},400);}
      if (p.action === 'review_acq_operation' || p.action === 'rehearse_acq_operation') {
        const confirm = p.action === 'rehearse_acq_operation';
        const keys = confirm ? ['action','draft','since','until','approvedDigest','expiresAt'] : ['action','draft','since','until'];
        const draft = readAcqDraft(p.draft);
        const day = /^\d{4}-\d{2}-\d{2}$/;
        if (Object.keys(p).length !== keys.length || !keys.every(key => Object.hasOwn(p,key)) || !draft ||
            typeof p.since !== 'string' || typeof p.until !== 'string' || !day.test(p.since) || !day.test(p.until) ||
            (confirm && (typeof p.approvedDigest !== 'string' || !/^[a-f0-9]{64}$/.test(p.approvedDigest) ||
              typeof p.expiresAt !== 'number' || !Number.isSafeInteger(p.expiresAt)))) {
          return json({error:'The rehearsal request is invalid.'},400);
        }
        if (!deps.readAcq) return json({error:'Native campaign read unavailable.'},503);
        const report = await deps.readAcq(auth.slice(7),p.since,p.until);
        if (!report) return json({error:'Read the native report again before reviewing this operation.'},409);
        await reauthorize();
        try {
          const reviewed = reviewAcqOperation(scope,report,draft,(deps.now ?? Date.now)(),confirm ? p.expiresAt as number : undefined);
          return json(confirm ? rehearseAcqOperation(reviewed,p.approvedDigest as string) : reviewed,200);
        } catch {
          return json({error:'The flight differs, settings are missing, or the review changed or expired. Refresh and review again.'},409);
        }
      }
      if (p.action === 'review_registered_rendition' && deps.registeredRenditionReview) {
        if (Object.keys(p).length !== 1) return json({error:'Invalid rendition review request.'},400);
        // Same signed owner and Meta account as the rest of this protected Preview.
        // The caller cannot provide any image reference, digest, URL, or approval.
        const service=deps.service(scope,reauthorize,auth.slice(7));
        const result=await createRegisteredRenditionReadback(deps.now??Date.now,
          (ref,digest)=>service.matchReviewedImage(ref,digest))();
        await reauthorize();
        return json(result,200);
      }
      if(p.action==='load_registered_jpg_review_draft'&&deps.registeredRenditionReview){
        if(Object.keys(p).length!==1||url.host!==exactJpgReuse.previewHost)
          return json({error:'The original JPG review draft is unavailable here.'},400);
        const now=(deps.now??Date.now)();
        if(!registeredJpgDraftAvailable(now))
          return json({error:'The original JPG review window ended.',code:'JPG_REVIEW_DRAFT_EXPIRED'},409);
        const linked=await deps.authorizeJpgReview?.(auth.slice(7));
        if(!linked||linked.tenantId!==scope.tenantId||linked.principalId!==scope.principalId)
          return json({error:'The original JPG review draft is unavailable for this owner.'},403);
        const plan=preparePausedCampaignPlan(scope,registeredJpgReviewDraft,14000,now);
        if(plan.planSha256!==exactJpgReuse.planSha256||plan.accountId!==exactJpgReuse.accountId)
          return json({error:'The registered review draft does not match.'},409);
        await reauthorize();
        return json({source:'BROS_REGISTERED_JPG_REVIEW_DRAFT',draft:registeredJpgReviewDraft,
          planSha256:plan.planSha256,reviewOnly:true,campaignExecutionAllowed:false,spendAuthorized:false},200);
      }
      if(p.action==='review_single_plan_acceptance'&&deps.inspectDurableJournal&&deps.verifyJpgEligibility){
        if(Object.keys(p).length!==2||!Object.hasOwn(p,'draft')||url.host!==exactJpgReuse.previewHost)
          return json({error:'Invalid single-plan acceptance request.'},400);
        const now=deps.now??Date.now;
        let plan;try{plan=preparePausedCampaignPlan(scope,p.draft,14000,now());}
        catch{return json({error:'Review a fresh valid plan first.'},409);}
        if(plan.imageHash!==exactJpgReuse.imageHash||plan.accountId!==exactJpgReuse.accountId||
           plan.planSha256===exactJpgReuse.planSha256)return json({error:'Fresh registered JPG plan required.'},409);
        const creative=await deps.verifyJpgEligibility(scope,plan,url.host,auth.slice(7),reauthorize);
        const journal=await deps.inspectDurableJournal(scope,plan.planSha256);
        await reauthorize();
        const at=now(),expires=Date.parse(creative?.expiresAt??'');
        const creativeVerified=!!creative&&creative.state==='PAUSED_JPG_CREATIVE_ELIGIBILITY_VERIFIED'&&
          creative.planSha256===plan.planSha256&&creative.imageHash===plan.imageHash&&
          creative.creationAuthorized===false&&creative.activationAuthorized===false&&creative.spendAuthorized===false&&
          Number.isFinite(at)&&Number.isFinite(expires)&&new Date(expires).toISOString()===creative.expiresAt&&expires>at&&expires-at<=3600000;
        const journalVerified=journal.status==='READ_ONLY_WRITER_PREFLIGHT_PASS'&&journal.writeEnabled===false&&
          journal.durableAppendVerified===false&&journal.providerExecutionVerified===false;
        const pausedExecutionConfigured=creativeVerified&&journalVerified&&deps.boundedPreviewConfigured?.(scope,plan.planSha256,url.host)===true;
        return json({source:'BROS_DEMAND_SINGLE_PLAN_ACCEPTANCE_REVIEW',planSha256:plan.planSha256,
          status:creativeVerified&&journalVerified?'READ_ONLY_GATES_VERIFIED':'READ_ONLY_GATES_INCOMPLETE',
          creativeVerified,journalPreflightVerified:journalVerified,pausedExecutionConfigured,
          blockers:[...(!creativeVerified?['JPG_ELIGIBILITY_UNVERIFIED']:[]),
            ...(!journalVerified?['DURABLE_WRITER_PREFLIGHT_UNVERIFIED']:[]),
            ...(pausedExecutionConfigured?['EXPLICIT_PAUSED_OPERATOR_ACTION_REQUIRED']:
              ['DURABLE_APPEND_ACCEPTANCE_REQUIRED','SEPARATE_OWNER_EXECUTION_APPROVAL_REQUIRED','LIVE_ACCEPTANCE_LOCKED'])],
          canCreate:false,creationAuthorized:false,activationAuthorized:false,spendAuthorized:false,
          durableAppendVerified:false,providerExecutionVerified:false},200);
      }
      if(p.action==='verify_durable_journal_preflight'&&deps.inspectDurableJournal){
        if(Object.keys(p).length!==2||!Object.hasOwn(p,'draft')||url.host!==exactJpgReuse.previewHost)
          return json({error:'Invalid durable journal preflight request.'},400);
        let plan;try{plan=preparePausedCampaignPlan(scope,p.draft,14000,(deps.now??Date.now)());}
        catch{return json({error:'Review a fresh valid plan first.'},409);}
        const result=await deps.inspectDurableJournal(scope,plan.planSha256);
        await reauthorize();
        return json({status:result.status,planSha256:plan.planSha256,writeEnabled:false,durableAppendVerified:false,
          providerExecutionVerified:false,creationAuthorized:false,activationAuthorized:false,spendAuthorized:false},200);
      }
      if(p.action==='verify_paused_jpg_eligibility'&&deps.verifyJpgEligibility){
        if(Object.keys(p).length!==2||!Object.hasOwn(p,'draft')||url.host!==exactJpgReuse.previewHost)
          return json({error:'Invalid JPG eligibility request.'},400);
        let plan;try{plan=preparePausedCampaignPlan(scope,p.draft,14000,(deps.now??Date.now)());}
        catch{return json({error:'Review a fresh valid plan first.'},409);}
        if(plan.imageHash!==exactJpgReuse.imageHash||plan.accountId!==exactJpgReuse.accountId)
          return json({error:'The registered JPG does not match.'},409);
        const result=await deps.verifyJpgEligibility(scope,plan,url.host,auth.slice(7),reauthorize);
        if(!result||result.planSha256!==plan.planSha256||result.imageHash!==plan.imageHash)
          return json({error:'Fresh JPG eligibility is not verified.',code:'JPG_ELIGIBILITY_UNVERIFIED'},422);
        await reauthorize();
        return json({...result,creationAuthorized:false,activationAuthorized:false,spendAuthorized:false},200);
      }
      if(p.action==='verify_signed_original_jpg'&&deps.registeredRenditionReview){
        if(Object.keys(p).length!==3||!Object.hasOwn(p,'draft')||typeof p.receipt!=='string'||p.receipt.length>4096)
          return json({error:'Invalid signed JPG review request.'},400);
        const key=deps.jpgReviewOwnerKey?.(), authorizeJpg=deps.authorizeJpgReview;
        if(!key||!authorizeJpg)return json({error:'The registered CONTENT public key is unavailable.',code:'JPG_SIGNER_UNAVAILABLE'},503);
        const now=deps.now??Date.now,raw=p.receipt;
        const plan=preparePausedCampaignPlan(scope,p.draft,14000,now());
        if(plan.planSha256!==exactJpgReuse.planSha256||plan.imageHash!==exactJpgReuse.imageHash||plan.accountId!==exactJpgReuse.accountId)
          return json({error:'The exact plan did not match.'},409);
        const sameScope=async()=>{
          const linked=await authorizeJpg(auth.slice(7));
          return linked.tenantId===scope.tenantId&&linked.principalId===scope.principalId;
        };
        // Metadata and signature must match before any read from Meta.
        const check=(renditionVerified:boolean)=>verifyExactOriginalJpgReview(raw,{
          environment:'preview',host:url.host,scope:{tenantId:scope.tenantId,reviewerId:scope.principalId},
          ownerKey:key,now:now(),renditionVerified,
        });
        if(!await sameScope()||!check(true))return json({error:'Receipt or owner scope did not match.'},422);
        const image=await reviewRegisteredOriginalJpgForPlan(plan,now,(ref,digest)=>
          deps.service(scope,reauthorize,auth.slice(7)).matchReviewedImage(ref,digest));
        if(!await sameScope())return json({error:'The reviewer session changed.'},422);
        const verified=check(image?.state==='REVIEWED_META_RENDITION_MATCH');
        if(!verified)return json({error:'Receipt or JPG rendition could not be verified.'},422);
        return json({...verified,planSha256:plan.planSha256,creativeEvidenceOnly:true},200);
      }
      if (p.action === 'review_registered_jpg_plan' && deps.registeredRenditionReview) {
        if(Object.keys(p).length!==2||!Object.hasOwn(p,'draft'))return json({error:'Invalid JPG plan review request.'},400);
        const now=deps.now??Date.now;
        let plan;
        try {plan=preparePausedCampaignPlan(scope,p.draft,14000,now());}
        catch {return json({error:'Exact JPG plan did not match.'},409);}
        const packet=await reviewRegisteredOriginalJpgForPlan(plan,now,(ref,digest)=>
          deps.service(scope,reauthorize,auth.slice(7)).matchReviewedImage(ref,digest));
        if(!packet)return json({error:'Exact JPG plan did not match.'},409);
        await reauthorize();
        return json(packet,200);
      }
      if (p.action === 'review_creative') {
        const id = /^[a-zA-Z0-9][a-zA-Z0-9:_-]{7,127}$/;
        if (Object.keys(p).length !== 4 || !Object.hasOwn(p, 'draft') ||
            typeof p.assetId !== 'string' || !id.test(p.assetId) ||
            typeof p.creativeVersion !== 'string' || !id.test(p.creativeVersion)) {
          return json({error:'Invalid creative review request.'},400);
        }
        const review = deps.creativeReview?.();
        if (!review) return json({error:'Approved CONTENT source is unavailable.',code:'CONTENT_CREATIVE_REVIEW_UNAVAILABLE'},503);
        try {
          const reviewed=await review(scope, auth.slice(7), p.draft, {assetId:p.assetId,creativeVersion:p.creativeVersion});
          if(!deps.verifyReviewedMetaImage)return json(reviewed,200);
          const imageHash=(p.draft as {imageHash:string}).imageHash;
          const metaImageMatch=await deps.service(scope,reauthorize,auth.slice(7)).matchReviewedImage(imageHash,reviewed.mediaSha256);
          await reauthorize();
          return json({...reviewed,metaImageMatch},200);
        } catch {
          return json({error:'Creative review could not be verified.',code:'CONTENT_CREATIVE_REVIEW_UNVERIFIED'},403);
        }
      }
      if(typeof p.action!=='string'||!['verify_ledger','preview','reconcile','retry_creative','create_paused'].includes(p.action))
        return json({error:'Explicit paused-only review and exact unchanged plan are required.'},400);
      const service=deps.service(scope,reauthorize,auth.slice(7));
      if(p.action==='verify_ledger'&&Object.keys(p).length===1)return json(await service.verifyLedger(scope),200);
      if(p.action==='preview'&&Object.keys(p).length===2&&Object.hasOwn(p,'draft')){
        const preview=await service.preview(scope,p.draft);
        const journalReview=deps.inspectJournal?await deps.inspectJournal(scope,preview.plan.planSha256):null;
        if(journalReview)await reauthorize();
        const reviewed=journalReview?{...preview,journalReview}:preview;
        return json(deps.providerActionsEnabled?.() ? reviewed : {...reviewed,canCreate:false,
          blockers:[...preview.blockers,'LIVE_ACCEPTANCE_LOCKED']},200);
      }
      if(p.action==='reconcile'&&Object.keys(p).length===4&&Object.hasOwn(p,'draft')&&
         typeof p.planSha256==='string'&&/^[a-f0-9]{64}$/.test(p.planSha256)&&p.authorization==='RECONCILE_PAUSED_ONLY') {
        if (deps.boundedPreviewOperation) {
          const result=await deps.boundedPreviewOperation({operation:'reconcile',host:url.host,scope,draft:p.draft,hash:p.planSha256,jwt:auth.slice(7),startedAt,reauthorize});
          return result===null?json({error:'Exact Preview operation is not authorized.'},403):json(result,200);
        }
        if (!deps.providerActionsEnabled?.()) return json({error:'Provider actions require separate owner approval.'},403);
        return json(await service.reconcile(scope,p.draft,p.planSha256,p.authorization),200);
      }
      if(p.action==='retry_creative'&&Object.keys(p).length===5&&Object.hasOwn(p,'draft')&&typeof p.recoveryReceipt==='string'&&p.recoveryReceipt.length<=2048&&
         typeof p.planSha256==='string'&&/^[a-f0-9]{64}$/.test(p.planSha256)&&p.authorization==='RETRY_RECONCILED_PAUSED_CREATIVE') {
        if (!deps.providerActionsEnabled?.()) return json({error:'Provider actions require separate owner approval.'},403);
        return json(await service.retryCreative(scope,p.draft,p.planSha256,p.recoveryReceipt,p.authorization),200);
      }
      if(p.action==='create_paused'&&Object.keys(p).length===4&&Object.hasOwn(p,'draft')&&
         typeof p.planSha256==='string'&&/^[a-f0-9]{64}$/.test(p.planSha256)&&p.authorization==='CREATE_PAUSED_ONLY') {
        if (deps.boundedPreviewOperation) {
          const result=await deps.boundedPreviewOperation({operation:'stage',host:url.host,scope,draft:p.draft,hash:p.planSha256,jwt:auth.slice(7),startedAt,reauthorize});
          return result===null?json({error:'Exact Preview operation is not authorized.'},403):json(result,200);
        }
        if (!deps.providerActionsEnabled?.()) return json({error:'Provider actions require separate owner approval.'},403);
        return json(await service.stage(scope,p.draft,p.planSha256,p.authorization),200);
      }
      return json({error:'Explicit paused-only review and exact unchanged plan are required.'},400);
    }catch(error){return json({error:'Campaign creation is blocked or unconfirmed. Review setup and operation records.',
      reconcileRequired:error instanceof PilotReconciliationRequired},409);}
  };
}
