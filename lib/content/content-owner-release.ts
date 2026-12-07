/** Intentionally separate BOLEHEJAS-only CONTENT release. Default: closed. */
type Env=Readonly<Record<string,string|undefined>>;
export const contentOwnerReleaseHost='broscontent.bolehejas.com';
export const contentOwnerReleaseProjectHost='bros-content-bolehejassolutions-8492.vercel.app';
export const contentOwnerEmail='bolehejassolutions@gmail.com';
export const contentOwnerReleaseRef='release/content-neon-owner-20261207';
const previewDatabaseHost='ep-snowy-mud-bi38acsz.c-5.ap-southeast-1.aws.neon.tech';
export const contentOwnerReleasePath='/content/dev';

function isStandaloneContentDeployment(env:Env):boolean{
 if([contentOwnerReleaseProjectHost,contentOwnerReleaseHost].includes(env.VERCEL_PROJECT_PRODUCTION_URL??''))return true;
 // Before the first production promotion Vercel can omit/misreport the stable
 // project alias. The immutable deployment host still carries the project slug.
 return /^bros-content-[a-z0-9]+-bolehejassolutions-8492\.vercel\.app$/.test(env.VERCEL_URL??'');
}
export function getContentOwnerReleaseOrigin(env:Env):string|null{
 if(env.VERCEL_ENV!=='production'||env.CONTENT_OWNER_RELEASE_ENABLED!=='true'||
    !isStandaloneContentDeployment(env)||
    env.VERCEL_GIT_COMMIT_REF!==contentOwnerReleaseRef||
    env.CONTENT_PRIVATE_SUPABASE_AUTH!=='true'||env.CONTENT_PRIVATE_GOOGLE_AUTH!=='true'||
    env.CONTENT_PRIVATE_SUPABASE_EMAIL!==contentOwnerEmail)return null;
 const host=env.CONTENT_OWNER_TEST_STANDALONE_HOST==='true'?contentOwnerReleaseProjectHost:contentOwnerReleaseHost;
 return 'https://'+host;
}
export function getContentOwnerReleaseDbHost(env:Env):string|null{
 const host=env.CONTENT_OWNER_NEON_DB_HOST;
 return getContentOwnerReleaseOrigin(env)&&host&&
   /^ep-[a-z0-9-]+\.c-[0-9]+\.ap-southeast-1\.aws\.neon\.tech$/.test(host)&&
   host!==previewDatabaseHost&&!host.includes('-pooler.')?host:null;
}
export function classifyContentOwnerReleasePath(path:string):'home'|'content'|'deny'{
 if(path==='/')return 'home';
 if(path==='/content/dev'||path==='/content/dev/sign-in'||
    /^\/api\/auth\/(?:google\/(?:start|callback)|get-session|sign-out)$/.test(path)||
    /^\/api\/content\/dev\/workspaces(?:\/[0-9a-f-]{36}(?:\/(?:campaign-drafts|generation-jobs))?)?$/i.test(path))
  return 'content';
 return 'deny';
}
