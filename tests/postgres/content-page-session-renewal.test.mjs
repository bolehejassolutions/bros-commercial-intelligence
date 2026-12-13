import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';

const inline=s=>'data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(s)).toString('base64');
const src=(name)=>readFile(new URL('../../lib/content/'+name,import.meta.url),'utf8');
const fixture=inline(`
 export let calls=0;
 export let observed=[];
 const name='__Host-bros-content-preview';
 export function createServerClient(_origin,_key,{cookies}){
  return {auth:{async getUser(){
   calls++;
   observed=cookies.getAll();
   const state=observed.find(c=>c.name===name)?.value;
   if(state==='expired-refreshable'){
    cookies.setAll([
     {name,value:'renewed',options:{maxAge:3600}},
     {name:name+'.1',value:'',options:{maxAge:0}},
    ]);
    return {data:{user:{id:'a8ef396b-217b-42bd-b834-d9d1aef17cff',email:'owner@example.test',role:'authenticated',is_anonymous:false,email_confirmed_at:'2020-01-01T00:00:00Z'}},error:null};
   }
   if(state==='expired-invalid')cookies.setAll([{name,value:'',options:{maxAge:0}}]);
   return {data:{user:null},error:new Error('No valid user')};
  }}};
 }
 export class NextResponse extends Response {
  writes=[];
  cookies={set:(name,value,options)=>this.writes.push({name,value,options})};
  static next({request}){const res=new NextResponse();res.forwarded=request.cookies.getAll();return res;}
  static redirect(url,status){return new NextResponse(null,{status,headers:{location:String(url)}});}
 }
`);
const client=inline((await src('content-auth-client.ts')).replace('@supabase/ssr',fixture));
const identity=inline((await src('content-auth-identity.ts')).replace('./content-auth-client.ts',client)
 .replace('./content-owner-release.ts',new URL('../../lib/content/content-owner-release.ts',import.meta.url).href)
 .replace('./content-supabase-rehearsal-identity.mjs',new URL('../../lib/content/content-supabase-rehearsal-identity.mjs',import.meta.url).href));
const {refreshContentPageSession}=await import(inline((await src('content-auth-proxy.ts'))
 .replace('next/server',fixture).replace('./content-auth-client.ts',client).replace('./content-auth-identity.ts',identity)));
const mock=await import(fixture);
const cookie='__Host-bros-content-preview';
Object.assign(process.env,{VERCEL_ENV:'preview',CONTENT_PRIVATE_SUPABASE_AUTH_ID:'a8ef396b-217b-42bd-b834-d9d1aef17cff',
 CONTENT_PRIVATE_SUPABASE_EMAIL:'owner@example.test',CONTENT_PRIVATE_SUPABASE_PUBLIC_KEY:'sb_publishable_fake'});
function request(path,initial={},method='GET'){
 const nextUrl=new URL('https://content.example.test'+path);
 const values=new Map(Object.entries(initial));
 return Object.assign(new Request(nextUrl,{method}),{nextUrl,cookies:{
  getAll:()=>Array.from(values,([name,value])=>({name,value})),
  set:(name,value)=>values.set(name,value),delete:(name)=>values.delete(name),
 }});
}
test('renewal propagates updated and removed chunks to rendering and browser',async()=>{
 const res=await refreshContentPageSession(request('/content/dev',{[cookie]:'expired-refreshable',[cookie+'.1']:'old-chunk',unrelated:'keep'}));
 assert.deepEqual(mock.observed.map(x=>x.name),[cookie,cookie+'.1']);
 assert.deepEqual(res.forwarded,[{name:cookie,value:'renewed'},{name:'unrelated',value:'keep'}]);
 assert.deepEqual(res.writes.map(x=>[x.name,x.value,x.options.path,x.options.secure,x.options.httpOnly,x.options.sameSite,x.options.domain,x.options.maxAge]),
 [[cookie,'renewed','/',true,true,'lax',undefined,3600],[cookie+'.1','','/',true,true,'lax',undefined,0]]);
 assert.equal(res.headers.get('cache-control'),'private, no-store');
});
test('dead refresh returns the same-origin sign-in redirect and clears the cookie',async()=>{
 const res=await refreshContentPageSession(request('/content/dev',{[cookie]:'expired-invalid'}));
 assert.equal(res.status,307);
 assert.equal(res.headers.get('location'),'https://content.example.test/content/dev/sign-in');
 assert.equal(res.writes[0].options.maxAge,0);
});
test('anonymous, PKCE-only, callback, sign-in, API and POST requests do not refresh',async()=>{
 const before=mock.calls;
 for(const req of [request('/content/dev'),request('/content/dev',{[cookie+'-code-verifier']:'fixture'}),
 request('/api/auth/google/callback',{[cookie]:'fixture'}),request('/content/dev/sign-in',{[cookie]:'fixture'}),
 request('/api/content/dev/workspaces',{[cookie]:'fixture'}),request('/content/dev',{[cookie]:'fixture'},'POST')]){
  assert.equal((await refreshContentPageSession(req)).status,200);
 }
 assert.equal(mock.calls,before);
});
