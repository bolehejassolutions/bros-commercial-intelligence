import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getContentGeminiPublicScope,prepareContentPublicDispatch} from '../../lib/content/neon-content-public-dispatch.ts';
import {isPublicSellFollowup,publicSellFollowupV1} from '../../lib/content/neon-content-public-preset.ts';
const actor='d90693e9-f9ae-4e69-bfc4-f59a97dba315';
const conditions={
 VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'test/content-gemini-preview-20261207',
 CONTENT_DEV_API_ENABLED:'true',CONTENT_DEV_JOB_HISTORY_ENABLED:'true',
 CONTENT_DEV_JOB_SUBMISSION_ENABLED:'true',CONTENT_DEV_PUBLIC_AUTO_ENABLED:'true',
 CONTENT_HOSTED_DEV_WORKER_ENABLED:'true',CONTENT_HOSTED_DEV_GEMINI_PUBLIC_ONLY:'true',
 CONTENT_PRIVATE_SUPABASE_AUTH:'true',CONTENT_PRIVATE_SUPABASE_EMAIL:'bolehejassolutions@gmail.com',
 CONTENT_PRIVATE_NEON_PRINCIPAL_ID:actor,
};
test('public automation gate requires the exact Preview, owner and flags',()=>{
 const scope=getContentGeminiPublicScope(conditions);
 assert.equal(scope.principalId,actor);
 for(const key of Object.keys(conditions))assert.equal(getContentGeminiPublicScope({...conditions,[key]:'wrong'}),null,key);
});
test('dispatch only queues newly queued canonical work after the response',async()=>{
 const receipts=[];const callbacks=[];
 const run=prepareContentPublicDispatch(getContentGeminiPublicScope(conditions),async id=>receipts.push(id));
 const id='b78a7540-9dd7-4ee5-bbc2-cc9ed05436b8';
 const receipt={id,status:'queued',attempts:0};
 const schedule=fn=>callbacks.push(fn);
 run('foreign',receipt,schedule);
 run(actor,{...receipt,status:'completed'},schedule);
 run(actor,{...receipt,status:'failed',attempts:1},schedule);
 run(actor,{...receipt,id:'invalid'},schedule);
 assert.equal(callbacks.length,0);
 run(actor,receipt,schedule);
 assert.equal(callbacks.length,1);
 assert.equal(receipts.length,0);
 await callbacks[0]();
 assert.deepEqual(receipts,[id]);
});
test('public preset becomes unavailable if any form field changes',()=>{
 const brief=structuredClone(publicSellFollowupV1.brief);
 assert.equal(isPublicSellFollowup({...brief, status:'draft'}),true);
 for (const field of Object.keys(brief))
  assert.equal(isPublicSellFollowup({...brief,[field]:undefined}),false);
 assert.equal(isPublicSellFollowup({...brief,platforms:['instagram','facebook']}),false);
});
