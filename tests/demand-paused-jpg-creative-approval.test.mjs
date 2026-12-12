import assert from 'node:assert/strict';
import test from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {exactJpgReuse,pinnedJpgReuseScope,jpgReuseChecks} from '../lib/portfolio/content-jpg-reuse-review-contract.ts';
import {createContentReviewerKey} from '../lib/portfolio/content-review-signing.ts';
import {signExactOriginalJpgReview} from '../lib/portfolio/content-jpg-reuse-review-signing.ts';
import {verifyPausedJpgCreativeApproval,pausedJpgCreativeApprovalBytes} from '../lib/demand/paused-jpg-creative-approval.ts';

import {createHostedJpgEligibilityVerifier} from '../lib/demand/hosted-jpg-eligibility.ts';
const scope={tenantId:'11111111-1111-4111-8111-111111111111',reviewerId:'22222222-2222-4222-8222-222222222222'};
const now=Date.parse('2026-12-10T23:00:00Z');
const payload={purpose:'PAUSED_JPG_CREATIVE_ELIGIBILITY_ONLY',...pinnedJpgReuseScope(scope),
  issuedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+60000).toISOString()};
const dir=process.env.BROS_DEMAND_RENDITION_QA_DIR;
const base=()=>{const k=generateKeyPairSync('ed25519');
  return {ctx:{environment:'preview',host:exactJpgReuse.previewHost,scope,planSha256:exactJpgReuse.planSha256,
    imageHash:exactJpgReuse.imageHash,accountId:exactJpgReuse.accountId,now:()=>now,
    creativeApprovalPublicKey:k.publicKey.export({type:'spki',format:'pem'})},
    issue:(p=payload)=>JSON.stringify({payload:p,signature:sign(null,pausedJpgCreativeApprovalBytes(p),k.privateKey).toString('base64url')})};
};
test('wrong owner, plan, environment, purpose, key and stale evidence fail before a media read',async()=>{
  const {ctx,issue}=base();let reads=0;
  const context={...ctx,readExactRendition:async()=>{reads++;throw Error('unexpected');}};
  for(const change of [{environment:'production'},{host:'example.test'},{planSha256:'a'.repeat(64)},
    {accountId:'act_123'},{imageHash:'b'.repeat(32)},{scope:{...scope,reviewerId:scope.tenantId}},
    {creativeApprovalPublicKey:base().ctx.creativeApprovalPublicKey},{now:()=>now+60000}])
    assert.equal(await verifyPausedJpgCreativeApproval(issue(),{...context,...change}),null);
  for(const change of [{purpose:'DEMAND_JPG_PREVIEW_REVIEW_ONLY'},{imageHash:'a'.repeat(32)},
    {expiresAt:new Date(now+7200000).toISOString()},{spendAuthorized:true}])
    assert.equal(await verifyPausedJpgCreativeApproval(issue({...payload,...change}),context),null);
  assert.equal(reads,0);
});
test('accepts the original real JPEG pair with a fixture signature but never authorizes operations',{skip:!dir},async()=>{
  const {ctx,issue}=base();
  const source=await readFile(join(dir,'BROS_SELL_Saya_Fikir_Dulu_Draf_v01.jpg'));
  const rendition=await readFile(join(dir,'meta-readback-52180a6b.jpg'));
  let reads=0;
  const context={...ctx,readExactRendition:async(ref)=>{
    reads++;assert.deepEqual(ref,{accountId:exactJpgReuse.accountId,imageHash:exactJpgReuse.imageHash});
    return {source,rendition};
  }};
  const result=await verifyPausedJpgCreativeApproval(issue(),context);
  assert.equal(result?.state,'PAUSED_JPG_CREATIVE_ELIGIBILITY_VERIFIED');
  assert.equal(result?.creationAuthorized,false);
  assert.equal(result?.activationAuthorized,false);
  assert.equal(result?.spendAuthorized,false);
  assert.equal(reads,1);
  const reviewKey=await createContentReviewerKey();
  const realFormatReview=await signExactOriginalJpgReview(reviewKey,scope,source,jpgReuseChecks,now);
  assert.equal(await verifyPausedJpgCreativeApproval(JSON.stringify(realFormatReview),
    {...context,creativeApprovalPublicKey:reviewKey.publicKeyPem}),null);
  assert.equal(reads,1);
  const altered=Buffer.from(rendition);altered[altered.length-8]^=1;
  assert.equal(await verifyPausedJpgCreativeApproval(issue(),{...context,
    readExactRendition:async()=>({source,rendition:altered})}),null);
  let clock=now;
  assert.equal(await verifyPausedJpgCreativeApproval(issue(),{...context,now:()=>clock,
    readExactRendition:async()=>{clock=now+60000;return {source,rendition};}}),null);
});
test('fresh server registration never rolls forward an old receipt or trusts a caller plan',async()=>{
  const {ctx,issue}=base();
  const freshNow=Date.parse('2026-12-13T00:00:00Z');
  const registration={...scope,planSha256:'c'.repeat(64),
    registeredAt:new Date(freshNow-1000).toISOString(),expiresAt:new Date(freshNow+600000).toISOString()};
  const freshPayload={...payload,planSha256:registration.planSha256,
    issuedAt:new Date(freshNow).toISOString(),expiresAt:new Date(freshNow+60000).toISOString()};
  let reads=0;
  const context={...ctx,planSha256:registration.planSha256,now:()=>freshNow,
    freshPlanRegistration:registration,readExactRendition:async()=>{reads++;throw Error('fixture no bytes');}};
  for(const [raw,changes] of [
    [issue(),{}],
    [issue(freshPayload),{freshPlanRegistration:undefined}],
    [issue(freshPayload),{freshPlanRegistration:{...registration,reviewerId:scope.tenantId}}],
    [issue(freshPayload),{freshPlanRegistration:{...registration,planSha256:exactJpgReuse.planSha256}}],
    [issue(freshPayload),{freshPlanRegistration:{...registration,expiresAt:new Date(freshNow).toISOString()}}],
    [issue(freshPayload),{freshPlanRegistration:{...registration,expiresAt:new Date(freshNow+86400000).toISOString()}}],
    [issue({...freshPayload,issuedAt:new Date(freshNow-2000).toISOString()}),{}],
    [issue({...freshPayload,expiresAt:new Date(freshNow+660000).toISOString()}),{}],
  ]) assert.equal(await verifyPausedJpgCreativeApproval(raw,{...context,...changes}),null);
  assert.equal(reads,0);
  assert.equal(await verifyPausedJpgCreativeApproval(issue(freshPayload),context),null);
  assert.equal(reads,1,'valid fresh receipt reaches media check but cannot pass without matching bytes');
});
test('fresh exact-plan registration verifies the unchanged real JPG pair only',{skip:!dir},async()=>{
  const {ctx,issue}=base();
  const freshNow=Date.parse('2026-12-13T00:00:00Z');
  const registration={...scope,planSha256:'c'.repeat(64),
    registeredAt:new Date(freshNow-1000).toISOString(),expiresAt:new Date(freshNow+600000).toISOString()};
  const source=await readFile(join(dir,'BROS_SELL_Saya_Fikir_Dulu_Draf_v01.jpg'));
  const rendition=await readFile(join(dir,'meta-readback-52180a6b.jpg'));
  const result=await verifyPausedJpgCreativeApproval(issue({...payload,planSha256:registration.planSha256,
    issuedAt:new Date(freshNow).toISOString(),expiresAt:new Date(freshNow+60000).toISOString()}),
    {...ctx,planSha256:registration.planSha256,now:()=>freshNow,freshPlanRegistration:registration,
      readExactRendition:async()=>({source,rendition})});
  assert.equal(result?.planSha256,registration.planSha256);
  assert.equal(result?.creationAuthorized,false);
  assert.equal(result?.activationAuthorized,false);
  assert.equal(result?.spendAuthorized,false);
});

