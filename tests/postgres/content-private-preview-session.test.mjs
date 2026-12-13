import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
const inline=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const fixture=inline(`
 let calls=[]; let cookieWrites=[];
 export const writtenCookies=()=>cookieWrites;
 export const headers=async()=>new Headers();
 export const cookies=async()=>({getAll:()=>[],set:(name,value,options)=>{cookieWrites.push({name,value,options});}});
 export const createServerClient=(origin,key,options)=>({auth:{
  signInWithPassword:async data=>{calls.push([origin,data.email,options.cookieOptions]);return {error:null}},
  signOut:async()=>({error:null}),
  signInWithOAuth:async()=>{options.cookies.setAll([
   {name:options.cookieOptions.name+'-flow-0123456789abcdef0123456789abcdef-code-verifier',value:'synthetic',options:{maxAge:10000}},
   {name:options.cookieOptions.name+'-flows-code-verifier',value:'synthetic',options:{maxAge:10000}},
   {name:options.cookieOptions.name+'-code-verifier',value:'synthetic',options:{maxAge:10000}},
  ]);return {data:{url:origin+'/auth/v1/authorize'},error:null};},
 }});
 export const contentAuthIdentity=()=>async()=>({id:'verified'});
 export const createContentSdkSessionVerifier=()=>()=>null;
 export const getContentNeonAuth=()=>({});
 export const attempts=()=>calls;
`);
const s=await readFile(new URL('../../lib/content/content-private-preview-session.ts',import.meta.url),'utf8');
const cookieClient=inline(stripTypeScriptTypes((await readFile(new URL('../../lib/content/content-auth-client.ts',import.meta.url),'utf8')).replace('@supabase/ssr',fixture)));
const code=stripTypeScriptTypes(s.replace("import 'server-only';","")
 .replace(/from '([^']+)'/g,(_,name)=>"from '"+(name==='./content-auth-client.ts'?cookieClient:name==='./content-owner-release.ts'?new URL('../../lib/content/content-owner-release.ts',import.meta.url).href:name==='./content-private-preview-google.mjs'
  ?new URL('../../lib/content/content-private-preview-google.mjs',import.meta.url).href:fixture)+"'"));
const {contentPrivatePreviewOrigin,handleContentSupabasePreviewAuth,createContentPreviewSessionVerifier}=await import(inline(code));
const {attempts,writtenCookies}=await import(fixture);
const host='bros-commercial-intelligence-test-bolehejassolutions-8492.vercel.app';
const origin='https://'+host;
const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'test/content-gemini-preview-20261207',
 CONTENT_DEV_API_ENABLED:'true',CONTENT_PRIVATE_SUPABASE_AUTH:'true',CONTENT_PRIVATE_PREVIEW_HOST:host,
 CONTENT_PRIVATE_SUPABASE_PUBLIC_KEY:'sb_publishable_stub',CONTENT_PRIVATE_SUPABASE_EMAIL:'owner@example.test',
 CONTENT_PRIVATE_NEON_PRINCIPAL_ID:'5dc6f8e4-48c5-4ca5-bda2-bcf4e606aa46'};
const call=(path,reqOrigin=origin,email='owner@example.test',requestUrl=origin)=>handleContentSupabasePreviewAuth(
 new Request(requestUrl+'/api/auth/'+path,{method:'POST',headers:{origin:reqOrigin,'content-type':'application/json'},
 body:JSON.stringify({email,password:'fixture-only'})}),path.split('/'));
test('alternative runtime is limited to the pinned Preview branch and exact approved host',()=>{
 assert.equal(contentPrivatePreviewOrigin(env),origin);
 for(const patch of [{VERCEL_ENV:'production'},{CONTENT_DEV_API_ENABLED:'false'},
  {VERCEL_GIT_COMMIT_REF:'main'},{CONTENT_PRIVATE_PREVIEW_HOST:'preview.example.test'}])
  assert.equal(contentPrivatePreviewOrigin({...env,...patch}),null);
});
test('auth mount denies signup, wrong origin, alias, and other account; valid fixture uses isolated cookie',async()=>{
 Object.assign(process.env,env);
 assert.equal((await call('sign-up/email')).status,404);
 assert.equal((await call('sign-in/email','https://foreign.example.test')).status,404);
 assert.equal((await call('sign-in/email',origin,'owner@example.test',origin.replace('-test','-other'))).status,404);
 assert.equal((await call('sign-in/email',origin,'other@example.test')).status,401);
 assert.equal(attempts().length,0);
 assert.equal((await call('sign-in/email')).status,200);
 const [upstream,email,opts]=attempts()[0];
 assert.equal(upstream,'https://frdzdmpeokwubqwdzitn.supabase.co');
 assert.equal(email,'owner@example.test');
 assert.deepEqual(opts,{name:'__Host-bros-content-preview',path:'/',secure:true,httpOnly:true,sameSite:'lax'});
 assert.deepEqual(await createContentPreviewSessionVerifier()(new Request(origin+'/api/content/dev/workspaces')),
  {userId:env.CONTENT_PRIVATE_NEON_PRINCIPAL_ID,authenticated:true});
});

test('Supabase per-flow verifier, index, and legacy verifier remain host-only and short-lived',async()=>{
 Object.assign(process.env,env,{CONTENT_PRIVATE_GOOGLE_AUTH:'true'});
 assert.equal((await call('google/start')).status,303);
 assert.equal(writtenCookies().length,3);
 for(const {options} of writtenCookies()){
  assert.equal(options.maxAge,600);
  assert.equal(options.domain,undefined);
  assert.equal(options.path,'/');
  assert.equal(options.secure,true);
  assert.equal(options.httpOnly,true);
 }
 delete process.env.CONTENT_PRIVATE_GOOGLE_AUTH;
});
