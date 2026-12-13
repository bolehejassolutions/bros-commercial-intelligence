import {createServerClient,type CookieOptions} from '@supabase/ssr';

export const contentAuthOrigin='https://frdzdmpeokwubqwdzitn.supabase.co';
const previewCookieName=/^__Host-bros-content-preview(?:-(?:code-verifier|flows-code-verifier|flow-[0-9a-f]{32}-code-verifier))?(?:\.\d+)?$/;
const isCodeVerifier=(name:string)=>/-code-verifier(?:\.\d+)?$/.test(name);

export type ContentCookie={name:string;value:string;options:CookieOptions};
type Cookie={name:string;value:string};
export function hasContentSessionCookie(entries:Cookie[]){
 return entries.some(({name})=>previewCookieName.test(name)&&!isCodeVerifier(name));
}
export function createContentAuthClient(key:string|undefined,read:()=>Cookie[],write:(entries:ContentCookie[])=>void){
 if(!key?.startsWith('sb_publishable_'))throw new Error('Missing dedicated CONTENT publishable key');
 return createServerClient(contentAuthOrigin,key,{
  cookieOptions:{name:'__Host-bros-content-preview',path:'/',secure:true,httpOnly:true,sameSite:'lax'},
  cookies:{getAll:()=>read().filter(({name})=>previewCookieName.test(name)),setAll:entries=>{
   const safe=entries.map(({name,value,options})=>{
    if(!previewCookieName.test(name))throw new Error('Unexpected CONTENT cookie namespace');
    return {name,value,options:{...options,...(isCodeVerifier(name)&&options.maxAge!==0?{maxAge:600}:{}),domain:undefined,path:'/',secure:true,httpOnly:true,sameSite:'lax' as const}};
   });
   write(safe);
  }},
 });
}