test('hosted eligibility admission rejects missing registration, review key reuse, wrong owner and stale signatures before Meta reads',async()=>{
  const {ctx,issue}=base(),review=generateKeyPairSync('ed25519');
  const stamp=Date.parse('2026-12-13T00:00:00Z');
  const registration={...scope,planSha256:'c'.repeat(64),
    registeredAt:new Date(stamp-1000).toISOString(),expiresAt:new Date(stamp+600000).toISOString()};
  const freshPayload={...payload,planSha256:registration.planSha256,
    issuedAt:new Date(stamp).toISOString(),expiresAt:new Date(stamp+60000).toISOString()};
  const env={VERCEL_ENV:'preview',BROS_DEMAND_JPG_FRESH_PLAN_REGISTRATION:JSON.stringify(registration),
    BROS_DEMAND_JPG_ELIGIBILITY_PUBLIC_KEY:ctx.creativeApprovalPublicKey,
    BROS_DEMAND_JPG_ELIGIBILITY_RECEIPT:issue(freshPayload)};
  const owner={tenantId:scope.tenantId,principalId:scope.reviewerId};
  const plan={status:'PAUSED',accountId:ctx.accountId,imageHash:ctx.imageHash,planSha256:registration.planSha256};
  let reads=0;
  const deps={environment:env,enabled:()=>true,now:()=>stamp,reviewOwnerKey:()=>review.publicKey,
    authorizeBoth:async()=>owner,readJpg:async()=>{reads++;return Buffer.from('wrong JPEG');}};
  const run=(changes={})=>createHostedJpgEligibilityVerifier({...deps,...changes})(owner,plan,ctx.host,'fixture',async()=>{});
  assert.equal(await run({environment:{...env,BROS_DEMAND_JPG_FRESH_PLAN_REGISTRATION:undefined}}),null);
  assert.equal(await run({environment:{...env,VERCEL_ENV:'production'}}),null);
  assert.equal(await run({environment:{...env,BROS_DEMAND_JPG_ELIGIBILITY_PUBLIC_KEY:review.publicKey.export({type:'spki',format:'pem'})}}),null);
  assert.equal(await run({environment:{...env,BROS_DEMAND_JPG_ELIGIBILITY_RECEIPT:issue()}}),null);
  assert.equal(await run({authorizeBoth:async()=>({...owner,principalId:scope.tenantId})}),null);
  assert.equal(await run({now:()=>stamp+60000}),null);
  assert.equal(reads,0);
  assert.equal(await run(),null);assert.equal(reads,1);
});

