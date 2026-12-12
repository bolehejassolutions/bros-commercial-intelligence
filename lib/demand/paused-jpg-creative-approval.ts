import {verify} from 'node:crypto';
import {demandContentReusePublicKey} from './content-creative-reader.ts';
import {inspectIccOnlyRendition} from './meta-rendition-review.ts';
import {exactJpgReuse,pinnedJpgReuseScope,type JpgReuseScope} from '../portfolio/content-jpg-reuse-review-contract.ts';

const fields=['purpose','tenantId','reviewerId','asset','planSha256','imageHash','sourceSha256','renditionSha256',
  'accountId','previewHost','issuedAt','expiresAt'] as const;
type Payload=Readonly<Record<typeof fields[number],string>>;
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>
  !!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&
  Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function instant(v:string){
  const parsed=Date.parse(v);
  return Number.isFinite(parsed)&&new Date(parsed).toISOString()===v?parsed:NaN;
}
/** Distinct domain from the JPG review receipt and separate from the operation approval. */
export function pausedJpgCreativeApprovalBytes(payload:Payload){
  return Buffer.from(JSON.stringify(['BROS_DEMAND_PAUSED_JPG_CREATIVE_APPROVAL_V1',...fields.map(k=>payload[k])]));
}

/** Server-owned, exact-plan registration only. Never construct from a request or
 * derive it from the submitted receipt. A new registration is not operation approval. */
export type FreshJpgPlanRegistration=Readonly<JpgReuseScope & {
  planSha256:string;registeredAt:string;expiresAt:string;
}>;

type TrustedContext=Readonly<{
  environment:string;host:string;scope:JpgReuseScope;
  planSha256:string;accountId:string;imageHash:string;
  // Must come from separate server-side enrolment for creative approval, not the review key registry.
  creativeApprovalPublicKey?:string;
  freshPlanRegistration?:FreshJpgPlanRegistration;
  now:()=>number;
  readExactRendition:(reference:Readonly<{accountId:string;imageHash:string}>)=>Promise<{source:Buffer;rendition:Buffer}>;
}>;

/** Unwired verifier for one reviewed JPG and one Preview plan. No issuer, provider write, or launch. */
export async function verifyPausedJpgCreativeApproval(raw:string,ctx:TrustedContext){
  try{
    if(ctx.environment!=='preview'||ctx.host!==exactJpgReuse.previewHost||
       ctx.accountId!==exactJpgReuse.accountId||
       ctx.imageHash!==exactJpgReuse.imageHash||typeof raw!=='string'||raw.length>4096)return null;
    const stamp=ctx.now();
    let expected:Omit<Payload,'purpose'|'issuedAt'|'expiresAt'>=pinnedJpgReuseScope(ctx.scope);
    let registrationStart=-Infinity;
    let registrationEnd=Date.parse(exactJpgReuse.expiresAt);
    const registration=ctx.freshPlanRegistration;
    if(registration!==undefined){
      if(!exact(registration,['tenantId','reviewerId','planSha256','registeredAt','expiresAt'])||
         registration.tenantId!==ctx.scope.tenantId||registration.reviewerId!==ctx.scope.reviewerId||
         typeof registration.planSha256!=='string'||!/^[a-f0-9]{64}$/.test(registration.planSha256)||
         registration.planSha256===exactJpgReuse.planSha256||
         typeof registration.registeredAt!=='string'||typeof registration.expiresAt!=='string')return null;
      registrationStart=instant(registration.registeredAt);
      registrationEnd=instant(registration.expiresAt);
      if(![registrationStart,registrationEnd,stamp].every(Number.isFinite)||
         registrationStart<Date.parse(exactJpgReuse.expiresAt)||registrationStart>stamp||
         registrationEnd<=stamp||registrationEnd-registrationStart>86400000)return null;
      expected={...expected,planSha256:registration.planSha256};
    }
    if(ctx.planSha256!==expected.planSha256||!Number.isFinite(stamp)||stamp>=registrationEnd)return null;
    const signed:unknown=JSON.parse(raw);
    const key=demandContentReusePublicKey(ctx.creativeApprovalPublicKey);
    if(!key||!exact(signed,['payload','signature'])||!exact(signed.payload,fields)||
       typeof signed.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signed.signature)||
       !fields.every(k=>typeof (signed.payload as Record<string,unknown>)[k]==='string'))return null;
    const p=signed.payload as Payload;
    if(p.purpose!=='PAUSED_JPG_CREATIVE_ELIGIBILITY_ONLY'||!Object.entries(expected).every(([k,v])=>p[k as keyof Payload]===v))return null;
    const issued=instant(p.issuedAt),expires=instant(p.expiresAt),now=ctx.now();
    if(![issued,expires,now].every(Number.isFinite)||issued>now||issued<registrationStart||now<stamp||expires<=now||
       expires-issued>3600000||expires>registrationEnd||
       !verify(null,pausedJpgCreativeApprovalBytes(p),key,Buffer.from(signed.signature,'base64url')))return null;
    // No provider/media reads until the signed approval, owner, account, and exact plan match.
    const bytes=await ctx.readExactRendition({accountId:expected.accountId,imageHash:expected.imageHash});
    const matched=inspectIccOnlyRendition(bytes.source,bytes.rendition);
    const after=ctx.now();
    if(!matched||matched.sourceSha256!==expected.sourceSha256||matched.renditionSha256!==expected.renditionSha256||
       !Number.isFinite(after)||after<now||after>=expires)return null;
    return Object.freeze({state:'PAUSED_JPG_CREATIVE_ELIGIBILITY_VERIFIED' as const,planSha256:expected.planSha256,
      imageHash:expected.imageHash,expiresAt:p.expiresAt,creationAuthorized:false as const,
      activationAuthorized:false as const,spendAuthorized:false as const});
  }catch{return null;}
}