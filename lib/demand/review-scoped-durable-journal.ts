import { createPilotLedger, type PilotScope, type PilotTransaction } from "./meta-pilot-ledger.ts";
import type { Step, StepResult } from "./meta-pilot-policy.ts";

export const reviewedPlanWriterRole = "bros_demand_paused_plan_writer" as const;
type Grant = PilotScope & Readonly<{planSha256:string;appendUntil:string}>;
const allowedSteps = new Set<Step>(["campaign","adset","creative_a","ad_a"]);

/** Called only with independently approved server-side scope; does not provision or enable any writes.
 * Keep the same DB role for post-expiry readback, but deny all appends and provider callbacks. */
export function createReviewScopedDurableJournal(transaction:PilotTransaction, scope:PilotScope,
  planSha256:string, grant:Grant, now:()=>number=Date.now) {
  if(grant.tenantId!==scope.tenantId || grant.principalId!==scope.principalId ||
     grant.planSha256!==planSha256 || !/^[a-f0-9]{64}$/.test(planSha256))
    throw Error("EXACT_DURABLE_PLAN_REQUIRED");
  const expiry=Date.parse(grant.appendUntil);
  if(!Number.isFinite(expiry)||new Date(expiry).toISOString()!==grant.appendUntil)
    throw Error("DURABLE_JOURNAL_EXPIRY_INVALID");
  const allowAppend=()=>{
    const at=now(); if(!Number.isFinite(at)||expiry<=at||expiry-at>86400000)
      throw Error("DURABLE_JOURNAL_APPEND_NOT_AUTHORIZED");
  };
  const ledger = createPilotLedger(transaction,scope,{pausedCampaignPlanSha256:planSha256,
    journalRole:reviewedPlanWriterRole,recoverCampaign:true});
  return {
    snapshot:ledger.snapshot,
    recoveryState:ledger.recoveryState,
    async perform(step:Step,provider:()=>Promise<StepResult>){
      if(!allowedSteps.has(step))throw Error("DURABLE_JOURNAL_STEP_INVALID");
      allowAppend();
      return ledger.perform(step,async ()=>{
        allowAppend();
        const response=await provider();
        if(!response||Object.keys(response).length!==1||typeof response.id!=="string"||!/^\d{6,30}$/.test(response.id))
          throw Error("DURABLE_JOURNAL_PROVIDER_ID_REQUIRED");
        return {id:response.id};
      });
    },
    async confirmRecovered(step:Step,id:string,readBack:()=>Promise<void>){
      allowAppend();
      return ledger.confirmRecovered(step,id,async()=>{allowAppend();await readBack();allowAppend();});
    },
  };
}
