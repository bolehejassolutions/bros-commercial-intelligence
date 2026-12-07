import assert from 'node:assert/strict';
import test from 'node:test';
import {createContentSupabaseRehearsalIdentity} from '../../lib/content/content-supabase-rehearsal-identity.mjs';
import {createContentPrivateRehearsalBoundary} from '../../lib/content/content-private-rehearsal-boundary.mjs';
const id='a3c412a8-245b-47ce-a0a0-097ae363ed14';
const principalId='3390f47a-9260-49f9-b77c-ab7ec6bed929';
const email='owner@example.test';
const preview='https://private-content.example.test';
const authOrigin='https://frdzdmpeokwubqwdzitn.supabase.co';
const config={enabled:true,target:'preview',authOrigin,allowedAuthId:id,allowedEmail:email};
const user={id,email,role:'authenticated',is_anonymous:false,email_confirmed_at:'2025-01-01T00:00:00.000Z'};
const getRequest=(path='/content/dev',host=preview)=>new Request(host+path);
const provider=(data,error)=>async()=>({getUser:async()=>({data:{user:data},error})});
test('does not construct an auth client for live, disabled, or different source',async()=>{
 for(const patch of [{target:'production'},{enabled:false},{authOrigin:'https://example.test'},{allowedAuthId:''}]){
  const verify=createContentSupabaseRehearsalIdentity({...config,...patch},()=>assert.fail('auth client created'));
  assert.equal(await verify(getRequest()),null);
 }
});
test('requires Supabase getUser account ID, verified email and non-anonymous session',async()=>{
 const wrongs=[{id:principalId},{email:'other@example.test'},{is_anonymous:true},
  {is_anonymous:undefined},{role:'anon'},{email_confirmed_at:null},{email_confirmed_at:'not-a-date'}];
 for(const patch of wrongs){
  const verify=createContentSupabaseRehearsalIdentity(config,provider({...user,...patch},null));
  assert.equal(await verify(getRequest()),null);
 }
 assert.equal(await createContentSupabaseRehearsalIdentity(config,provider(user,Error()))(getRequest()),null);
 assert.equal(await createContentSupabaseRehearsalIdentity(config,()=>({getSession:async()=>({user})}))(getRequest()),null);
});
test('verified account alone cannot access content; only active mapped Neon principal is admitted',async()=>{
 let active=true, count=0, seenOrigin;
 const identity=createContentSupabaseRehearsalIdentity(config,(origin)=>{
  seenOrigin=origin;
  return provider(user,null)();
 });
 const depId='dpl_ContentTesting';
 const boundary=createContentPrivateRehearsalBoundary({
  target:'preview', enabled:true, expectedOrigin:preview, expectedDeploymentId:depId, deploymentId:depId,
 },{
  handleAuth:()=>assert.fail('Registration must not reach auth'),
  readIdentity:identity,
  readMembership:async()=>{count++;return {active,authUserId:id,email,principalId};}
 });
 assert.equal(await boundary.principal(getRequest('/content/dev','https://lookalike.example.test')),null);
 assert.equal(await boundary.principal(getRequest()),principalId);
 assert.equal(seenOrigin,authOrigin);
 active=false;
 assert.equal(await boundary.principal(getRequest()),null);
 assert.equal(count,2);
 assert.equal((await boundary.auth(new Request(preview+'/api/auth/sign-up/email',{method:'POST',headers:{origin:preview}}))).status,404);
});
