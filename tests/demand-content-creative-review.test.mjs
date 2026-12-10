import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { createDemandContentCreativeReader, demandContentReusePublicKey } from "../lib/demand/content-creative-reader.ts";
import { snapshotDemandCreativeRecord } from "../lib/demand/creative-intake.ts";
import { createDemandCreativeReview, createScopedCreativeAdmission } from "../lib/demand/creative-review.ts";
import { createPausedCampaignHttpHandler } from "../lib/demand/meta-paused-campaign-http.ts";
import { preparePausedCampaignPlan } from "../lib/demand/meta-paused-campaign-plan.ts";

import {createPausedCreativeProofVerifier,pausedCreativeBindingBytes} from "../lib/demand/paused-creative-proof.ts";

const scope = { tenantId: "11111111-1111-4111-8111-111111111111", principalId: "22222222-2222-4222-8222-222222222222" };
const now = Date.parse("2026-11-13T00:00:00Z");
const jwt = "synthetic.jwt.token";
const assetId = "asset:original:001", creativeVersion = "version:001";
const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==", "base64");
const mediaSha256 = createHash("sha256").update(bytes).digest("hex");
const creative = snapshotDemandCreativeRecord(scope.tenantId, {
  ...{ tenantId: scope.tenantId, assetId, creativeVersion },
  brandInstanceId: "brand:bros_sell", presetId: "preset:natural_my_ugc", presetVersion: "preset:v1",
  sha256: mediaSha256, bytes: bytes.length, mime: "image/png", mediaQa: "PASSED", editorialQa: "APPROVED",
  status: "APPROVED", logoEvidence: "OFFICIAL_APPROVED", claimsEvidence: "NO_CLAIMS",
  aiDisclosure: "REVIEWED", approvalEvidenceId: "approval:editorial:001",
});
const draft = { name: "Creative review", budgetMinor: 10000, durationDays: 7,
  startTime: "2026-11-13T02:00:00.000Z", landingUrl: "https://bros.bolehejas.com/",
  primaryText: "Review only", headline: "Exact original", description: "", imageHash: "a".repeat(32) };
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const wrongPrivateKey = generateKeyPairSync("ed25519").privateKey;
const key = demandContentReusePublicKey(publicKey.export({ type: "spki", format: "pem" }));

function fixture({ patchPayload, mutateBytes, signer = privateKey, revoke = false, enabled = true, configured = true } = {}) {
  const calls = [], challenges = [];
  let both = 0;
  const transport = async (request) => {
    const url = new URL(request.url);
    const view = url.searchParams.get("view");
    calls.push(view);
    assert.equal(url.origin, "https://content-creative-reuse.internal");
    assert.equal(url.pathname, "/api/internal/neon-content-creative-reuse");
    assert.equal(url.searchParams.get("assetId"), assetId);
    assert.equal(url.searchParams.get("creativeVersion"), creativeVersion);
    assert.equal(request.method, "GET"); assert.equal(request.redirect, "error");
    assert.equal(request.cache, "no-store"); assert.equal(request.headers.get("authorization"), "Bearer " + jwt);
    if (view === "original") return new Response(mutateBytes?.(bytes) ?? bytes, { headers: { "Content-Type": "image/png" } });
    const challenge = url.searchParams.get("challenge");
    assert.match(challenge, /^[0-9a-f]{48}$/);
    challenges.push(challenge);
    const payload = {
      schemaVersion: 1, product: "demand", purpose: "CREATIVE_REVIEW", principalId: scope.principalId,
      challenge, issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + 45000).toISOString(),
      logoAssetVersionId: "logo:approved:001", creative,
      ...patchPayload?.(challenges.length, challenge),
    };
    const signature = sign(null, Buffer.from(JSON.stringify(["BROS_CONTENT_DEMAND_CREATIVE_REVIEW_V1", payload.schemaVersion,
      payload.product, payload.purpose, payload.principalId, payload.challenge, payload.issuedAt, payload.expiresAt,
      payload.logoAssetVersionId, payload.creative])), signer).toString("base64url");
    return Response.json({ payload, signature });
  };
  const deps = {
    authorizeBoth: async token => {
      assert.equal(token, jwt);
      if (++both === 3 && revoke) throw Error("revoked");
      return scope;
    },
    readerFor: (authorized, token) => createDemandContentCreativeReader(authorized, token, key, transport, () => now),
    maximumBudgetMinor: () => 14000, now: () => now,
  };
  const review=createDemandCreativeReview(deps);
  const handler = createPausedCampaignHttpHandler({
    enabled: () => enabled, authorize: async token => { assert.equal(token, jwt); return scope; },
    creativeReview: () => configured ? review : null,
    service: () => assert.fail("review must not instantiate the Meta execution service"),
  });
  return { handler, calls, challenges, admit:(scope,asset)=>createScopedCreativeAdmission(deps)(scope,jwt,asset) };
}

