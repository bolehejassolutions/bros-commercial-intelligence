import test from 'node:test';
import assert from 'node:assert/strict';
import {createContentIdentityContinuityRehearsal as create} from '../lib/content/content-identity-continuity-rehearsal.mjs';
const issuer='https://frdzdmpeokwubqwdzitn.supabase.co/auth/v1';
const subject='10000000-0000-4000-8000-000000000001';
const principalId='20000000-0000-4000-8000-000000000001';
const tenantId='30000000-0000-4000-8000-000000000001';
const role='authenticated';
const setup=({ev={},bind={},member={},map,config={},throws=false}={})=>{
 const seen=[];
 const binding={issuer,subject,principalId,tenantId,approved:true,revokedAt:null,...bind};
 const membership={principalId,tenantId,product:'content',active:true,revokedAt:null,...member};
 const fn=create({issuer,mode:'synthetic-rehearsal',...config},
  async (_issuer,_request)=>({issuer,subject,role,confirmed:true,anonymous:false,serverVerified:true,...ev}),
  async argument=>{seen.push(argument); if(throws)throw Error('not available');return map ?? {bindings:[binding],memberships:[membership]};});
 return {fn,seen};
};
test('same verified subject works after an email change and keeps the assigned scope',async()=>{
 const {fn,seen}=setup({ev:{email:'changed@example.invalid'}});
 assert.deepEqual(await fn({}),{principalId,tenantId,rehearsalOnly:true});
 assert.deepEqual(seen,[{issuer,subject,product:'content'}]);
});
test('no fallback to matching email when a different subject presents it',async()=>{
 const {fn}=setup({ev:{subject:'10000000-0000-4000-8000-000000000002',email:'same@example.invalid'},bind:{email:'same@example.invalid'}});
 assert.equal(await fn({}),null);
});
test('rejects unconfirmed, anonymous and wrong-issuer sign-ins before database lookup',async()=>{
 for (const ev of [{confirmed:false},{anonymous:true},{issuer:'https://another.invalid/auth/v1'},{serverVerified:false},{role:'service_role'}]){
  const {fn,seen}=setup({ev});assert.equal(await fn({}),null);assert.deepEqual(seen,[]);
 }
});
test('rejects missing or ambiguous mappings and revoked binding',async()=>{
 for(const opts of [{map:{bindings:[],memberships:[]}},{map:{bindings:[{},{}],memberships:[{}]}},{bind:{revokedAt:'2026-12-07'}},{bind:{approved:false}}])
  assert.equal(await setup(opts).fn({}),null);
});
test('rejects inactive membership or mismatch across tenant, product and principal',async()=>{
 for (const member of [{active:false},{revokedAt:'2026-12-07'},{product:'demand'},{tenantId:'30000000-0000-4000-8000-000000000002'},{principalId:'20000000-0000-4000-8000-000000000002'}])
  assert.equal(await setup({member}).fn({}),null);
});
test('does not auto-provision or use a browser identity after an unavailable lookup',async()=>{
 const {fn,seen}=setup({throws:true});
 assert.equal(await fn({email:'anything@example.invalid',tenantId,principalId}),null);
 assert.equal(seen.length,1);
});
test('disabled outside the synthetic rehearsal',async()=>{
 const {fn,seen}=setup({config:{mode:'production'}});
 assert.equal(await fn({}),null);assert.deepEqual(seen,[]);
});
