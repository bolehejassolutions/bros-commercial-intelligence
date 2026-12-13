import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {contentGeminiPilotTenant as tenant,contentGeminiPilotBrief as brief,contentGeminiPilotDNA as dna,createHostedContentGeminiPilot as create} from '../../lib/content/neon-content-hosted-gemini-pilot.mjs';

const env={CONTENT_HOSTED_DEV_WORKER_ENABLED:'true',CONTENT_HOSTED_DEV_GEMINI_PILOT:'true',CONTENT_HOSTED_DEV_GEMINI_FREE_TIER_API_KEY:'synthetic_test_key_only_1234567'};
const sample=JSON.parse(await readFile(new URL('../browser/fixtures/gemini-free-synthetic.json',import.meta.url),'utf8'));
const wrap=output=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(output)}]}}]}),{status:200});
const forbidden=async()=>{throw new Error('Unexpected network attempt');};
test('Gemini planner is disabled for production, another tenant and missing explicit enable',()=>{
 assert.throws(()=>create({...env,VERCEL_ENV:'production'},tenant,forbidden),/not enabled/);
 assert.throws(()=>create(env,'f0ce3524-a612-4e88-bfe1-e50b0e117d18',forbidden),/not enabled/);
 assert.throws(()=>create({...env,CONTENT_HOSTED_DEV_GEMINI_PILOT:'false'},tenant,forbidden),/not enabled/);
 assert.throws(()=>create({...env,CONTENT_HOSTED_DEV_GEMINI_FREE_TIER_API_KEY:''},tenant,forbidden),/credential/);
});
test('changed brief or DNA fails before any provider call',async()=>{
 let calls=0;const planner=create(env,tenant,async()=>{calls++;return wrap(sample.output);});
 await assert.rejects(()=>planner({...brief,audience:'Actual private customer'},dna),/pinned synthetic/);
 await assert.rejects(()=>planner(brief,{...dna,brand_name:'Live business profile'}),/pinned synthetic/);
 assert.equal(calls,0);
});
test('pinned synthetic brief requests structured fresh plan and QC exactly once each',async()=>{
 let calls=0;const planner=create(env,tenant,async(url,options)=>{
  assert.equal(new URL(url).hostname,'generativelanguage.googleapis.com');
  const request=JSON.parse(options.body);
  assert.equal(options.redirect,'error');assert.equal(request.generationConfig.responseMimeType,'application/json');
  assert.match(request.contents[0].parts[0].text,/Semak labuh kelim kain|Kedai Jahit Rekaan/);
  return wrap(calls++===0?sample.output:sample.qc);
 });
 const result=await planner(brief,dna);
 assert.equal(calls,2);assert.equal(result.review.pass,true);assert.equal(result.plan.scenes.length,1);
});
test('provider limit stops without retry or alternate model',async()=>{
 let calls=0;const planner=create(env,tenant,async()=>{calls++;return new Response('',{status:429});});
 await assert.rejects(()=>planner(brief,dna),/Campaign generation failed/);assert.equal(calls,1);
});

test('accepts the newer AQ credential while blocking injection characters', async ()=>{
 const credential='AQ.synthetic_test_key_only_123456789';
 let calls=0;const planner=create({...env,CONTENT_HOSTED_DEV_GEMINI_FREE_TIER_API_KEY:credential},tenant,async(_url,options)=>{
  assert.equal(options.headers['x-goog-api-key'],credential);
  return wrap(calls++===0?sample.output:sample.qc);
 });
 assert.equal((await planner(brief,dna)).review.pass,true);assert.equal(calls,2);
 assert.throws(()=>create({...env,CONTENT_HOSTED_DEV_GEMINI_FREE_TIER_API_KEY:credential+'\nother-header'},tenant,forbidden),/credential/);
});
