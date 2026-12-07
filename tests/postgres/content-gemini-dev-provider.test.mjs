import test from 'node:test';
import assert from 'node:assert/strict';
import {createContentGeminiDevGenerator} from '../../lib/content/neon-content-gemini-dev.ts';
import {campaignPlanSchema} from '../../lib/content/neon-content-structured-provider.ts';
const config={enabled:true,dataMode:'synthetic-only',apiKey:'ci_fixture_never_sent_000000'};
const prompt='Only synthetic rehearsal data for the mock transport.';
const call=(transport)=>createContentGeminiDevGenerator(config,transport)(prompt,campaignPlanSchema,'bros_campaign');
const envelope=(finishReason,parts)=>({candidates:[{finishReason,content:{parts}}]});
test('disabled or missing transport cannot create a Gemini generator',()=>{
 assert.throws(()=>createContentGeminiDevGenerator({...config,enabled:false},fetch),/not enabled/);
 assert.throws(()=>createContentGeminiDevGenerator({...config,dataMode:'customer'},fetch),/not enabled/);
 assert.throws(()=>createContentGeminiDevGenerator(config),/not enabled/);
});
test('unknown schema is not sent',async()=>{
 let calls=0;
 const generate=createContentGeminiDevGenerator(config,async()=>{calls++;});
 await assert.rejects(generate(prompt,{},'bros_campaign'),/Invalid Gemini structured request/);
 assert.equal(calls,0);
});
test('fixed endpoint, key header, JSON schema and natural-stop text',async()=>{
 const output=await call(async(url,init)=>{
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent');
  assert.equal(init.headers['x-goog-api-key'],config.apiKey);
  assert.equal(init.redirect,'error');
  assert.deepEqual(JSON.parse(init.body).generationConfig.responseJsonSchema,campaignPlanSchema);
  return Response.json(envelope('STOP',[{thought:true,text:'discard'},{text:'{"ok":'},{text:'true}'}]));
 });
 assert.deepEqual(output,{ok:true});
});
for(const reason of ['MAX_TOKENS','SAFETY',undefined])
 test('rejects incomplete response: '+reason,async()=>{
  await assert.rejects(call(async()=>Response.json(envelope(reason,[{text:'{"ok":true}'}]))),/did not complete/);
 });
test('rejects malformed JSON and tool response parts',async()=>{
 await assert.rejects(call(async()=>Response.json(envelope('STOP',[{text:'{'}]))),/Invalid Gemini JSON/);
 await assert.rejects(call(async()=>Response.json(envelope('STOP',[{functionCall:{name:'anything'}}]))),/Unexpected Gemini/);
});
test('rate limit is not retried and untrusted error body is not propagated',async()=>{
 let count=0;
 await assert.rejects(call(async()=>{count++;return new Response('do not include this raw payload',{status:429});}),
  err=>err.message==='Gemini request unsuccessful');
 assert.equal(count,1);
});
