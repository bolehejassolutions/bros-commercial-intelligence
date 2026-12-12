import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inspectIccOnlyRendition, recoverPinnedIccOriginal, renditionReviewBytes, verifyMetaRenditionReview } from "../lib/demand/meta-rendition-review.ts";
const key = generateKeyPairSync("ed25519"), pem = key.publicKey.export({type:"spki",format:"pem"});
const stamp = Date.parse("2026-12-10T20:20:00.000Z");
const binding = {tenantId:"fixture-tenant",accountId:"act_123",planSha256:"1".repeat(64),
  assetId:"fixture-asset",creativeVersion:"fixture-version",uploadApprovalRef:"fixture-upload-only",
  imageHash:"d".repeat(32),sourceSha256:"a".repeat(64),renditionSha256:"b".repeat(64),
  expiresAt:"2026-12-10T21:20:00.000Z"};
const receipt = (p=binding,k=key.privateKey) => JSON.stringify({payload:p,signature:sign(null,renditionReviewBytes(p),k).toString("base64url")});
const {expiresAt,...expected}=binding;
const isValid = (r=receipt(), scope=expected, pub=pem, now=stamp) => verifyMetaRenditionReview(r,pub,scope,now);
test("separate signature validates only for review, with all action flags false",()=>{
  const observation=isValid();
  assert.equal(observation?.state,"META_RENDITION_REVIEW_ONLY");
  for(const operation of ["creationAuthorized","activationAuthorized","spendAuthorized"]) assert.equal(observation[operation],false);
  assert.equal(observation.sourceSha256,expected.sourceSha256);
  assert.equal(observation.renditionSha256,expected.renditionSha256);
});
for(const field of Object.keys(expected)) test("wrong " + field + " is rejected even with a genuine signature",()=>{
  assert.equal(isValid(receipt(),{...expected,[field]:"9".repeat(expected[field].length)}),null);
});
test("wrong signer, changed signature, expired, overlong and unknown permission fields fail closed",()=>{
  const other=generateKeyPairSync("ed25519");
  assert.equal(isValid(receipt(binding,other.privateKey)),null);
  assert.equal(isValid(receipt(),expected,pem,Date.parse(expiresAt)),null);
  assert.equal(isValid(receipt({...binding,expiresAt:"2026-12-11T21:20:00.000Z"})),null);
  assert.equal(isValid(receipt({...binding,creationAuthorized:true})),null);
  const tampered=JSON.parse(receipt());tampered.payload.expiresAt="2026-12-10T22:20:00.000Z";
  assert.equal(isValid(JSON.stringify(tampered)),null);
  assert.equal(isValid("x".repeat(4097)),null);
  assert.equal(verifyMetaRenditionReview(receipt(),undefined,expected,stamp),null);
});
const real=process.env.BROS_DEMAND_RENDITION_QA_DIR;
test("exact local BROS SELL pair: only the ICC segment differs; altered picture and metadata fail", {skip:!real}, ()=>{
  const source=readFileSync(join(real,"BROS_SELL_Saya_Fikir_Dulu_Draf_v01.jpg"));
  const rendition=readFileSync(join(real,"meta-readback-52180a6b.jpg"));
  const proof=inspectIccOnlyRendition(source,rendition);
  assert.deepEqual(proof,{sourceSha256:"c29639cc9f8b0168bf46c5746ae268420c682810cacb6634050830981f63bae6",
    renditionSha256:"dc3eb53c7e177c9cf35727bd0aae81ac142919c9a4e1b3686bc5f691eac730fb",addedIccBytes:474});
  assert.deepEqual(recoverPinnedIccOriginal(rendition,proof.sourceSha256,proof.renditionSha256),source);
  assert.equal(recoverPinnedIccOriginal(rendition,"a".repeat(64),proof.renditionSha256),null);
  assert.equal(recoverPinnedIccOriginal(rendition,proof.sourceSha256,"a".repeat(64)),null);
  const variant=Buffer.from(rendition); variant[variant.length-128]^=1;
  assert.equal(inspectIccOnlyRendition(source,variant),null);
  const bad=Buffer.from(rendition);bad[bad.indexOf("ICC_PROFILE\0")+13]=2;
  assert.equal(inspectIccOnlyRendition(source,bad),null);
  assert.equal(inspectIccOnlyRendition(rendition,source),null);
  assert.equal(inspectIccOnlyRendition(source,rendition.subarray(0,-1)),null);
  assert.equal(inspectIccOnlyRendition(source,source),null);
});
