import {handleContentReviewRead} from '@/lib/portfolio/content-review-runtime';
import {createHash} from 'node:crypto';
import {readCreativeReuseConfiguration,verifyConfiguredCreativeOriginal} from '@/lib/portfolio/content-creative-reuse';
import {readContentCreativeOriginal} from '@/lib/portfolio/content-review-source.mjs';
import {isDemandCreativeReusePreviewEnabled} from '@/lib/demand/meta-preview-ui-gate';
import {demandMetaPilotRuntime} from '@/lib/demand/meta-direct-runtime';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
export const maxDuration=60;
const headers={'Cache-Control':'private, no-store, max-age=0',Pragma:'no-cache',
  Vary:'Authorization','X-Content-Type-Options':'nosniff'};
const denial=(status:number,code:string)=>Response.json({code},{status,headers});

export async function GET(request: Request) {
  const {pathname,searchParams:p}=new URL(request.url);
  if (!p.has('verify')) return handleContentReviewRead(request);
  if (!isDemandCreativeReusePreviewEnabled(process.env) || !demandMetaPilotRuntime.enabled())
    return denial(404,'CONTENT_REVIEW_UNAVAILABLE');
  const proof=p.get('verify'),slot=p.get('slot');
  if (request.method!=='GET'||pathname!=='/api/internal/neon-content-review'||p.size!==2||
      p.getAll('verify').length!==1||p.getAll('slot').length!==1||
      !proof||!/^content-instance-script-proof-[a-f0-9]{64}$/.test(proof)||!slot||!/^[1-6]$/.test(slot)||
      (request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin')||
      ['x-tenant-id','x-user-id','x-role','x-admin','x-product','x-principal-id','x-bci-tenant-id','x-meta-token','transfer-encoding']
        .some(k=>request.headers.has(k)))return denial(400,'CONTENT_REVIEW_INVALID_REQUEST');
  const auth=request.headers.get('authorization');
  if (!auth||auth.length>16007||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth))
    return denial(401,'CONTENT_REVIEW_SIGN_IN_REQUIRED');
  const token=auth.slice(7);
  let scope:Awaited<ReturnType<typeof demandMetaPilotRuntime.authorizeContentDemand>>;
  try{scope=await demandMetaPilotRuntime.authorizeContentDemand(token);}
  catch{return denial(403,'CONTENT_REVIEW_ACCESS_DENIED');}
  const config=readCreativeReuseConfiguration(process.env);
  if (!config)return denial(503,'CONTENT_REVIEW_CONFIGURATION_UNAVAILABLE');
  const configured=config.grant as {payload?:{proofEnvelopeId?:unknown;slot?:unknown;expiresAt?:unknown;
    creative?:{tenantId?:unknown;assetId?:unknown;creativeVersion?:unknown;sha256?:unknown}}}|null;
  const g=configured?.payload, c=g?.creative;
  if (!g||!c||g.proofEnvelopeId!==proof||g.slot!==Number(slot)||c.tenantId!==scope.tenantId)
    return denial(409,'CONTENT_REVIEW_NOT_APPROVED_FOR_SLOT');
  if (typeof g.expiresAt==='string'&&Date.parse(g.expiresAt)<=Date.now())
    return denial(410,'CONTENT_REVIEW_APPROVAL_EXPIRED');
  if (typeof c.assetId!=='string'||typeof c.creativeVersion!=='string'||typeof c.sha256!=='string'||!/^[a-f0-9]{64}$/.test(c.sha256))
    return denial(503,'CONTENT_REVIEW_CONFIGURATION_UNAVAILABLE');
  try{
    request.signal.throwIfAborted();
    // This receipt checks the signed asset only. It is not a campaign-plan receipt.
    const grant=await verifyConfiguredCreativeOriginal({env:process.env,scope,assetId:c.assetId,
      creativeVersion:c.creativeVersion,readOriginal:readContentCreativeOriginal,
      reauthorize:()=>demandMetaPilotRuntime.authorizeContentDemand(token),now:Date.now});
    request.signal.throwIfAborted();
    const m=grant.creative;
    const reviewDigest=createHash('sha256').update(JSON.stringify(['BROS_DEMAND_SIGNED_ORIGINAL_RECEIPT_V1',
      scope.tenantId,scope.principalId,grant.proofEnvelopeId,grant.slot,c.assetId,c.creativeVersion,
      m.sha256,m.approvalEvidenceId,grant.expiresAt])).digest('hex');
    return Response.json({source:'BROS_DEMAND_CONTENT_CREATIVE_REVIEW',state:'REVIEW_ONLY_NOT_AUTHORIZED',
      assetId:c.assetId,creativeVersion:c.creativeVersion,mediaSha256:m.sha256,reviewDigest,
      metaUploadAllowed:false,campaignExecutionAllowed:false},{headers});
  }catch{return denial(403,'CONTENT_REVIEW_PROOF_UNVERIFIED');}
}
export const HEAD=handleContentReviewRead;
