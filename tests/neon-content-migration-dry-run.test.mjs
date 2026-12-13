import assert from 'node:assert/strict';
import test from 'node:test';
import {checkContentMigration as check} from '../lib/content/neon-content-migration-dry-run.mjs';
const specimen = () => ({
 mode:'synthetic-rehearsal',
 owners:[{id:'owner-a'},{id:'owner-b'}],
 workspaces:[{id:'work-a',ownerId:'owner-a'},{id:'work-b',ownerId:'owner-b'}],
 campaigns:[{id:'campaign-a',workspaceId:'work-a',ownerId:'owner-a'}],
 items:[{id:'item-a',campaignId:'campaign-a'}], scenes:[{id:'scene-a',itemId:'item-a'}],
 links:[{ownerId:'owner-a',principalId:'principal-a',tenantId:'tenant-a',product:'content',active:true,ownerBinding:'verified_provider_subject'},
        {ownerId:'owner-b',principalId:'principal-b',tenantId:'tenant-b',product:'content',active:true,ownerBinding:'verified_provider_subject'}],
 wallets:[{ownerId:'owner-a',balance:9},{ownerId:'owner-b',balance:0}],
 transactions:[
  {ownerId:'owner-a',eventId:'grant-a',idempotencyKey:'idem-1',type:'grant',amount:10},
  {ownerId:'owner-a',eventId:'reserve-a',idempotencyKey:'idem-2',type:'reserve',amount:-3},
  {ownerId:'owner-a',eventId:'consume-a',idempotencyKey:'idem-3',type:'consume',amount:0},
  {ownerId:'owner-a',eventId:'refund-a',idempotencyKey:'idem-4',type:'refund',amount:2}],
 jobs:[{id:'job-a',ownerId:'owner-a',campaignId:'campaign-a',status:'completed'}],
});
test('clean rehearsal is deterministic, read-only and contains counts only',()=>{
 const s=specimen(), before=structuredClone(s), v=check(s);
 assert.deepEqual(s,before); assert.deepEqual(v,check(s));
 assert.equal(v.verdict,'eligible_for_manual_review'); assert.equal(v.canWrite,false);
 assert.equal(v.canActivateCredits,false); assert.ok(!JSON.stringify(v).includes('owner-a'));
});
test('does not infer a starting balance to hide a mismatch',()=>{
 const s=specimen();s.wallets[0].balance=20;
 assert.equal(check(s).issues.wallet_ledger_mismatch,1);
 assert.equal(check(s).verdict,'hold');
});
test('requires active CONTENT binding and unique destination',()=>{
 const s=specimen();s.links[1]={...s.links[1],principalId:'principal-a',active:false,ownerBinding:'email_only'};
 const {issues}=check(s); assert.equal(issues.unverified_content_owner,1);
 assert.equal(issues.duplicate_destination_principal,1);
});
test('holds missing owner binding and wallet instead of inventing either',()=>{
 const s=specimen(); s.links.pop(); s.wallets.pop();
 assert.equal(check(s).issues.missing_owner_binding,1);
 assert.equal(check(s).issues.missing_wallet_snapshot,1);
});
test('rejects cross-owner campaign and orphan child rows',()=>{
 const s=specimen();s.campaigns[0].workspaceId='work-b';s.items[0].campaignId='no-parent';
 s.scenes[0].itemId='no-item';
 const {issues}=check(s);
 assert.equal(issues.campaign_owner_mismatch,1); assert.equal(issues.orphan_content_item,1); assert.equal(issues.orphan_scene,1);
});
test('flags an open job and duplicate ledger event before any migration',()=>{
 const s=specimen();s.jobs[0].status='queued';s.transactions.push({...s.transactions[0]});
 assert.equal(check(s).issues.job_needs_disposition,1);
 assert.equal(check(s).issues.invalid_or_duplicate_key,2);
});
test('zero-amount consumption is recorded; ambiguous credit amount is held',()=>{
 const s=specimen();s.transactions[2].amount=-1;
 assert.equal(check(s).issues.unknown_credit_semantics,1);
});
test('rejects non-synthetic or structurally incomplete input',()=>{
 assert.throws(()=>check({...specimen(),mode:'live'}),TypeError);
 assert.throws(()=>check({...specimen(),wallets:null}),TypeError);
});
