/** Preview transport. Keep references transient and out of URLs and storage. */
export type DirectDraft = Readonly<{campaignId:string; product:string; objective:string; status:"draft"}>;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const id = (v:unknown):v is string => typeof v==="string"&&UUID.test(v);
export const DIRECT_WAIT_MS=90_000;
const TAG="bros-content-direct/v1";
type Kind="ready"|"draft"|"received";
const asRecord=(v:unknown):Record<string,unknown>|null =>
  v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;

export function approvedOrigin(value?:string):string|null {
  if(!value)return null;
  try {
    const url=new URL(value);
    return url.protocol==="https:"&&value===url.origin?url.origin:null;
  } catch { return null; }
}
export function selectDirectDraft(value:unknown):DirectDraft|null {
  const x=asRecord(value);
  if(!x||!id(x.campaignId)||x.status!=="draft"||typeof x.product!=="string"||
     !x.product.trim()||x.product.length>200||typeof x.objective!=="string"||x.objective.length>2000)return null;
  return {campaignId:x.campaignId,product:x.product.trim(),objective:x.objective.trim(),status:"draft"};
}
export function draftFromWorkspace(c: unknown, workspace: string): DirectDraft|null {
  const x=asRecord(c);
  if(!x||!id(workspace)||x.workspace_id!==workspace)return null;
  return selectDirectDraft({campaignId:x.id,product:x.product_service,objective:x.objective,status:x.status});
}
export function directMessage(kind:Kind, nonce:string, draft?:DirectDraft) {
  return kind==="draft"?{tag:TAG,kind,nonce,draft}:{tag:TAG,kind,nonce};
}
export function directEvent(event:Pick<MessageEvent,"origin"|"source"|"data">, peer:MessageEventSource,
  origin:string, nonce:string, kind:Kind):boolean {
  if(!id(nonce)||event.source!==peer||event.origin!==origin)return false;
  const x=asRecord(event.data);
  return !!x&&x.tag===TAG&&x.nonce===nonce&&x.kind===kind;
}
/** Must be invoked from a user click; delivers only whitelisted fields. */
export function openDirectDraft(draft:DirectDraft, target:string, onResult:(result:"received"|"failed")=>void):()=>void {
  const payload=selectDirectDraft(draft);
  if(!payload||!approvedOrigin(target)||target===window.location.origin){onResult("failed");return ()=>{};}
  const nonce=crypto.randomUUID();
  const child=window.open(new URL("/#bros-draft="+nonce,target).href,"_blank");
  if(!child){onResult("failed");return ()=>{};}
  let sent=false;
  let finished=false;
  function stop(){
    if(finished)return false;
    finished=true;window.removeEventListener("message",onMessage);window.clearTimeout(timer);return true;
  }
  function onMessage(e:MessageEvent) {
    if(directEvent(e,child!,target,nonce,"ready")){
      sent=true;child!.postMessage(directMessage("draft",nonce,payload!),target);
    }else if(sent&&directEvent(e,child!,target,nonce,"received")&&stop()){
      onResult("received");
    }
  }
  const timer=window.setTimeout(()=>{if(stop())onResult("failed");},DIRECT_WAIT_MS);
  window.addEventListener("message",onMessage);
  return ()=>{stop();};
}
/** Mount only after standard DEMAND operator session is verified. */
export function receiveDirectDraft(source:string,onDraft:(draft:DirectDraft)=>void):()=>void {
  const nonce=new URLSearchParams(window.location.hash.slice(1)).get("bros-draft");
  const peer=window.opener as Window|null;
  if(!id(nonce)||!peer||!approvedOrigin(source)||source===window.location.origin)return ()=>{};
  const onMessage=(e:MessageEvent)=>{
    if(!directEvent(e,peer,source,nonce,"draft"))return;
    const value=selectDirectDraft(e.data.draft);
    if(!value)return;
    stop();
    onDraft(value);
    peer.postMessage(directMessage("received",nonce),source);
    window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search);
    window.opener=null;
  };
  const timer=window.setTimeout(()=>stop(),DIRECT_WAIT_MS);
  const stop=()=>{window.clearTimeout(timer);window.removeEventListener("message",onMessage);};
  window.addEventListener("message",onMessage);
  peer.postMessage(directMessage("ready",nonce),source);
  return stop;
}
