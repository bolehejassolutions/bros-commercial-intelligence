import {isDeepStrictEqual} from 'node:util';
import {contentGeminiPilotTenant as soleTenant} from './neon-content-hosted-gemini-pilot.mjs';
import {createContentGeminiDevGenerator} from './neon-content-gemini-dev.ts';
import {createContentCampaignPlanner} from './neon-content-generation-orchestrator.ts';

// Source checked unauthenticated on 7 Dec 2026. Only public launch-page facts.
// No links are fetched at runtime and an operator cannot provide arbitrary text.
export const publicSellFollowupV1=Object.freeze({
 source:'https://bros.bolehejas.com/',
 brief:Object.freeze({
  product_service:'BROS SELL',
  description:'Sistem jualan dengan panduan susulan yang ada tujuan.',
  audience:'Peniaga kecil',
  problem:'Pelanggan senyap selepas diberi harga.',
  objective:'Tunjuk cara membuat susulan tanpa mendesak pelanggan.',
  duration_days:1,
  platforms:Object.freeze(['instagram']),
 }),
});

export function createHostedPublicGeminiPlanner(env, tenantId, transport=fetch) {
 if (env?.VERCEL_ENV==='production' || env?.CONTENT_HOSTED_DEV_WORKER_ENABLED!=='true' ||
     env?.CONTENT_HOSTED_DEV_GEMINI_PUBLIC_ONLY!=='true' || tenantId!==soleTenant)
  throw new Error('Public-only Gemini Preview is disabled');
 const generate=createContentGeminiDevGenerator({
  enabled:true,dataMode:'reviewed-public-preset',apiKey:env.CONTENT_HOSTED_DEV_GEMINI_FREE_TIER_API_KEY,
 },transport);
 const plan=createContentCampaignPlanner(generate);
 return async (savedBrief,_privateDna,visual)=>{
  if(visual!==undefined || !isDeepStrictEqual(savedBrief,publicSellFollowupV1.brief))
   throw new Error('Select the unchanged public preset or use manual review');
  // Rebuild every input from reviewed constants. Never send workspace data,
  // identifiers, or user-supplied branding/creative settings, including to QC.
  return plan(structuredClone(publicSellFollowupV1.brief),{});
 };
}
