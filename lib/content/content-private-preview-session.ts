import 'server-only';
import {getContentOwnerReleaseOrigin} from './content-owner-release.ts';
import {createServerClient} from '@supabase/ssr';
import {callbackPath,handleContentPreviewGoogle} from './content-private-preview-google.mjs';
import {cookies,headers} from 'next/headers';
import {createContentSupabaseRehearsalIdentity} from './content-supabase-rehearsal-identity.mjs';
import {createContentSdkSessionVerifier} from './neon-content-sdk-session.ts';
import {getContentNeonAuth} from '@/lib/content/neon-content-sdk-auth-server.ts';

const authOrigin='https://frdzdmpeokwubqwdzitn.supabase.co';
export function usesContentSupabasePreview(){return process.env.CONTENT_PRIVATE_SUPABASE_AUTH==='true';}
export function contentPrivatePreviewOrigin(env=process.env):string|null{
 const release=getContentOwnerReleaseOrigin(env);
 if(release&&env.CONTENT_DEV_API_ENABLED==='true')return release;
 const host=env.CONTENT_PRIVATE_PREVIEW_HOST;
 if(env.VERCEL_ENV!=='preview'||env.CONTENT_DEV_API_ENABLED!=='true'||
    env.CONTENT_PRIVATE_SUPABASE_AUTH!=='true'||
    env.VERCEL_GIT_COMMIT_REF!=='test/content-gemini-preview-20261207'||
    !host||!/^bros-commercial-intelligence-[a-z0-9-]+-bolehejassolutions-8492\.vercel\.app$/.test(host))return null;
 return 'https://'+host;
}
function requestAllowed(request:Request){
 const origin=contentPrivatePreviewOrigin();
 return origin!==null&&new URL(request.url).origin===origin&&
   (request.method==='GET'||(request.method==='POST'&&request.headers.get('origin')===origin));
}
const previewCookieName=/^__Host-bros-content-preview(?:-(?:code-verifier|flows-code-verifier|flow-[0-9a-f]{32}-code-verifier))?(?:\.\d+)?$/;
const isCodeVerifier=(name:string)=>/-code-verifier(?:\.\d+)?$/.test(name);
async function authClient(){
 const key=process.env.CONTENT_PRIVATE_SUPABASE_PUBLIC_KEY;
 if(!key?.startsWith('sb_publishable_'))throw new Error('Missing dedicated CONTENT publishable key');
 const jar=await cookies();
 return createServerClient(authOrigin,key,{
  cookieOptions:{name:'__Host-bros-content-preview',path:'/',secure:true,httpOnly:true,sameSite:'lax'},
  cookies:{getAll:()=>jar.getAll().filter(({name})=>previewCookieName.test(name)),setAll:entries=>{
    for(const {name,value,options} of entries){
     if(!previewCookieName.test(name))
       throw new Error('Unexpected CONTENT cookie namespace');
     jar.set(name,value,{...options,...(isCodeVerifier(name)&&options.maxAge!==0?{maxAge:600}:{}),domain:undefined,path:'/',secure:true,httpOnly:true,sameSite:'lax'});
    }
  }},
 });
}
function reader(client?:Awaited<ReturnType<typeof authClient>>){
 return createContentSupabaseRehearsalIdentity({
  enabled:true,target:process.env.VERCEL_ENV,authOrigin,
  ownerRelease:getContentOwnerReleaseOrigin(process.env)!==null,
  allowedAuthId:process.env.CONTENT_PRIVATE_SUPABASE_AUTH_ID,
  allowedEmail:process.env.CONTENT_PRIVATE_SUPABASE_EMAIL,
 },async()=> (client??await authClient()).auth);
}
export function createContentPreviewSessionVerifier(){
 if(!usesContentSupabasePreview())return createContentSdkSessionVerifier(getContentNeonAuth());
 return async (request:Request)=>{
  if(!requestAllowed(request))return null;
  const identity=await reader()(request);
  // The synthetic target's restricted readers/writers independently verify active
  // membership; no caller-provided actor ID is forwarded to the database.
  const mapped=process.env.CONTENT_PRIVATE_NEON_PRINCIPAL_ID;
  if(!identity||!mapped||
     !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(mapped))return null;
  return {userId:mapped,authenticated:true as const};
 };
}
export async function getContentPreviewPageRequest(){
 if(!usesContentSupabasePreview())return new Request('https://content.invalid/content/dev');
 const incoming=await headers();
 const origin=contentPrivatePreviewOrigin();
 if(!origin||incoming.get('host')!==new URL(origin).host)return new Request('https://content.invalid/content/dev');
 return new Request(origin+'/content/dev');
}
function response(status:number,payload:{ok?:boolean;error?:string}){
 return Response.json(payload,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
}
export async function handleContentSupabasePreviewAuth(request:Request,parts:readonly string[]){
 if(!requestAllowed(request))return response(404,{error:'not_found'});
 const path=parts.join('/');
 if(getContentOwnerReleaseOrigin(process.env)&&path==='sign-in/email')return response(404,{error:'not_found'});
 if(path==='google/start'||path==='google/callback')return handleContentPreviewGoogle(request,{
  origin:contentPrivatePreviewOrigin(),enabled:process.env.CONTENT_PRIVATE_GOOGLE_AUTH==='true',getClient:authClient,
  loginHint:process.env.CONTENT_PRIVATE_SUPABASE_EMAIL,
  verifyIdentity:(client:Awaited<ReturnType<typeof authClient>>,incoming:Request)=>reader(client)(new Request(new URL(callbackPath,incoming.url))),
 });
 if(request.method==='GET'&&path==='get-session'){
  const valid=await createContentPreviewSessionVerifier()(request);
  return response(valid?200:401,{ok:!!valid});
 }
 if(request.method!=='POST'||!['sign-in/email','sign-out'].includes(path))
  return response(404,{error:'not_found'});
 const client=await authClient();
 if(path==='sign-out'){
  const {error}=await client.auth.signOut({scope:'local'});
  return response(error?503:200,error?{error:'unavailable'}:{ok:true});
 }
 if(!request.headers.get('content-type')?.startsWith('application/json'))
  return response(415,{error:'invalid_request'});
 const length=Number(request.headers.get('content-length'));
 if(!Number.isFinite(length)||length>4096)return response(413,{error:'invalid_request'});
 const raw=await request.text();
 if(raw.length>4096)return response(413,{error:'invalid_request'});
 let form:{email?:unknown;password?:unknown};
 try{form=JSON.parse(raw);}catch{return response(400,{error:'invalid_request'});}
 const email=process.env.CONTENT_PRIVATE_SUPABASE_EMAIL;
 if(!email||form?.email!==email||typeof form?.password!=='string'||form.password.length>512||!form.password.length)
  return response(401,{error:'invalid_signin'});
 const {error}=await client.auth.signInWithPassword({email,password:form.password});
 if(error||!await reader(client)(request)){
  if(!error)await client.auth.signOut({scope:'local'});
  return response(401,{error:'invalid_signin'});
 }
 return response(200,{ok:true});
}
