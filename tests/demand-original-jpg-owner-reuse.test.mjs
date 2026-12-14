import assert from 'node:assert/strict';
import test from 'node:test';
import {createPublicKey} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createContentReviewerKey} from '../lib/portfolio/content-review-signing.ts';
import {exactJpgReuse,jpgReuseBytes,jpgReuseChecks} from '../lib/portfolio/content-jpg-reuse-review-contract.ts';
import {signExactOriginalJpgReview} from '../lib/portfolio/content-jpg-reuse-review-signing.ts';
import {verifyExactOriginalJpgReview} from '../lib/portfolio/content-jpg-reuse-review-verifier.ts';
import {inspectIccOnlyRendition} from '../lib/demand/meta-rendition-review.ts';
const dir=process.env.BROS_DEMAND_RENDITION_QA_DIR;
const time=Date.parse('2026-12-10T22:00:00.000Z');
const scope={tenantId:'11111111-1111-4111-8111-111111111111',reviewerId:'22222222-2222-4222-8222-222222222222'};
async function rehearsal(){
  const key=await createContentReviewerKey();
  const original=await readFile(join(dir,'BROS_SELL_Saya_Fikir_Dulu_Draf_v01.jpg'));
  const meta=await readFile(join(dir,'meta-readback-52180a6b.jpg'));
  const actual=inspectIccOnlyRendition(original,meta);
  assert.deepEqual(actual,{sourceSha256:exactJpgReuse.sourceSha256,renditionSha256:exactJpgReuse.renditionSha256,addedIccBytes:474});
  const receipt=await signExactOriginalJpgReview(key,scope,original,jpgReuseChecks,time);
  return {key,receipt,original,input:{environment:'preview',host:exactJpgReuse.previewHost,scope,ownerKey:createPublicKey(key.publicKeyPem),now:time,renditionVerified:true}};
}
test('rehearses original v01 end to end using an ephemeral simulated owner key', {skip:!dir},async()=>{
  const f=await rehearsal();
  assert.equal(f.key.privateKey.extractable,false);
  const result=verifyExactOriginalJpgReview(JSON.stringify(f.receipt),f.input);
  assert.equal(result.status,'SIGNED_JPG_REVIEW_ONLY');
  for(const k of ['metaUploadAllowed','campaignExecutionAllowed','activationAuthorized','spendAuthorized'])assert.equal(result[k],false);
});
test('wrong bytes or missing human confirmation stop signature creation', {skip:!dir},async()=>{
  const f=await rehearsal();
  await assert.rejects(()=>signExactOriginalJpgReview(f.key,scope,f.original,jpgReuseChecks.slice(0,3),time),/INCOMPLETE/);
  f.original[f.original.length-10]^=1;
  await assert.rejects(()=>signExactOriginalJpgReview(f.key,scope,f.original,jpgReuseChecks,time),/BYTES_CHANGED/);
});
test('real signed receipt is rejected outside the exact authority, time and verified rendition', {skip:!dir},async()=>{
  const f=await rehearsal(), raw=JSON.stringify(f.receipt),other=await createContentReviewerKey();
  for(const changed of [{environment:'production'},{host:'unapproved.example'},{renditionVerified:false},
    {now:time+3600000},{now:time-1},{ownerKey:createPublicKey(other.publicKeyPem)},
    {scope:{...scope,reviewerId:'33333333-3333-4333-8333-333333333333'}},
    {scope:{...scope,tenantId:'44444444-4444-4444-8444-444444444444'}}]){
    assert.equal(verifyExactOriginalJpgReview(raw,{...f.input,...changed}),null);
  }
  for(const [field,value] of Object.entries({planSha256:'a'.repeat(64),sourceSha256:'b'.repeat(64),
    renditionSha256:'c'.repeat(64),imageHash:'d'.repeat(32),accountId:'act_1234',asset:'other',purpose:'CREATE_PAUSED'})){
    const payload={...f.receipt.payload,[field]:value};
    const sig=await crypto.subtle.sign('Ed25519',f.key.privateKey,jpgReuseBytes(f.receipt.keyId,payload));
    assert.equal(verifyExactOriginalJpgReview(JSON.stringify({...f.receipt,payload,signature:Buffer.from(sig).toString('base64url')}),f.input),null);
  }
  assert.equal(verifyExactOriginalJpgReview(JSON.stringify({...f.receipt,payload:{...f.receipt.payload,spendAuthorized:true}}),f.input),null);
});
