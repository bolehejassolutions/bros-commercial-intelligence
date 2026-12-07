import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { stripTypeScriptTypes } from 'node:module';

const source = await readFile(new URL('../../app/api/auth/[...path]/route.ts', import.meta.url), 'utf8');
const gate = await readFile(new URL('../../lib/content/neon-content-auth-gate.ts', import.meta.url), 'utf8');
const inline = (source) => 'data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source)).toString('base64');
const fixture = inline(`
let forwards = [];
export function reset(){forwards=[];}
export function recorded(){return forwards.slice();}
export function getContentNeonAuth(){
 return {handler(){return Object.fromEntries(['GET','POST'].map(method=>[method,async (req,ctx)=>{
  forwards.push({method,path:(await ctx.params).path});
  return new Response(null,{status:204});
 }]))}}
}`);
const {reset,recorded} = await import(fixture);
const route = await import(inline(source
 .replace('@/lib/content/neon-content-sdk-auth-server.ts',fixture)
 .replace('@/lib/content/neon-content-auth-gate.ts',inline(gate.replace('./content-owner-release.ts',new URL('../../lib/content/content-owner-release.ts',import.meta.url).href)))
 .replace('@/lib/content/content-private-preview-session.ts',inline(`
  export const usesContentSupabasePreview=()=>process.env.CONTENT_PRIVATE_SUPABASE_AUTH==='true';
  export const handleContentSupabasePreviewAuth=()=>new Response(null,{status:418});
 `))));
const call = (method, path) => route[method](
 new Request('https://content.invalid/api/auth/'+path.join('/'),{method}),
 {params:Promise.resolve({path})}
);
const withEnv = async (env,enabled,fn) => {
 const prior = [process.env.VERCEL_ENV,process.env.CONTENT_DEV_API_ENABLED];
 process.env.VERCEL_ENV=env;
 process.env.CONTENT_DEV_API_ENABLED=enabled;
 reset();
 try{await fn();}finally{
  ['VERCEL_ENV','CONTENT_DEV_API_ENABLED'].forEach((key,i)=>{
   if(prior[i]===undefined)delete process.env[key];
   else process.env[key]=prior[i];
  });
 }
};
test('production and disabled preview do not call auth',async()=>{
 for(const [env,enabled] of [['production','true'],['preview','false']]){
  await withEnv(env,enabled,async()=>{
   assert.equal((await call('POST',['sign-in','email'])).status,404);
   assert.deepEqual(recorded(),[]);
  });
 }
});
test('preview forwards only the required session and email operations',async()=>{
 await withEnv('preview','true',async()=>{
  const expected=[['GET',['get-session']],['POST',['get-session']],['POST',['sign-in','email']],['POST',['sign-out']]];
  for(const [method,path] of expected)assert.equal((await call(method,path)).status,204);
  assert.deepEqual(recorded(),expected.map(([method,path])=>({method,path})));
 });
});
test('preview does not forward signup or unrelated provider operations',async()=>{
 await withEnv('preview','true',async()=>{
  for(const method of ['GET','POST']){
   for(const path of [['sign-up','email'],['sign-in','social'],['admin','create-user'],['sign-in','email','unexpected'],['random']]){
    const response=await call(method,path);
    assert.equal(response.status,404);
    assert.equal(response.headers.get('cache-control'),'no-store');
   }
  }
  assert.equal((await call('GET',['sign-in','email'])).status,404);
  assert.deepEqual(recorded(),[]);
 });
});

test('alternate Preview mode uses isolated handler and never falls back to Neon provider',async()=>{
 const prior=process.env.CONTENT_PRIVATE_SUPABASE_AUTH;
 process.env.CONTENT_PRIVATE_SUPABASE_AUTH='true';
 try{await withEnv('preview','true',async()=>{
  assert.equal((await call('POST',['sign-in','email'])).status,418);
  assert.deepEqual(recorded(),[]);
 });}finally{
  if(prior===undefined)delete process.env.CONTENT_PRIVATE_SUPABASE_AUTH;
  else process.env.CONTENT_PRIVATE_SUPABASE_AUTH=prior;
 }
});

test('CONTENT generation history and submission reach the existing exact Preview handler', async () => {
 const source = await readFile(new URL('../../lib/bci/neon-preview-route-policy.ts', import.meta.url), 'utf8');
 const {usesNeonPreviewAuthentication: usesOwnHandler} = await import(inline(source));
 const workspace = '/api/content/dev/workspaces/12345678-1234-4234-8234-123456789abc';
 for(const path of [workspace, workspace+'/campaign-drafts', workspace+'/generation-jobs']) assert.equal(usesOwnHandler(path),true,path);
 for(const path of [workspace+'/generation-jobs/extra', '/api/content/dev/workspaces/not-a-uuid/generation-jobs', '/api/content/production/workspaces/12345678-1234-4234-8234-123456789abc/generation-jobs']) assert.equal(usesOwnHandler(path),false,path);
});
