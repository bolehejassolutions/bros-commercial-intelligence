import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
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

/** One constant grayscale pixel, independently constructed for offline QA. */
function syntheticJpeg() {
  const marker = (kind, bytes) => Buffer.concat([
    Buffer.from([0xff,kind,(bytes.length + 2) >>> 8,(bytes.length + 2) & 0xff]), bytes,
  ]);
  const huffman = kind => Buffer.from([kind,1,...Array(15).fill(0),0]);
  const source = Buffer.concat([
    Buffer.from([0xff,0xd8]),
    marker(0xdb,Buffer.from([0,...Array(64).fill(1)])),
    marker(0xc0,Buffer.from([8,0,1,0,1,1,1,0x11,0])),
    marker(0xc4,Buffer.concat([huffman(0),huffman(0x10)])),
    marker(0xda,Buffer.from([1,1,0,0,63,0])),
    Buffer.from([0x3f,0xff,0xd9]),
  ]);
  // This profile has the structural fields the inspector checks. It is
  // deliberately not a Meta artifact or a color-profile conformance test.
  const profile = Buffer.alloc(132);
  profile.writeUInt32BE(profile.length,0);
  profile.write("acsp",36,"ascii");
  const icc = marker(0xe2,Buffer.concat([Buffer.from("ICC_PROFILE\0","ascii"),Buffer.from([1,1]),profile]));
  const tagged = (...segments) => Buffer.concat([source.subarray(0,2),...segments,source.subarray(2)]);
  return {source,icc,tagged,marker};
}
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
test("synthetic JPEG recovers byte-for-byte only with both pinned digests",()=>{
  const {source,icc,tagged} = syntheticJpeg(), rendition = tagged(icc);
  const sourceSha256=digest(source),renditionSha256=digest(rendition);
  assert.deepEqual(inspectIccOnlyRendition(source,rendition),{sourceSha256,renditionSha256,addedIccBytes:icc.length});
  assert.deepEqual(recoverPinnedIccOriginal(rendition,sourceSha256,renditionSha256),source);
  assert.equal(recoverPinnedIccOriginal(rendition,digest(Buffer.from("another original")),renditionSha256),null);
  assert.equal(recoverPinnedIccOriginal(rendition,sourceSha256,digest(Buffer.from("another rendition"))),null);
});
test("synthetic JPEG rejects non-ICC differences and ambiguous or malformed ICC",()=>{
  const {source,icc,tagged,marker} = syntheticJpeg(), sourceSha256 = digest(source);
  const changedScan=tagged(icc); changedScan[changedScan.length-3]^=1;
  const multipart=Buffer.from(icc); multipart[17]=2;
  const badSize=Buffer.from(icc); badSize.writeUInt32BE(131,18);
  const badSignature=Buffer.from(icc); badSignature.write("xxxx",54,"ascii");
  const variants = [
    changedScan,tagged(icc,marker(0xe1,Buffer.from("synthetic metadata"))),tagged(icc,icc),
    tagged(multipart),tagged(badSize),tagged(badSignature),tagged(icc).subarray(0,-1),source,
  ];
  for (const bytes of variants) {
    assert.equal(inspectIccOnlyRendition(source,bytes),null);
    assert.equal(recoverPinnedIccOriginal(bytes,sourceSha256,digest(bytes)),null);
  }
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
