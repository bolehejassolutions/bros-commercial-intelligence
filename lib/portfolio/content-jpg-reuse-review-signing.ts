import type { ContentReviewerKey } from './content-review-signing.ts';
import { checksMatch, exactJpgReuse, jpgReuseBytes, jpgReuseKeyId, jpgReuseChecks, pinnedJpgReuseScope, type JpgReuseScope } from './content-jpg-reuse-review-contract.ts';

const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
/** Browser helper for the already-enrolled, non-exportable CONTENT owner key.
 * Original JPEG remains local; the only output is a review-only receipt.
 */
export async function signExactOriginalJpgReview(key:ContentReviewerKey, scope:JpgReuseScope,
  original:Uint8Array, confirmedChecks:readonly string[], now=Date.now()) {
  const pin=pinnedJpgReuseScope(scope), deadline=Date.parse(exactJpgReuse.expiresAt);
  if(!checksMatch(confirmedChecks)||!jpgReuseKeyId.test(key.keyId)||key.privateKey.extractable||
     key.privateKey.algorithm.name!=='Ed25519'||!Number.isFinite(now)||now>=deadline||
     original.byteLength!==339780||original[0]!==255||original[1]!==216)throw Error('JPG_REUSE_REVIEW_INCOMPLETE');
  const digest=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(original))));
  if(digest!==pin.sourceSha256)throw Error('JPG_REUSE_REVIEW_BYTES_CHANGED');
  const payload={purpose:'DEMAND_JPG_PREVIEW_REVIEW_ONLY',...pin,
    approvedAt:new Date(now).toISOString(),expiresAt:new Date(Math.min(deadline,now+3600000)).toISOString(),
    checks:[...jpgReuseChecks]};
  const signature=btoa(Array.from(new Uint8Array(await crypto.subtle.sign('Ed25519',key.privateKey,
    jpgReuseBytes(key.keyId,payload))),b=>String.fromCharCode(b)).join('')).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
  return {keyId:key.keyId,payload,signature};
}
