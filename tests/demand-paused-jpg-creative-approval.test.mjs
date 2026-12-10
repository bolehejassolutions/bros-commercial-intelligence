import assert from 'node:assert/strict';
import test from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {exactJpgReuse,pinnedJpgReuseScope,jpgReuseChecks} from '../lib/portfolio/content-jpg-reuse-review-contract.ts';
import {createContentReviewerKey} from '../lib/portfolio/content-review-signing.ts';
import {signExactOriginalJpgReview} from '../lib/portfolio/content-jpg-reuse-review-signing.ts';
import {verifyPausedJpgCreativeApproval,pausedJpgCreativeApprovalBytes} from '../lib/demand/paused-jpg-creative-approval.ts';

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