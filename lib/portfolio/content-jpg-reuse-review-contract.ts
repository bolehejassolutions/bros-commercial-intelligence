import { REGISTERED_JPG_PLAN_SHA256 } from '../demand/registered-jpg-plan-ref.ts';
export const exactJpgReuse = Object.freeze({
  asset:'bros-sell-saya-fikir-dulu-v01',
  planSha256:REGISTERED_JPG_PLAN_SHA256,
  imageHash:'52180a6b20a5780e9c340158c04ef475',
  sourceSha256:'c29639cc9f8b0168bf46c5746ae268420c682810cacb6634050830981f63bae6',
  renditionSha256:'dc3eb53c7e177c9cf35727bd0aae81ac142919c9a4e1b3686bc5f691eac730fb',
  accountId:'act_1997776120879476',
  previewHost:'bros-demand-git-work-demand-stan-f89682-bolehejassolutions-8492.vercel.app',
  expiresAt:'2026-12-11T20:30:00.000Z',
} as const);
export const jpgReuseChecks=['ORIGINAL_AND_EDITORIAL','LOGO_AND_CLAIMS','AI_DISCLOSURE','DEMAND_REVIEW_ONLY'] as const;
export const jpgReuseScopeFields=['tenantId','reviewerId','asset','planSha256','imageHash','sourceSha256','renditionSha256','accountId','previewHost'] as const;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const jpgReuseKeyId=/^content-owner-[a-f0-9]{24}$/;
export const jpgReusePayloadFields=['purpose',...jpgReuseScopeFields,'approvedAt','expiresAt','checks'] as const;
export type JpgReuseScope=Readonly<{tenantId:string;reviewerId:string}>;
export function pinnedJpgReuseScope(scope:JpgReuseScope){
  if(![scope.tenantId,scope.reviewerId].every(v=>typeof v==='string'&&uuid.test(v)))throw Error('JPG_REUSE_SCOPE_INVALID');
  const {expiresAt:_expiresAt,...pinned}=exactJpgReuse;
  return {tenantId:scope.tenantId,reviewerId:scope.reviewerId,...pinned};
}
export function jpgReuseBytes(keyId:string,payload:Readonly<Record<string,unknown>>){
  return new TextEncoder().encode(JSON.stringify(['BROS_CONTENT_JPG_DEMAND_REVIEW_ONLY_V1',keyId,
    ...jpgReusePayloadFields.map(f=>payload[f])]));
}
export function checksMatch(checks:unknown) {
  return Array.isArray(checks)&&checks.length===jpgReuseChecks.length&&jpgReuseChecks.every((x,i)=>checks[i]===x);
}
