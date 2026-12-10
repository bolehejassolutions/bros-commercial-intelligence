import {createPausedCampaignService} from './meta-paused-campaign-service.ts';
import {createReviewScopedDurableJournal} from './review-scoped-durable-journal.ts';
import type {PilotScope,PilotTransaction} from './meta-pilot-ledger.ts';

type Inputs=Omit<Parameters<typeof createPausedCampaignService>[0],'ledger'|'singlePlanJournalOnly'|'journalProbeOnly'|'application'>
  & {transaction:PilotTransaction;grant:PilotScope & {planSha256:string;appendUntil:string}};

/** Preparation only. The deployed Preview does not construct this adapter.
 * Requires independent execution authorization, creative proof and an approved writer role.
 * There is deliberately no activate, budget edit, or retry-POST method. */
export function createBoundedPausedTrial({transaction,grant,...deps}:Inputs){
  const sealed=Object.freeze({...grant});
  function exactScope(scope:PilotScope,hash:string){
    if(scope.tenantId!==sealed.tenantId||scope.principalId!==sealed.principalId||hash!==sealed.planSha256)
      throw Error('SINGLE_PAUSED_PLAN_REQUIRED');
  }
  const service=createPausedCampaignService({...deps,application:'demand',singlePlanJournalOnly:true,ledger:(scope,hash)=>{
    exactScope(scope,hash);
    return createReviewScopedDurableJournal(transaction,scope,hash,sealed,deps.now);
  }});
  return {
    stage(scope:PilotScope,draft:unknown,hash:string){
      exactScope(scope,hash);
      const at=deps.now(),expires=Date.parse(sealed.appendUntil);
      if(!Number.isFinite(at)||!Number.isFinite(expires)||new Date(expires).toISOString()!==sealed.appendUntil||
         at>=expires||expires-at>86400000)throw Error('SINGLE_PAUSED_WINDOW_CLOSED');
      return service.stage(scope,draft,hash,'CREATE_PAUSED_ONLY');
    },
    reconcile(scope:PilotScope,draft:unknown,hash:string){
      exactScope(scope,hash);
      return service.reconcile(scope,draft,hash,'RECONCILE_PAUSED_ONLY');
    },
  };
}