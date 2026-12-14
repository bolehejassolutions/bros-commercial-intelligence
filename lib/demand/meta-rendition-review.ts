import { createHash, verify } from "node:crypto";
import { demandContentReusePublicKey } from "./content-creative-reader.ts";

const SHA = /^[a-f0-9]{64}$/;
const IMAGE = /^[a-f0-9]{32}$/;
const MAX_BYTES = 12 * 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;
const TAG = Buffer.from("ICC_PROFILE\0", "ascii");
const keys = ["tenantId","accountId","planSha256","assetId","creativeVersion","uploadApprovalRef",
  "imageHash","sourceSha256","renditionSha256","expiresAt"] as const;

export type RenditionReview = Readonly<Record<(typeof keys)[number], string>>;
export type RenditionExpected = Omit<RenditionReview,"expiresAt">;
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const strict = (o: unknown, fields: readonly string[]): o is Record<string, unknown> =>
  o !== null && typeof o === "object" && Object.getPrototypeOf(o) === Object.prototype &&
  Object.keys(o).length === fields.length && fields.every(k => Object.hasOwn(o,k));

/** Offline evidence only: require exactly one injected, single-part ICC marker before the first
 * scan. Every other byte must match; never use this to accept loosely similar provider images. */
function stripSingleIcc(rendition: Buffer) {
  if (rendition.length < 32 || rendition.length > MAX_BYTES || rendition.readUInt16BE(0) !== 0xffd8 ||
      rendition.readUInt16BE(rendition.length - 2) !== 0xffd9) return null;
  let icc: [number,number] | undefined, scan = false;
  for (let p = 2; p + 4 <= rendition.length;) {
    const marker = rendition.readUInt16BE(p);
    if (marker === 0xffda) { scan = true; break; }
    if ((marker >>> 8) !== 0xff || (marker & 0xff) < 0xc0 || (marker & 0xff) === 0xff ||
        marker === 0xffd8 || marker === 0xffd9 || marker >= 0xffd0 && marker <= 0xffd7) return null;
    const end = p + 2 + rendition.readUInt16BE(p + 2);
    if (end < p + 4 || end >= rendition.length - 2) return null;
    if (marker === 0xffe2 && rendition.subarray(p + 4, p + 4 + TAG.length).equals(TAG)) {
      const start = p + 4 + TAG.length;
      if (icc || end - start < 130 || rendition[start] !== 1 || rendition[start + 1] !== 1 ||
          rendition.readUInt32BE(start + 2) !== end - start - 2 ||
          rendition.toString("ascii",start + 38,start + 42) !== "acsp") return null;
      icc = [p,end];
    }
    p = end;
  }
  if (!scan || !icc) return null;
  const source=Buffer.concat([rendition.subarray(0,icc[0]),rendition.subarray(icc[1])]);
  if(source.length<32)return null;
  return {source,addedIccBytes:icc[1]-icc[0]};
}

export function inspectIccOnlyRendition(source:Buffer,rendition:Buffer){
  const stripped=stripSingleIcc(rendition);
  if(!stripped||!stripped.source.equals(source))return null;
  return Object.freeze({sourceSha256:sha256(source),renditionSha256:sha256(rendition),addedIccBytes:stripped.addedIccBytes});
}

/** Recover source bytes ONLY when both independently pinned SHA-256 digests match.
 * The canonical original digest, not visual similarity or a caller digest, establishes identity. */
export function recoverPinnedIccOriginal(rendition:Buffer,sourceSha256:string,renditionSha256:string){
  if(!SHA.test(sourceSha256)||!SHA.test(renditionSha256)||rendition.length>MAX_BYTES||sha256(rendition)!==renditionSha256)return null;
  const stripped=stripSingleIcc(rendition);
  if(!stripped||sha256(stripped.source)!==sourceSha256)return null;
  return stripped.source;
}

export function renditionReviewBytes(p: RenditionReview) {
  return Buffer.from(JSON.stringify(["BROS_DEMAND_META_RENDITION_REVIEW_V1",...keys.map(k => p[k])]));
}

/** Validates a separate trusted review approval against independently supplied scope and
 * digests. The return value is not a campaign permission. No caller URL or network I/O. */
export function verifyMetaRenditionReview(
  receipt: string, publicKey: string | undefined, expected: RenditionExpected, now: number) {
  try {
    if (typeof receipt !== "string" || receipt.length > 4096 || !Number.isFinite(now)) return null;
    const key = demandContentReusePublicKey(publicKey);
    const e: unknown = JSON.parse(receipt);
    if (!key || !strict(e,["payload","signature"]) || !strict(e.payload,keys) ||
        typeof e.signature !== "string" || !/^[A-Za-z0-9_-]{86}$/.test(e.signature)) return null;
    const p = e.payload as RenditionReview;
    if (!keys.every(k => typeof p[k] === "string" && p[k].length <= 200 && p[k].length > 0) ||
        !keys.filter(k => k !== "expiresAt").every(k => p[k] === expected[k as keyof RenditionExpected]) ||
        !IMAGE.test(p.imageHash) || ![p.planSha256,p.sourceSha256,p.renditionSha256].every(x => SHA.test(x)) ||
        p.sourceSha256 === p.renditionSha256) return null;
    const expires = Date.parse(p.expiresAt);
    if (!Number.isFinite(expires) || new Date(expires).toISOString() !== p.expiresAt ||
        expires <= now || expires - now > DAY ||
        !verify(null,renditionReviewBytes(p),key,Buffer.from(e.signature,"base64url"))) return null;
    return Object.freeze({state:"META_RENDITION_REVIEW_ONLY" as const, imageHash:p.imageHash,
      sourceSha256:p.sourceSha256, renditionSha256:p.renditionSha256,
      creationAuthorized:false as const, activationAuthorized:false as const, spendAuthorized:false as const});
  } catch { return null; }
}
