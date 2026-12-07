import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getContentOwnerReleaseOrigin,getContentOwnerReleaseDbHost,classifyContentOwnerReleasePath} from '../../lib/content/content-owner-release.ts';
import {isContentRuntimeEnabled} from '../../lib/content/neon-content-auth-gate.ts';
import {parseContentHostedDbConfig,CONTENT_HOSTED_DEV_DB_HOST} from '../../lib/content/neon-content-hosted-db-config.ts';
import {parseContentHostedPlanConnection} from '../../lib/content/neon-content-hosted-plan-connection.ts';
import {getContentGeminiPublicScope} from '../../lib/content/neon-content-public-dispatch.ts';
import {createContentSupabaseRehearsalIdentity} from '../../lib/content/content-supabase-rehearsal-identity.mjs';
const fakeHost='ep-content-owner-fixture.c-5.ap-southeast-1.aws.neon.tech';
const id='e358658d-79f1-4681-9b22-5b5bfc57de1b';
const env={
 VERCEL_ENV:'production',VERCEL_PROJECT_PRODUCTION_URL:'bros-content-bolehejassolutions-8492.vercel.app',
 VERCEL_GIT_COMMIT_REF:'release/content-neon-owner-20261207',CONTENT_OWNER_RELEASE_ENABLED:'true',
 CONTENT_PRIVATE_SUPABASE_AUTH:'true',CONTENT_PRIVATE_GOOGLE_AUTH:'true',CONTENT_PRIVATE_SUPABASE_EMAIL:'bolehejassolutions@gmail.com',
 CONTENT_PRIVATE_NEON_PRINCIPAL_ID:id,CONTENT_OWNER_NEON_DB_HOST:fakeHost,CONTENT_DEV_API_ENABLED:'true',
 CONTENT_DEV_JOB_HISTORY_ENABLED:'true',CONTENT_DEV_JOB_SUBMISSION_ENABLED:'true',CONTENT_DEV_PUBLIC_AUTO_ENABLED:'true',
 CONTENT_HOSTED_DEV_WORKER_ENABLED:'true',CONTENT_HOSTED_DEV_GEMINI_PUBLIC_ONLY:'true',
};
const uri=(role,host=fakeHost)=>'postgresql://'+role+':TEST_ONLY@'+host+'/bros_intelligence_dev?sslmode=verify-full';
test('release targets only the standalone project and the agreed owner and branch',()=>{
 assert.equal(getContentOwnerReleaseOrigin(env),'https://broscontent.bolehejas.com');
 assert.equal(isContentRuntimeEnabled(env),true);
 assert.equal(getContentOwnerReleaseOrigin({...env,VERCEL_PROJECT_PRODUCTION_URL:undefined,VERCEL_URL:'bros-content-g5c4si8ec-bolehejassolutions-8492.vercel.app'}),'https://broscontent.bolehejas.com');
 assert.equal(getContentOwnerReleaseOrigin({...env,VERCEL_PROJECT_PRODUCTION_URL:undefined,VERCEL_URL:'bros-commercial-intelligence-g5c4si8ec-bolehejassolutions-8492.vercel.app'}),null);
 assert.equal(getContentOwnerReleaseOrigin({...env,CONTENT_OWNER_TEST_STANDALONE_HOST:'true'}),'https://bros-content-bolehejassolutions-8492.vercel.app');
 for(const key of ['VERCEL_ENV','VERCEL_PROJECT_PRODUCTION_URL','VERCEL_GIT_COMMIT_REF','CONTENT_OWNER_RELEASE_ENABLED',
  'CONTENT_PRIVATE_SUPABASE_AUTH','CONTENT_PRIVATE_GOOGLE_AUTH','CONTENT_PRIVATE_SUPABASE_EMAIL']){
  const denied={...env,[key]:'wrong'};
  assert.equal(getContentOwnerReleaseOrigin(denied),null,key);
  assert.equal(isContentRuntimeEnabled(denied),false,key);
 }
});
test('standalone surface excludes BCI, DEMAND, registration and password login',()=>{
 assert.equal(classifyContentOwnerReleasePath('/'),'home');
 for (const path of ['/content/dev','/content/dev/sign-in','/api/auth/google/callback','/api/auth/sign-out',
  '/api/content/dev/workspaces','/api/content/dev/workspaces/'+id+'/generation-jobs'])assert.equal(classifyContentOwnerReleasePath(path),'content',path);
 for (const path of ['/dashboard','/internal/demand-meta-test','/api/internal/neon-content-review',
  '/api/auth/sign-up','/api/auth/sign-in/email','/api/content/dev/workspaces/nope','/api/auth/google/callback/extra'])
  assert.equal(classifyContentOwnerReleasePath(path),'deny',path);
});
test('release rejects preview, shared, misconfigured and pooled DB targets before opening a connection',()=>{
 const role='content_dev_reader_v2';
 const testUri=uri(role);
 assert.equal(getContentOwnerReleaseDbHost(env),fakeHost);
 assert.equal(parseContentHostedDbConfig(testUri,role,env).ssl.servername,fakeHost);
 assert.throws(()=>parseContentHostedDbConfig(uri(role,CONTENT_HOSTED_DEV_DB_HOST),role,env));
 assert.throws(()=>parseContentHostedDbConfig(uri(role,CONTENT_HOSTED_DEV_DB_HOST),role,{...env,CONTENT_OWNER_RELEASE_ENABLED:'false'}));
 assert.throws(()=>parseContentHostedDbConfig(testUri,role,{...env,CONTENT_OWNER_NEON_DB_HOST:CONTENT_HOSTED_DEV_DB_HOST}));
 assert.equal(getContentOwnerReleaseDbHost({...env,CONTENT_OWNER_NEON_DB_HOST:fakeHost.replace('.c-','-pooler.c-')}),null);
 assert.equal(parseContentHostedPlanConnection({...env,CONTENT_HOSTED_DEV_PLAN_DATABASE_URL:uri('content_dev_job_plan_worker_v1')}).host,fakeHost);
 assert.throws(()=>parseContentHostedPlanConnection({...env,CONTENT_HOSTED_DEV_PLAN_DATABASE_URL:uri('content_dev_job_plan_worker_v1',CONTENT_HOSTED_DEV_DB_HOST)}));
});
test('public automatic mode is independently disabled and does not scope to an alternate tenant',()=>{
 assert.equal(getContentGeminiPublicScope(env)?.principalId,id);
 assert.equal(getContentGeminiPublicScope({...env,CONTENT_DEV_PUBLIC_AUTO_ENABLED:'false'}),null);
 assert.equal(getContentGeminiPublicScope({...env,CONTENT_OWNER_NEON_DB_HOST:undefined}),null);
});
test('production identity admits only the verified BOLEHEJAS user, never an alternate account',async()=>{
 const base={enabled:true,target:'production',ownerRelease:true,authOrigin:'https://frdzdmpeokwubqwdzitn.supabase.co',allowedAuthId:id,allowedEmail:'bolehejassolutions@gmail.com'};
 const req=new Request('https://broscontent.bolehejas.com/content/dev');
 const user={id,email:base.allowedEmail,role:'authenticated',is_anonymous:false,email_confirmed_at:'2025-01-01T00:00:00Z'};
 const run=(cfg,actor)=>createContentSupabaseRehearsalIdentity(cfg,async()=>({getUser:async()=>({data:{user:actor}})}))(req);
 assert.deepEqual(await run(base,user),{id,email:user.email});
 assert.equal(await run({...base,ownerRelease:false},user),null);
 assert.equal(await run(base,{...user,email:'other@example.com'}),null);
 assert.equal(await run(base,{...user,id:'8ae086ff-3f10-4863-b5e7-4b67e062024d'}),null);
});
