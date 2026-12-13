import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {contentGeminiPilotTenant as tenant} from '../../lib/content/neon-content-hosted-gemini-pilot.mjs';
import {publicSellFollowupV1,createHostedPublicGeminiPlanner as create} from '../../lib/content/neon-content-hosted-public-gemini.mjs';

const {brief}=publicSellFollowupV1;
const env={CONTENT_HOSTED_DEV_WORKER_ENABLED:'true',CONTENT_HOSTED_DEV_GEMINI_PUBLIC_ONLY:'true',
 CONTENT_HOSTED_DEV_GEMINI_FREE_TIER_API_KEY:'AQ.only_local_fixture_never_network'};
const sample=JSON.parse(await readFile(new URL('../browser/fixtures/gemini-free-synthetic.json',import.meta.url),'utf8'));
const wrap=output=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(output)}]}}]}));

test('public-only mode still requires Preview activation, owner scope and credential',()=>{
 const noTransport=async()=>assert.fail('unexpected provider call');
 for(const override of [{VERCEL_ENV:'production'},{CONTENT_HOSTED_DEV_WORKER_ENABLED:'false'},
  {CONTENT_HOSTED_DEV_GEMINI_PUBLIC_ONLY:''},{CONTENT_HOSTED_DEV_GEMINI_FREE_TIER_API_KEY:''}])
  assert.throws(()=>create({...env,...override},tenant,noTransport));
 assert.throws(()=>create(env,'c16e50c2-4cd0-4578-bd76-4c2c5b494b3b',noTransport),/disabled/);
});

test('rejects any edited or augmented brief and any user visual selection before provider contact',async()=>{
 let calls=0;
 const prepare=create(env,tenant,async()=>{calls++;assert.fail('provider called');});
 for(const field of ['product_service','description','audience','problem','objective']){
  await assert.rejects(()=>prepare({...brief,[field]:brief[field]+' INTERNAL_ONLY'},{}),/unchanged public preset/);
 }
 await assert.rejects(()=>prepare({...brief,notes:'INTERNAL_ONLY'},{}),/unchanged public preset/);
 await assert.rejects(()=>prepare({...brief,platforms:['facebook']},{}),/unchanged public preset/);
 await assert.rejects(()=>prepare({...brief,duration_days:2},{}),/unchanged public preset/);
 await assert.rejects(()=>prepare(brief,{},{presetId:'private-custom',aspectRatio:'9:16'}),/unchanged public preset/);
 assert.equal(calls,0);
});

test('both Gemini requests use only fixed public source and never serialize private workspace data',async()=>{
 const calls=[];
 const prepare=create(env,tenant,async (url,options)=>{
  assert.equal(new URL(url).hostname,'generativelanguage.googleapis.com');
  assert.ok(!options.body.includes(tenant));
  const prompt=JSON.parse(options.body).contents[0].parts[0].text;
  assert.match(prompt,/BROS SELL/);
  assert.match(prompt,/Pelanggan senyap selepas diberi harga/);
  assert.doesNotMatch(prompt,/INTERNAL_ONLY|fakecustomer@example.com/);
  calls.push(prompt);
  return wrap(calls.length===1?sample.output:sample.qc);
 });
 const dna={brand_name:'INTERNAL_ONLY',contacts:['fakecustomer@example.com'],
   toJSON(){assert.fail('private workspace data must not be serialized');}};
 const result=await prepare(structuredClone(brief),dna);
 assert.equal(calls.length,2);
 assert.equal(result.review.pass,true);
});

test('rate limit stops without fallback or further request',async()=>{
 let calls=0;
 const prepare=create(env,tenant,async()=>{calls++;return new Response('',{status:429});});
 await assert.rejects(()=>prepare(brief,{}),/Campaign generation failed/);
 assert.equal(calls,1);
});
