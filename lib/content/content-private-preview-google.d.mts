export const callbackPath: string;
export function handleContentPreviewGoogle<T extends {
 auth: {
  signInWithOAuth(credentials:{provider:'google';options:{redirectTo:string;skipBrowserRedirect:true;queryParams:Record<string,string>}}):Promise<{data:{url:string|null}|null;error:unknown}>;
  exchangeCodeForSession(code:string,options?:{flowId:string}):Promise<{error:unknown}>;
  signOut(options:{scope:'local'}):Promise<unknown>;
 }
}>(request:Request, options:{origin:string|null;enabled:boolean;getClient:()=>Promise<T>;verifyIdentity:(client:T,request:Request)=>Promise<unknown>;loginHint?:string}):Promise<Response>;
