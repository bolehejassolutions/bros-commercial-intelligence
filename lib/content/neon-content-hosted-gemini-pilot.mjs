import {isDeepStrictEqual} from 'node:util';
import {createContentGeminiDevGenerator} from './neon-content-gemini-dev.ts';
import {createContentCampaignPlanner} from './neon-content-generation-orchestrator.ts';

// Deliberately test-only. No arbitrary brief, account or workspace data goes to the free API.
export const contentGeminiPilotTenant = '251dd373-0dc3-4d59-8c9b-ab8b3df6004e';
export const contentGeminiPilotBrief = Object.freeze({
 product_service:'Semak labuh kelim kain',
 description:'Situasi rekaan: semak labuh kelim sebelum menjahit.',
 audience:'Pelanggan jahitan',problem:'Bimbang kelim tidak sama panjang.',
 objective:'Tunjuk cara semak labuh kelim tanpa mendesak pelanggan.',
 duration_days:1,platforms:Object.freeze(['instagram']),
});
export const contentGeminiPilotDNA = Object.freeze({
 brand_name:'Kedai Jahit Rekaan',audience:Object.freeze({segment:'Pelanggan jahitan'}),
});

export function createHostedContentGeminiPilot(env, tenantId, transport=fetch) {
 if (env?.VERCEL_ENV === 'production' || env?.CONTENT_HOSTED_DEV_WORKER_ENABLED !== 'true' ||
     env?.CONTENT_HOSTED_DEV_GEMINI_PILOT !== 'true' || tenantId !== contentGeminiPilotTenant)
  throw new Error('Gemini synthetic rehearsal not enabled');
 const generate=createContentGeminiDevGenerator({
  enabled:true,dataMode:'synthetic-only',apiKey:env.CONTENT_HOSTED_DEV_GEMINI_FREE_TIER_API_KEY,
 },transport);
 const plan=createContentCampaignPlanner(generate);
 return async (savedBrief,savedDNA)=>{
  if (!isDeepStrictEqual(savedBrief,contentGeminiPilotBrief) || !isDeepStrictEqual(savedDNA,contentGeminiPilotDNA))
   throw new Error('Only the pinned synthetic pilot input is eligible');
  return plan(structuredClone(contentGeminiPilotBrief),structuredClone(contentGeminiPilotDNA));
 };
}
