import {cookies} from 'next/headers';
import {Pool} from 'pg';
import {createContentCampaignDraftWriter} from '../../lib/content/neon-content-campaign-draft-writer.ts';
import {createContentTransaction} from '../../lib/content/neon-content-transaction.ts';
import {createContentWorkspaceIndexReader} from '../../lib/content/neon-content-workspace-index.ts';
import {createContentJobHistoryReader} from '../../lib/content/neon-content-generation-job-history-reader.ts';
import {createPooledContentJobSubmitter} from '../../lib/content/neon-content-generation-job-atomic-submission.ts';
import {createContentWorkspaceReader} from '../../lib/content/neon-content-workspace-reader.ts';

type FixtureRole = 'content_dev_reader_v2' | 'content_dev_draft_writer_v2';

// Test-only substitute for the upstream Neon Auth SDK transport. The normal
// page and route modules still validate this response with the SDK verifier.
export function getContentNeonAuth() {
  return {
    async getSession() {
      if (process.env.CONTENT_PG_INTEGRATION_CI !== 'disposable_only') return null;
      const token = (await cookies()).get('content-browser-fixture')?.value;
      if (!token) return null;
      const owner = process.env.CONTENT_BROWSER_OWNER_ID;
      const foreign = process.env.CONTENT_BROWSER_FOREIGN_ID;
      const userId = token === process.env.CONTENT_BROWSER_OWNER_SESSION ? owner
        : token === process.env.CONTENT_BROWSER_FOREIGN_SESSION ? foreign
        : undefined;
      return userId ? {data: {user: {id: userId}, session: {userId}}} : null;
    },
  };
}

function fixturePool(role: FixtureRole | 'content_dev_job_writer_v2' | 'content_dev_job_plan_worker_v1', connectionString: string | undefined) {
  const url = new URL(connectionString ?? '');
  if (
    process.env.CONTENT_PG_INTEGRATION_CI !== 'disposable_only'
    || url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1'
    || url.port !== '5432' || url.pathname !== '/bros_intelligence_dev'
    || url.username !== role || !url.password || url.search || url.hash
  ) {
    throw new Error('CONTENT browser tests require the disposable PostgreSQL fixture');
  }
  return new Pool({connectionString, max: 2, connectionTimeoutMillis: 5000});
}

export function createContentJobSubmitter(tenantId?:string) {
  const pool = fixturePool('content_dev_job_writer_v2', process.env.CONTENT_JOB_WRITER_DB_URL);
  return {submit: createPooledContentJobSubmitter(pool,tenantId), close: () => pool.end()};
}

export function createRestrictedContentAdapters(role: FixtureRole) {
  const pool = fixturePool(role, role === 'content_dev_reader_v2'
    ? process.env.CONTENT_READER_DB_URL : process.env.CONTENT_DRAFT_DB_URL);
  const transaction = createContentTransaction(pool);
  return {
    listJobs: role === 'content_dev_reader_v2' ? createContentJobHistoryReader(transaction) : null,
    readWorkspace: role === 'content_dev_reader_v2' ? createContentWorkspaceReader(transaction) : null,
    listWorkspaces: role === 'content_dev_reader_v2' ? createContentWorkspaceIndexReader(transaction) : null,
    createDraft: role === 'content_dev_draft_writer_v2' ? createContentCampaignDraftWriter(transaction) : null,
    close: () => pool.end(),
  };
}

import {processReviewedContentJob} from '../../lib/content/neon-content-reviewed-job.ts';
import {prepareContentPublicDispatch,contentOnlyTenant} from '../../lib/content/neon-content-public-dispatch.ts';
import {createHostedPublicGeminiPlanner} from '../../lib/content/neon-content-hosted-public-gemini.mjs';
import sample from './fixtures/gemini-free-synthetic.json';

export function createContentPublicRunner(){
 const principalId=process.env.CONTENT_BROWSER_OWNER_ID;
 if(process.env.CONTENT_PG_INTEGRATION_CI!=='disposable_only'||process.env.CONTENT_DEV_PUBLIC_AUTO_ENABLED!=='true'||!principalId)
  return null;
 const scope={principalId,tenantId:contentOnlyTenant};
 const dispatch=prepareContentPublicDispatch(scope,async jobId=>{
  const pool=fixturePool('content_dev_job_plan_worker_v1',process.env.CONTENT_JOB_PLAN_DB_URL);
  const planCampaign=createHostedPublicGeminiPlanner({
   CONTENT_HOSTED_DEV_WORKER_ENABLED:'true',CONTENT_HOSTED_DEV_GEMINI_PUBLIC_ONLY:'true',
   CONTENT_HOSTED_DEV_GEMINI_FREE_TIER_API_KEY:'AQ.synthetic_browser_fixture_key_only',
  },scope.tenantId,async (_url:string,options:{body:string})=>{
   if(options.body.includes('PRIVATE_BROWSER_SENTINEL')||!options.body.includes('BROS SELL'))
    throw new Error('Unsafe browser fixture request');
   const plan=options.body.includes('quality-control editor')?sample.qc:sample.output;
   return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(plan)}]}}]}));
  });
  try{await processReviewedContentJob({pool,tenantId:scope.tenantId,jobId,planCampaign});}
  finally{await pool.end();}
 });
 return {scope,dispatch};
}
