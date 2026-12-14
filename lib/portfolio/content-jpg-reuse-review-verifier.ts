import { createHash, verify, type KeyObject } from 'node:crypto';
import { checksMatch, exactJpgReuse, jpgReuseBytes, jpgReuseKeyId, jpgReusePayloadFields, jpgReuseScopeFields,
  pinnedJpgReuseScope, type JpgReuseScope } from './content-jpg-reuse-review-contract.ts';
const exact=(v:unknown,f:readonly string[]):v is Record<string,unknown> =>
  !!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&Reflect.ownKeys(v).length===f.length&&
  f.every(k=>{const d=Object.getOwnPropertyDescriptor(v,k);return d?.enumerable&&Object.hasOwn(d,'value');});
const instant=(v:unknown)=>{
  if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v))return NaN;
  const t=Date.parse(v);return Number.isFinite(t)&&new Date(t).toISOString()===v?t:NaN;
};
export function verifyExactOriginalJpgReview(raw:string,input:Readonly<{
  environment:string;host:string;scope:JpgReuseScope;ownerKey:KeyObject;
  now:number;renditionVerified:boolean;
}>) {
  try {
    if(raw.length>4096||input.environment!=='preview'||input.host!==exactJpgReuse.previewHost||
       input.renditionVerified!==true||!Number.isFinite(input.now)||input.ownerKey.type!=='public'||
       input.ownerKey.asymmetricKeyType!=='ed25519') return null;
    const receipt:unknown=JSON.parse(raw);
    if(!exact(receipt,['keyId','payload','signature'])||!exact(receipt.payload,jpgReusePayloadFields))return null;
    const {keyId,signature,payload:p}=receipt,expected=pinnedJpgReuseScope(input.scope);
    if(typeof keyId!=='string'||!jpgReuseKeyId.test(keyId)||typeof signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signature)||
       p.purpose!=='DEMAND_JPG_PREVIEW_REVIEW_ONLY'||!checksMatch(p.checks)||
       !jpgReuseScopeFields.every(k=>p[k]===expected[k]))return null;
    const keyFingerprint=createHash('sha256').update(input.ownerKey.export({type:'spki',format:'der'})).digest('hex');
    const at=instant(p.approvedAt),expires=instant(p.expiresAt);
    if(keyId!=='content-owner-'+keyFingerprint.slice(0,24)||!Number.isFinite(at)||!Number.isFinite(expires)||
       at>input.now||expires<=input.now||expires<=at||expires-at>3600000||expires>Date.parse(exactJpgReuse.expiresAt)||
       !verify(null,jpgReuseBytes(keyId,p),input.ownerKey,Buffer.from(signature,'base64url')))return null;
    return Object.freeze({status:'SIGNED_JPG_REVIEW_ONLY' as const,expiresAt:p.expiresAt,reviewOnly:true as const,
      metaUploadAllowed:false as const,campaignExecutionAllowed:false as const,activationAuthorized:false as const,spendAuthorized:false as const});
  } catch {return null;}
}
