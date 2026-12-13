import {usesContentSupabasePreview,handleContentSupabasePreviewAuth} from '@/lib/content/content-private-preview-session.ts';
/** Preview-only same-origin Neon Auth bridge for the isolated BROS CONTENT app.
 * Keep disabled until a distinct cookie secret and approved Preview flag are configured.
 * No /auth (legacy Supabase callback) or production domain is modified.
 */
import {getContentNeonAuth} from '@/lib/content/neon-content-sdk-auth-server.ts';
import {isContentDevPreviewEnabled} from '@/lib/content/neon-content-auth-gate.ts';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(status:number,error:string)=>new Response(JSON.stringify({error}),{
 status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}
});
// Only the operations used by the private sign-in workflow may reach the provider.
function permitsAuthOperation(method:'GET'|'POST',parts:readonly string[]):boolean {
 if(parts.length===1&&parts[0]==='get-session')return true;
 if(method!=='POST')return false;
 return (parts.length===1&&parts[0]==='sign-out')||
  (parts.length===2&&parts[0]==='sign-in'&&parts[1]==='email');
}
export async function GET(request:Request,context:{params:Promise<{path:string[]}>}){
 if(!isContentDevPreviewEnabled(process.env.VERCEL_ENV,process.env.CONTENT_DEV_API_ENABLED))return reply(404,'not_found');
 try{
  const params=await context.params;
  if(usesContentSupabasePreview())return await handleContentSupabasePreviewAuth(request,params.path);
  if(!permitsAuthOperation('GET',params.path))return reply(404,'not_found');
  return await getContentNeonAuth().handler().GET(request,{params:Promise.resolve(params)});
 }
 catch{return reply(503,'auth_unavailable');}
}
export async function POST(request:Request,context:{params:Promise<{path:string[]}>}){
 if(!isContentDevPreviewEnabled(process.env.VERCEL_ENV,process.env.CONTENT_DEV_API_ENABLED))return reply(404,'not_found');
 try{
  const params=await context.params;
  if(usesContentSupabasePreview())return await handleContentSupabasePreviewAuth(request,params.path);
  if(!permitsAuthOperation('POST',params.path))return reply(404,'not_found');
  return await getContentNeonAuth().handler().POST(request,{params:Promise.resolve(params)});
 }
 catch{return reply(503,'auth_unavailable');}
}