function request(patch = {}, headers = {}) {
  return new Request("https://demand.example/api/internal/demand-meta-campaigns", {
    method: "POST", headers: { Authorization: "Bearer " + jwt, Origin: "https://demand.example",
      "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ action: "review_creative", assetId, creativeVersion, draft, ...patch }),
  });
}

test("signed CONTENT readback admits exact bytes and binds the actual plan without any Meta call", async () => {
  assert.equal(key?.asymmetricKeyType, "ed25519");
  assert.equal(demandContentReusePublicKey("invalid"), null);
  const h = fixture();
  const response = await h.handler(request());
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /private.*no-store/);
  const receipt = await response.json();
  assert.equal(receipt.planSha256, preparePausedCampaignPlan(scope, draft, 14000, now).planSha256);
  assert.equal(receipt.mediaSha256, mediaSha256);
  assert.equal(receipt.approvalEvidenceId, creative.approvalEvidenceId);
  assert.equal(receipt.logoAssetVersionId, "logo:approved:001");
  assert.equal(receipt.metaUploadAllowed, false);
  assert.equal(receipt.campaignExecutionAllowed, false);
  assert.equal(receipt.state, "REVIEW_ONLY_NOT_AUTHORIZED");
  assert.deepEqual(h.calls, ["approval", "original", "approval"]);
  assert.equal(new Set(h.challenges).size, 2);
  const changed = await fixture().handler(request({ draft: { ...draft, headline: "Different plan" } }));
  const changedReceipt = await changed.json();
  assert.notEqual(changedReceipt.planSha256, receipt.planSha256);
  assert.notEqual(changedReceipt.reviewDigest, receipt.reviewDigest);
});

test("invalid, replayed, expired or revoked proofs release neither a receipt nor source details", async () => {
  for (const options of [
    { signer: wrongPrivateKey },
    { patchPayload: () => ({ product: "content", purpose: "DISPATCH" }) },
    { patchPayload: () => ({ expiresAt: new Date(now).toISOString() }) },
    { patchPayload: () => ({ principalId: scope.tenantId }) },
    { patchPayload: () => ({ creative: { ...creative, tenantId: scope.principalId } }) },
    { patchPayload: () => ({ creative: { ...creative, creativeVersion: "version:002" } }) },
    { patchPayload: () => ({ creative: { ...creative, editorialQa: "PENDING" } }) },
    { patchPayload: () => ({ logoAssetVersionId: null }) },
    { patchPayload: i => i === 2 ? { logoAssetVersionId: "logo:changed:001" } : {} },
    { patchPayload: () => ({ challenge: "f".repeat(48) }) },
    { mutateBytes: input => Buffer.concat([input, Buffer.from([1])]) },
    { mutateBytes: input => Buffer.from(input).map((value, i) => i === 20 ? value ^ 1 : value) },
    { revoke: true },
  ]) {
    const h = fixture(options);
    const response = await h.handler(request());
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "Creative review could not be verified.", code: "CONTENT_CREATIVE_REVIEW_UNVERIFIED" });
  }
});

test("review route rejects caller scope and unavailable configuration before accessing CONTENT", async () => {
  const h = fixture();
  assert.equal((await h.handler(request({ tenantId: scope.tenantId }))).status, 400);
  assert.equal((await h.handler(request({}, { "X-Principal-Id": scope.principalId }))).status, 400);
  assert.equal((await h.handler(request({}, { Authorization: "" }))).status, 401);
  assert.equal((await h.handler(request({ draft: { ...draft, imageHash: [draft.imageHash] } }))).status, 403);
  assert.deepEqual(h.calls, []);
  for (const [options, status] of [[{ enabled: false }, 404], [{ configured: false }, 503]]) {
    const unconfigured = fixture(options);
    assert.equal((await unconfigured.handler(request())).status, status);
    assert.deepEqual(unconfigured.calls, []);
  }
});

