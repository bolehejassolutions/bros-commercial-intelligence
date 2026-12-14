import assert from 'node:assert/strict';
import test from 'node:test';
import {createPausedCampaignHttpHandler} from '../lib/demand/meta-paused-campaign-http.ts';
import {exactJpgReuse} from '../lib/portfolio/content-jpg-reuse-review-contract.ts';
import {registeredJpgReviewDraft,registeredJpgDraftAvailable} from '../lib/demand/registered-jpg-review-draft.ts';
import {preparePausedCampaignPlan} from '../lib/demand/meta-paused-campaign-plan.ts';
const now=Date.parse('2026-12-10T23:00:00Z');
const expiry=Date.parse(exactJpgReuse.expiresAt);
const scope={tenantId:'11111111-1111-4111-8111-111111111111',principalId:'22222222-2222-4222-8222-222222222222',product:'demand'};
const host=exactJpgReuse.previewHost;
const action={action:'load_registered_jpg_review_draft'};
function setup({owner=scope,time=now,enabled=true}={}){
  let calls=0;
  const handler=createPausedCampaignHttpHandler({enabled:()=>true,registeredRenditionReview:enabled,now:()=>time,
    authorize:async()=>scope,authorizeJpgReview:async()=>owner,service:()=>{calls++;throw Error('No provider or journal allowed');}});
  return {calls:()=>calls,perform:(data=action,destination=host)=>handler(new Request('https://'+destination+'/api/internal/demand-meta-campaigns',{
    method:'POST',headers:{Origin:'https://'+destination,'Content-Type':'application/json',Authorization:'Bearer a.b.c'},body:JSON.stringify(data),
  }))};
}
test('the base review draft retains original copy, dates, image, and no action authority',()=>{
  const p=preparePausedCampaignPlan(scope,registeredJpgReviewDraft,14000,now);
  assert.match(p.primaryText,/\u201cSaya fikir dulu\.\u201d/);
  assert.equal(p.startTime,'2026-12-12T02:00:00.000Z');
  assert.equal(p.endTime,'2026-12-19T02:00:00.000Z');
  assert.equal(p.imageHash,exactJpgReuse.imageHash);
  assert.equal(p.budgetMinor,14000);
  assert.equal(p.status,'PAUSED');
  assert.equal(registeredJpgDraftAvailable(expiry-1),true);
  assert.equal(registeredJpgDraftAvailable(expiry),false);
});
test('wrong scope, caller overrides, different host, and expiry cannot load the draft or touch integrations',async()=>{
  const run=setup();
  assert.equal((await run.perform()).status,409); // Synthetic scope cannot match the real pinned digest.
  assert.equal((await run.perform({...action,draft:{}})).status,400);
  assert.equal((await run.perform(action,'example.test')).status,400);
  const wrong=setup({owner:{...scope,principalId:'other'}});
  assert.equal((await wrong.perform()).status,403);
  const closed=setup({time:expiry});
  const expired=await closed.perform();
  assert.equal(expired.status,409);
  assert.equal((await expired.json()).code,'JPG_REVIEW_DRAFT_EXPIRED');
  const off=setup({enabled:false});
  assert.equal((await off.perform()).status,400);
  assert.equal(run.calls()+wrong.calls()+closed.calls()+off.calls(),0);
});
test('fresh eligibility route is read-only, exact-host, and cannot accept client authority',async()=>{
  const stamp=Date.parse('2026-12-13T00:00:00Z');
  const draft={...registeredJpgReviewDraft,startTime:'2026-12-14T02:00:00.000Z'};
  let checks=0;
  const handler=createPausedCampaignHttpHandler({enabled:()=>true,providerActionsEnabled:()=>false,now:()=>stamp,
    authorize:async()=>scope,service:()=>{throw Error('no provider actions');},
    verifyJpgEligibility:async(s,p,h)=>{checks++;assert.equal(s.principalId,scope.principalId);assert.equal(h,host);
      return {state:'PAUSED_JPG_CREATIVE_ELIGIBILITY_VERIFIED',planSha256:p.planSha256,imageHash:p.imageHash,
        expiresAt:'2026-12-13T00:30:00.000Z',creationAuthorized:false,activationAuthorized:false,spendAuthorized:false};}});
  const send=(data,destination=host)=>handler(new Request('https://'+destination+'/api/internal/demand-meta-campaigns',{
    method:'POST',headers:{Origin:'https://'+destination,'Content-Type':'application/json',Authorization:'Bearer a.b.c'},body:JSON.stringify(data)}));
  const payload={action:'verify_paused_jpg_eligibility',draft};
  assert.equal((await send({...payload,receipt:'caller supplied'})).status,400);
  assert.equal((await send(payload,'example.test')).status,400);
  assert.equal((await send({...payload,draft:{...draft,imageHash:'a'.repeat(32)}})).status,409);
  assert.equal(checks,0);
  const accepted=await send(payload);assert.equal(accepted.status,200);
  assert.equal((await accepted.json()).creationAuthorized,false);assert.equal(checks,1);
});
