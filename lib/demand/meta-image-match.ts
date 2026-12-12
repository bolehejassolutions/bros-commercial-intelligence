import { createHash } from "node:crypto";

export type MetaImageMatch = "EXACT_BYTES" | "DIFFERENT_BYTES" | "UNVERIFIED";
const hash=/^[a-f0-9]{64}$/;
const maxBytes=12*1024*1024;

/** Compare only a Meta-returned URL. No caller URL, credentials, redirects or unbounded body.
 * Meta may transcode images; different bytes are not proof of visual difference.
 */
export async function compareMetaImageBytes(raw:unknown,expectedSha256:string,fetchImage:typeof fetch=fetch):Promise<MetaImageMatch>{
  try{
    if(typeof raw!=="string" || raw.length>4096 || !hash.test(expectedSha256))return "UNVERIFIED";
    const url=new URL(raw);
    const trustedDomain=url.hostname.endsWith(".fbcdn.net")||url.hostname.endsWith(".fbsbx.com");
    if(url.protocol!=="https:"||!trustedDomain||url.username||url.password||url.port||url.hash)return "UNVERIFIED";
    const response=await fetchImage(url.href,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",
      referrerPolicy:"no-referrer",signal:AbortSignal.timeout(10000)});
    const size=response.headers.get("content-length");
    const mime=response.headers.get("content-type")?.split(";",1)[0]?.trim().toLowerCase();
    if(response.status!==200||!mime||!["image/png","image/jpeg","image/webp"].includes(mime)||!response.body||
       size!==null&&(!/^\d{1,9}$/.test(size)||Number(size)>maxBytes||Number(size)===0)){
      await response.body?.cancel().catch(()=>{});return "UNVERIFIED";
    }
    const reader=response.body.getReader(), digest=createHash("sha256");let actual=0;
    try{
      for(;;){const chunk=await reader.read();if(chunk.done)break;
        actual+=chunk.value.byteLength;if(actual>maxBytes)return "UNVERIFIED";digest.update(chunk.value);}
      if(!actual)return "UNVERIFIED";
      // Content-Length may describe encoded response bytes; compare bytes returned by fetch.
      return digest.digest("hex")===expectedSha256?"EXACT_BYTES":"DIFFERENT_BYTES";
    }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
  }catch{return "UNVERIFIED";}
}

/** Same restricted CDN policy, but retain bounded JPEG bytes for exact rendition verification. */
export async function readMetaJpegBytes(raw:unknown,fetchImage:typeof fetch=fetch):Promise<Buffer|null>{
  try{
    if(typeof raw!=="string"||raw.length>4096)return null;
    const url=new URL(raw);
    if(url.protocol!=="https:"||!(url.hostname.endsWith(".fbcdn.net")||url.hostname.endsWith(".fbsbx.com"))||url.username||url.password||url.port||url.hash)return null;
    const response=await fetchImage(url.href,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(10000)});
    const size=response.headers.get("content-length");
    if(response.status!==200||response.headers.get("content-type")?.split(";",1)[0]?.trim().toLowerCase()!=="image/jpeg"||!response.body||
       size!==null&&(!/^\d{1,9}$/.test(size)||Number(size)>maxBytes||Number(size)===0)){
      await response.body?.cancel().catch(()=>{});return null;
    }
    const reader=response.body.getReader(),chunks:Buffer[]=[];let actual=0;
    try{
      for(;;){const chunk=await reader.read();if(chunk.done)break;actual+=chunk.value.byteLength;if(actual>maxBytes)return null;chunks.push(Buffer.from(chunk.value));}
      return actual?Buffer.concat(chunks,actual):null;
    }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
  }catch{return null;}
}
