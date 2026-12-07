import {getContentOwnerReleaseDbHost} from './content-owner-release.ts';
export const contentOnlyTenant='251dd373-0dc3-4d59-8c9b-ab8b3df6004e';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Scope={tenantId:string;principalId:string};
type Receipt={id:string;status:string;attempts:number};
export function getContentGeminiPublicScope(env:Readonly<Record<string,string|undefined>>):Scope|null{
 const allowedTarget=(env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF==='test/content-gemini-preview-20261207')||
   getContentOwnerReleaseDbHost(env)!==null;
 if(!allowedTarget||
   env.CONTENT_DEV_API_ENABLED!=='true'||env.CONTENT_DEV_JOB_HISTORY_ENABLED!=='true'||
   env.CONTENT_DEV_JOB_SUBMISSION_ENABLED!=='true'||env.CONTENT_DEV_PUBLIC_AUTO_ENABLED!=='true'||
   env.CONTENT_HOSTED_DEV_WORKER_ENABLED!=='true'||env.CONTENT_HOSTED_DEV_GEMINI_PUBLIC_ONLY!=='true'||
   env.CONTENT_PRIVATE_SUPABASE_AUTH!=='true'||env.CONTENT_PRIVATE_SUPABASE_EMAIL!=='bolehejassolutions@gmail.com'||
   !uuid.test(env.CONTENT_PRIVATE_NEON_PRINCIPAL_ID??''))return null;
 return {tenantId:contentOnlyTenant,principalId:env.CONTENT_PRIVATE_NEON_PRINCIPAL_ID!};
}
export function prepareContentPublicDispatch(scope:Scope,run:(id:string)=>Promise<void>){
 return (principalId:string,receipt:Receipt,schedule:(cb:()=>Promise<void>)=>void)=>{
  if(principalId!==scope.principalId||receipt.status!=='queued'||receipt.attempts!==0||!uuid.test(receipt.id))return;
  // No automatic retry. Repeated deliveries of one queued receipt are protected
  // by the existing database claim before any provider call.
  schedule(async()=>{try {await run(receipt.id);}catch {console.error('CONTENT public Preview worker unavailable');}});
 };
}
