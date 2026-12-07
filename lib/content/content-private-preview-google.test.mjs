import test from 'node:test';
import assert from 'node:assert/strict';
import {handleContentPreviewGoogle as go,callbackPath} from './content-private-preview-google.mjs';
const origin='https://preview.example.test';
function setup({allowed=true,exchangeError=null,providerUrl='https://frdzdmpeokwubqwdzitn.supabase.co/auth/v1/authorize?state=fixture',enabled=true}={}) {
 const calls=[];
 const auth={
  signInWithOAuth:async payload=>(calls.push(payload),{data:{url:providerUrl},error:null}),
  exchangeCodeForSession:async (code,opts)=>(calls.push(opts?[code,opts.flowId]:code),{error:exchangeError}),
  signOut:async opts=>{calls.push(opts);},
 };
 const opts={origin,enabled,getClient:async()=>({auth}),verifyIdentity:async()=>allowed};
 return {calls,opts};
}
const start=(from=origin)=>new Request(origin+'/api/auth/google/start',{method:'POST',headers:{origin:from}});
const back=(query)=>new Request(origin+callbackPath+query);
test('starts only on same origin and returns the approved provider with fixed callback',async()=>{
 const {opts,calls}=setup();
 assert.equal((await go(start('https://else.test'),opts)).status,404);
 assert.deepEqual(calls,[]);
 const r=await go(start(),opts);
 assert.equal(r.status,303);
 assert.equal(calls[0].provider,'google');
 assert.equal(calls[0].options.redirectTo,origin+callbackPath);
 assert.match(r.headers.get('location'),/^https:\/\/frdzdmpeokwubqwdzitn\.supabase\.co\/auth\/v1\/authorize/);
});
test('rejects an unexpected upstream redirect',async()=>{
 const {opts}=setup({providerUrl:'https://else.test/auth/v1/authorize'});
 assert.equal((await go(start(),opts)).headers.get('location'),origin+'/content/dev/sign-in?google=failed');
});
test('only exchanges a single returned code and does not honor a caller redirect',async()=>{
 const {opts,calls}=setup();
 assert.equal((await go(back('?code=one&code=two'),opts)).headers.get('location'),origin+'/content/dev/sign-in?google=failed');
 assert.deepEqual(calls,[]);
 assert.equal((await go(back('?code=fixture&next=https://else.test'),opts)).headers.get('location'),origin+'/content/dev');
 assert.deepEqual(calls,['fixture']);
});
test('an account outside the allowlist signs out only the preview session',async()=>{
 const {opts,calls}=setup({allowed:false});
 assert.equal((await go(back('?code=fixture'),opts)).headers.get('location'),origin+'/content/dev/sign-in?google=failed');
 assert.deepEqual(calls,['fixture',{scope:'local'}]);
});
test('disabled route and provider failures never admit a workspace',async()=>{
 assert.equal((await go(start(),setup({enabled:false}).opts)).status,404);
 const {opts,calls}=setup({exchangeError:true});
 assert.equal((await go(back('?code=fixture'),opts)).headers.get('location'),origin+'/content/dev/sign-in?google=failed');
 assert.deepEqual(calls,['fixture']);
});

test('exchanges only the returned named flow and rejects malformed flow IDs',async()=>{
 const {opts,calls}=setup();
 const flow='0123456789abcdef0123456789abcdef';
 assert.equal((await go(back('?code=fixture&sb_flow_id=bad'),opts)).headers.get('location'),origin+'/content/dev/sign-in?google=failed');
 assert.equal((await go(back('?code=fixture&sb_flow_id='+flow+'&sb_flow_id='+flow),opts)).headers.get('location'),origin+'/content/dev/sign-in?google=failed');
 assert.deepEqual(calls,[]);
 assert.equal((await go(back('?code=fixture&sb_flow_id='+flow),opts)).headers.get('location'),origin+'/content/dev');
 assert.deepEqual(calls,[['fixture',flow]]);
});