test("standalone write gate re-admits signed CONTENT and requires the independent exact Meta binding", async () => {
  const plan = preparePausedCampaignPlan(scope, draft, 14000, now);
  const { admit, calls } = fixture();
  const payload = {tenantId:scope.tenantId, accountId:plan.accountId, planSha256:plan.planSha256,
    imageHash:plan.imageHash, assetId, creativeVersion, mediaSha256,
    approvalEvidenceId:creative.approvalEvidenceId, expiresAt:new Date(now+60000).toISOString()};
  const publicKeyPem=publicKey.export({type:"spki",format:"pem"});
  function receipt(p, signer=privateKey) {
    return JSON.stringify({payload:p,signature:sign(null,pausedCreativeBindingBytes(p),signer).toString("base64url")});
  }
  const make=(value,fn=admit,clock=()=>now)=>createPausedCreativeProofVerifier({
    approval:()=>({receipt:value,publicKey:publicKeyPem}),now:clock,admit:fn,
  });
  const proof=await make(receipt(payload))(scope,plan);
  assert.equal(proof?.intake.mediaSha256,mediaSha256);
  assert.equal(proof?.planSha256,plan.planSha256);
  assert.deepEqual(calls,["approval","original","approval"]);
  for (const value of [undefined,receipt(payload,wrongPrivateKey),
    receipt({...payload,imageHash:"b".repeat(32)}),
    receipt({...payload,accountId:"act_1234567890"}),
    receipt({...payload,tenantId:scope.principalId}),
    receipt({...payload,expiresAt:new Date(now).toISOString()}),
    receipt({...payload,expiresAt:new Date(now+86400001).toISOString()}),
    JSON.stringify({payload,signature:"tampered"})]) {
    assert.equal(await make(value,async()=>assert.fail("invalid proof must not read CONTENT"))(scope,plan),null);
  }
  const changed=preparePausedCampaignPlan(scope,{...draft,primaryText:"The approved copy was changed"},14000,now);
  assert.equal(await make(receipt(payload),async()=>assert.fail("changed plan must stop before CONTENT"))(scope,changed),null);
  assert.equal(await make(receipt({...payload,mediaSha256:"2".repeat(64)}))(scope,plan),null);
  assert.equal(await make(receipt({...payload,approvalEvidenceId:"approval:unknown:001"}))(scope,plan),null);
  assert.equal(await make(receipt(payload),fixture({revoke:true}).admit)(scope,plan),null);
  let checked=0;
  assert.equal(await make(receipt(payload),admit,()=>checked++===0?now:now+60000)(scope,plan),null);
});
test("standalone image comparison runs only after signed original review and cannot authorize actions",async()=>{
  const candidate=fixture();
  const signIn=async()=>scope;
  let comparisons=0;
  for(const approved of [false,true]){
    const handler=createPausedCampaignHttpHandler({
      enabled:()=>true, authorize:signIn, verifyReviewedMetaImage:true,
      creativeReview:()=>async(...args)=>{
        if(!approved) throw Error("not approved");
        const verified=await candidate.handler(request({draft:args[2]}));
        assert.equal(verified.status,200);
        return verified.json();
      },
      service:()=>({matchReviewedImage:async (image,sha)=>{
        comparisons++;
        assert.equal(image,draft.imageHash);assert.equal(sha,mediaSha256);
        return "EXACT_BYTES";
      }}),
    });
    const result=await handler(request());
    assert.equal(result.status,approved?200:403);
    if(approved){const review=await result.json();assert.equal(review.metaImageMatch,"EXACT_BYTES");
      assert.equal(review.metaUploadAllowed,false);assert.equal(review.campaignExecutionAllowed,false);}
  }
  assert.equal(comparisons,1);
});
test("owner-approved archived B check is exact, review only, and expires",async()=>{
  let comparisons=0, clock=now;
  const handler=createPausedCampaignHttpHandler({
    enabled:()=>true,authorize:async()=>scope,now:()=>clock,
    registeredImageReview:{imageHash:draft.imageHash,referenceSha256:mediaSha256,expiresAt:now+1000},
    service:()=>({matchReviewedImage:async (i,s)=>{
      comparisons++;assert.equal(i,draft.imageHash);assert.equal(s,mediaSha256);return "EXACT_BYTES";
    }}),
  });
  const send=(body)=>new Request("https://demand.example/api/internal/demand-meta-campaigns",{method:"POST",headers:{
    Authorization:"Bearer "+jwt,Origin:"https://demand.example","Content-Type":"application/json"},body:JSON.stringify(body)});
  const action="review_registered_creative_b";
  assert.equal((await handler(send({action,imageHash:"b".repeat(32)}))).status,400);
  const sample=await handler(send({action}));assert.equal(sample.status,200);
  assert.deepEqual(await sample.json(),{source:"BROS_DEMAND_ARCHIVED_B_REFERENCE",metaImageMatch:"EXACT_BYTES",
    contentApprovalVerified:false,metaUploadAllowed:false,campaignExecutionAllowed:false});
  clock=now+1000;assert.equal((await handler(send({action}))).status,404);
  assert.equal(comparisons,1);
});