import {issuePausedJpgEligibilityReceipt,eligibilityConfirmationPurpose} from '../lib/demand/paused-jpg-eligibility-issuer.ts';
import {registeredJpgReviewDraft} from '../lib/demand/registered-jpg-review-draft.ts';
import {preparePausedCampaignPlan} from '../lib/demand/meta-paused-campaign-plan.ts';
function issuerInputs(){
  const at=Date.parse('2026-12-13T00:00:00Z'),approval=generateKeyPairSync('ed25519'),review=generateKeyPairSync('ed25519');
  const draft={...registeredJpgReviewDraft,startTime:'2026-12-14T02:00:00.000Z'};
  const plan=preparePausedCampaignPlan({tenantId:scope.tenantId,principalId:scope.reviewerId},draft,14000,at);
  const registration={...scope,planSha256:plan.planSha256,registeredAt:new Date(at-1000).toISOString(),expiresAt:new Date(at+600000).toISOString()};
  return {scope,registration,draft,confirmation:{purpose:eligibilityConfirmationPurpose,planSha256:plan.planSha256,
    checks:[...jpgReuseChecks],confirmedAt:new Date(at).toISOString()},privateKey:approval.privateKey,
    approvalPublicKey:approval.publicKey.export({type:'spki',format:'pem'}),reviewPublicKey:review.publicKey.export({type:'spki',format:'pem'}),
    source:Buffer.from('not the original'),rendition:Buffer.from('not the rendition'),now:()=>at};
}
test('offline issuer denies unconfirmed or mismatched inputs, keys, and bytes',async()=>{
  const good=issuerInputs();
  for(const change of [{},{confirmation:undefined},{confirmation:{...good.confirmation,checks:[]}},
    {confirmation:{...good.confirmation,purpose:'DEMAND_JPG_PREVIEW_REVIEW_ONLY'}},
    {confirmation:{...good.confirmation,planSha256:'b'.repeat(64)}},
    {draft:{...good.draft,headline:'Changed headline'}},
    {registration:{...good.registration,expiresAt:good.confirmation.confirmedAt}},
    {registration:{...good.registration,planSha256:exactJpgReuse.planSha256}},
    {reviewPublicKey:good.approvalPublicKey},{privateKey:generateKeyPairSync('ed25519').privateKey}])
    assert.equal(await issuePausedJpgEligibilityReceipt({...good,...change}),null);
});
test('independent original and rendition files produce an eligibility-only receipt, then the verifier accepts it',{skip:!dir},async()=>{
  const good={...issuerInputs(),source:await readFile(join(dir,'BROS_SELL_Saya_Fikir_Dulu_Draf_v01.jpg')),
    rendition:await readFile(join(dir,'meta-readback-52180a6b.jpg'))};
  const result=await issuePausedJpgEligibilityReceipt(good);
  assert.equal(result?.planSha256,good.registration.planSha256);
  assert.equal(result?.creationAuthorized,false);assert.equal(result?.activationAuthorized,false);assert.equal(result?.spendAuthorized,false);
  const proof=await verifyPausedJpgCreativeApproval(result.receipt,{environment:'preview',host:exactJpgReuse.previewHost,
    scope,planSha256:good.registration.planSha256,accountId:exactJpgReuse.accountId,imageHash:exactJpgReuse.imageHash,
    freshPlanRegistration:good.registration,creativeApprovalPublicKey:good.approvalPublicKey,now:good.now,
    readExactRendition:async()=>({source:good.source,rendition:good.rendition})});
  assert.equal(proof?.state,'PAUSED_JPG_CREATIVE_ELIGIBILITY_VERIFIED');
  assert.equal(await issuePausedJpgEligibilityReceipt({...good,confirmation:{...good.confirmation,checks:[]}}),null);
  assert.equal(await issuePausedJpgEligibilityReceipt({...good,reviewPublicKey:good.approvalPublicKey}),null);
  assert.equal(await issuePausedJpgEligibilityReceipt({...good,draft:{...good.draft,headline:'Changed headline'}}),null);
});
