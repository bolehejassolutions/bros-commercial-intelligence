import 'server-only';
import {Pool} from 'pg';
import {getContentGeminiPublicScope, prepareContentPublicDispatch} from './neon-content-public-dispatch.ts';
import {createHostedPublicGeminiPlanner} from './neon-content-hosted-public-gemini.mjs';
import {parseContentHostedPlanConnection} from './neon-content-hosted-plan-connection.ts';
import {processReviewedContentJob} from './neon-content-reviewed-job.ts';

/** Checks configuration without opening the pool or contacting Gemini. */
export function createContentPublicRunner(env:NodeJS.ProcessEnv=process.env){
 const scope=getContentGeminiPublicScope(env);
 if(!scope)return null;
 try {
  const config=parseContentHostedPlanConnection(env);
  const planCampaign=createHostedPublicGeminiPlanner(env,scope.tenantId);
  const dispatch=prepareContentPublicDispatch(scope,async (jobId)=>{
   const pool=new Pool(config);
   try{await processReviewedContentJob({pool,tenantId:scope.tenantId,jobId,planCampaign});}
   finally{await pool.end();}
  });
  return {scope,dispatch};
 }catch{return null;}
}
