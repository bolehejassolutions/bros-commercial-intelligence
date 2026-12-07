// Keep an OAuth attempt tied to the protected preview and Supabase PKCE browser session.
const authorizeOrigin = 'https://frdzdmpeokwubqwdzitn.supabase.co';
export const callbackPath = '/api/auth/google/callback';
const signInPath = '/content/dev/sign-in';
const workspacePath = '/content/dev';
function redirect(location) {
 return new Response(null,{status:303,headers:{location,'cache-control':'no-store','referrer-policy':'no-referrer'}});
}
export async function handleContentPreviewGoogle(request,{origin,enabled,getClient,verifyIdentity,loginHint}) {
 const url = new URL(request.url);
 if(!enabled || !origin || url.origin!==origin) return new Response(null,{status:404});
 const failure=()=>redirect(origin+signInPath+'?google=failed');
 if (request.method==='POST' && url.pathname==='/api/auth/google/start') {
  if(request.headers.get('origin')!==origin) return new Response(null,{status:404});
  const client=await getClient();
  const {data,error}=await client.auth.signInWithOAuth({provider:'google',options:{
   redirectTo:origin+callbackPath,skipBrowserRedirect:true,
   queryParams:{prompt:'select_account',...(loginHint?{login_hint:loginHint}:{})},
  }});
  if(error || !data?.url) return failure();
  const target=new URL(data.url);
  if(target.origin!==authorizeOrigin || target.pathname!=='/auth/v1/authorize') return failure();
  return redirect(target.href);
 }
 if(request.method==='GET' && url.pathname===callbackPath) {
  const codes=url.searchParams.getAll('code');
  if(codes.length!==1 || !codes[0] || codes[0].length>2048 || url.searchParams.has('error')) return failure();
  const client=await getClient();
  const flows=url.searchParams.getAll('sb_flow_id');
  if(flows.length>1 || (flows.length===1&&!/^[0-9a-f]{32}$/.test(flows[0]))) return failure();
  const {error}=await client.auth.exchangeCodeForSession(codes[0],flows[0]?{flowId:flows[0]}:undefined);
  if(error) return failure();
  if(!await verifyIdentity(client,request)){
   await client.auth.signOut({scope:'local'});
   return failure();
  }
  return redirect(origin+workspacePath);
 }
 return new Response(null,{status:404});
}
