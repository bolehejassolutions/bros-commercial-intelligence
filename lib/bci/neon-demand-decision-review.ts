/** Read-only decision readiness for the exact historical DEMAND DEV receipt.
 * Never writes lineage, approves a decision or fetches a provider. */
import { interpretPersistedDemandMetaSignal } from "../demand/meta-persisted-signal.ts";
import { createAuthenticatedBciLineageReadback, type LineageTransaction } from "./neon-lineage-writer.ts";
import type { BciLineageProduct } from "./internal-lineage.ts";
import { parseDemandDecisionReview, type DemandDecisionReview } from "./demand-decision-review-contract.ts";
type Principal=Readonly<{userId:string;authenticated:true}>;
type Grant=Readonly<{principalId:string;tenantId:string;product:BciLineageProduct;active:true}>;
type Source=Parameters<typeof interpretPersistedDemandMetaSignal>[0];
type Deps=Readonly<{
  authenticate:()=>Promise<Principal|null>;
  membershipsFor:(id:string,product:BciLineageProduct)=>Promise<readonly Grant[]>;
  readReceipt:(tenantId:string,principalId:string)=>Promise<Source|null>;
  readbackTransaction:LineageTransaction;
}>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const deny=():never=>{throw Error("BCI_DEMAND_REVIEW_DENIED");};
export function createAuthenticatedDemandDecisionReview(deps:Deps) {
  if(!deps || [deps.authenticate,deps.membershipsFor,deps.readReceipt,deps.readbackTransaction]
    .some(fn=>typeof fn!=="function")) deny();
  return async ():Promise<DemandDecisionReview>=>{
    try {
      const principal=await deps.authenticate();
      if(!principal || principal.authenticated!==true || !uuid.test(principal.userId))return deny();
      const id=principal.userId;
      const resolve=async()=>{
        const g=await deps.membershipsFor(id,"demand");
        if(!Array.isArray(g)||g.length!==1||g[0].principalId!==id||g[0].active!==true||
          g[0].product!=="demand"||!uuid.test(g[0].tenantId))return deny();
        return g[0].tenantId;
      };
      const tenant=await resolve();
      const source=await deps.readReceipt(tenant,id);
      if(!source || source.tenantId!==tenant)return deny();
      const fixed=interpretPersistedDemandMetaSignal(source);
      const root=source.linkedCase?.caseId??null;
      const readback=createAuthenticatedBciLineageReadback({authenticate:deps.authenticate,
        membershipsFor:deps.membershipsFor,transaction:deps.readbackTransaction});
      // A missing/corrupt root is not a reviewable observation.
      const e=await readback({product:"demand",records:[fixed.evidence]});
      if(e.insertedIds.length!==0||e.replayedIds.length!==1||e.replayedIds[0]!==fixed.evidence.id)return deny();
      let signal:"confirmed"|"not_confirmed"="not_confirmed";
      try {
        const s=await readback({product:"demand",records:[fixed.evidence,fixed.signal]});
        if(s.insertedIds.length===0 && s.replayedIds.length===2 &&
          s.replayedIds.includes(fixed.evidence.id)&&s.replayedIds.includes(fixed.signal.id))signal="confirmed";
      } catch { /* Not confirmed does not mean absent or corrupt. Never repair or retry a write. */ }
      const after=await deps.readReceipt(tenant,id);
      if(!after||after.tenantId!==tenant||interpretPersistedDemandMetaSignal(after).sourceSha256!==fixed.sourceSha256||
         (after.linkedCase?.caseId??null)!==root)return deny();
      const fresh=await deps.authenticate();
      if(!fresh || fresh.authenticated!==true || fresh.userId!==id || await resolve()!==tenant)return deny();
      return parseDemandDecisionReview({scope:"internal-development",historical:true,
        periodStart:fixed.periodStart,periodEnd:fixed.periodEnd,observed:fixed.observed,
        evidenceRoot:"confirmed",signal,caseLink:root?"review":"not_linked",
        nextStep:signal==="not_confirmed"?"confirm_signal":root?"reconcile_paid_order":"review_case",
        providerAttested:false,actionAuthorized:false,outcomeVerified:false,learningRecorded:false,
        verifiedPaidOrders:null,verifiedCpaMinor:null,causalLift:null});
    } catch{return deny();}
  };
}