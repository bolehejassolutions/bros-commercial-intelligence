import {NextResponse,type NextRequest} from 'next/server';
import {createContentAuthClient,hasContentSessionCookie,type ContentCookie} from './content-auth-client.ts';
import {contentAuthIdentity} from './content-auth-identity.ts';

export async function refreshContentPageSession(request:NextRequest){
 const next=()=>NextResponse.next({request});
 // The caller has already enforced the exact enabled CONTENT origin.
 if(request.method!=='GET'||request.nextUrl.pathname!=='/content/dev'||
    !hasContentSessionCookie(request.cookies.getAll()))return next();
 const pending=new Map<string,ContentCookie>();
 try{
  const client=createContentAuthClient(process.env.CONTENT_PRIVATE_SUPABASE_PUBLIC_KEY,()=>request.cookies.getAll(),entries=>{
   for(const entry of entries){
    if(entry.options.maxAge===0)request.cookies.delete(entry.name);
    else request.cookies.set(entry.name,entry.value);
    pending.set(entry.name,entry);
   }
  });
  const identity=await contentAuthIdentity(process.env,async()=>client.auth)(request);
  const result=identity?next():NextResponse.redirect(new URL('/content/dev/sign-in',request.nextUrl.origin),307);
  result.headers.set('cache-control','private, no-store');
  for(const {name,value,options} of pending.values())result.cookies.set(name,value,options);
  return result;
 }catch{
  return new NextResponse(null,{status:503,headers:{'cache-control':'no-store'}});
 }
}
