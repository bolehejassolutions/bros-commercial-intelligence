import {exactJpgReuse} from '../portfolio/content-jpg-reuse-review-contract.ts';
import {createBoundedPausedTrial} from './bounded-paused-trial.ts';
import {readDurableJournalRegistration,type DurableJournalPreflight} from './hosted-durable-journal-preflight.ts';
import {preparePausedCampaignPlan,restorePausedCampaignPlan,demandCampaignBudgetCap,type PausedCampaignPlan} from './meta-paused-campaign-plan.ts';
import type {PilotScope,PilotTransaction} from './meta-pilot-ledger.ts';
import type {verifyPausedJpgCreativeApproval} from './paused-jpg-creative-approval.ts';

const purpose='DEMAND_STANDALONE_PREVIEW_SINGLE_PAUSED_ONLY';
const maxWindow=30*60*1000;
const operationMs=45000;
const preWriteReserveMs=20000; // Meta create has a 16s transport timeout.
const hex=/^[a-f0-9]{64}$/;
const instant=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v?Date.parse(v):NaN;
type Operation='stage'|'reconcile';
type Request=Readonly<{operation:Operation;host:string;scope:PilotScope;draft:unknown;hash:string;startedAt?:number;reauthorize:()=>Promise<void>}>;
type Deps=Readonly<{environment:NodeJS.ProcessEnv;enabled:()=>boolean;now:()=>number;
  transaction: (scope:PilotScope,hash:string)=>PilotTransaction;
  inspectJournal:(scope:PilotScope,hash:string)=>Promise<DurableJournalPreflight>;
  verifyJpg:(scope:PilotScope,plan:PausedCampaignPlan)=>ReturnType<typeof verifyPausedJpgCreativeApproval>;
  transport?:typeof fetch;
  stageTiming?:(stage:string,ms:number)=>void}>;

function approved(env:NodeJS.ProcessEnv,scope:PilotScope,hash:string,now:number){
  const raw=env.BROS_DEMAND_STANDALONE_EXECUTION_REGISTRATION;
  if(env.VERCEL_ENV!=='preview'||env.BROS_DEMAND_STANDALONE_EXECUTION!=='owner-approved-v1'||
     env.BROS_DEMAND_META_PAUSED_CREATE!=='operator-approved-v1'||
     env.BROS_DEMAND_META_PAUSED_APPROVED_PLAN_SHA256!==hash||
     env.BROS_DEMAND_META_CREATOR_LEDGER!=='reviewed-v1'||
     !raw||raw.length>2048||!hex.test(hash)||hash===exactJpgReuse.planSha256)return null;
  try{
    const r=JSON.parse(raw);
    if(!r||typeof r!=='object'||Array.isArray(r)||
       Object.keys(r).sort().join(',')!=='appendEvidenceSha256,expiresAt,planSha256,principalId,purpose,registeredAt,tenantId'||
       r.purpose!==purpose||r.tenantId!==scope.tenantId||r.principalId!==scope.principalId||r.planSha256!==hash||
       typeof r.appendEvidenceSha256!=='string'||!hex.test(r.appendEvidenceSha256)||/^0+$/.test(r.appendEvidenceSha256))return null;
    const from=instant(r.registeredAt),until=instant(r.expiresAt);
    if(!Number.isFinite(from)||!Number.isFinite(until)||from>now||until<=now||until-from>maxWindow)return null;
    const journal=readDurableJournalRegistration(env.BROS_DEMAND_DURABLE_JOURNAL_REGISTRATION,scope,hash,now);
    if(!journal||Date.parse(journal.appendUntil)<until)return null;
    return {appendUntil:r.expiresAt as string,evidence:r.appendEvidenceSha256 as string};
  }catch{return null;}
}

export function hasStandalonePausedExecutionConfiguration(env:NodeJS.ProcessEnv,host:string,scope:PilotScope,hash:string,now:number){
  return host===exactJpgReuse.previewHost&&!!approved(env,scope,hash,now);
}

/** Standalone protected Preview only. No caller receipt/approval, no generic enablement,
 * no BCI/Production route, no creative resubmit, activation or budget mutation. */
export function createHostedSinglePausedExecution(deps:Deps){
  return async (req:Request)=>{
    if(req.host!==exactJpgReuse.previewHost||!deps.enabled())return null;
    const snapshot=approved(deps.environment,req.scope,req.hash,deps.now());
    if(!snapshot)return null;
    const cap=demandCampaignBudgetCap(deps.environment);
    const plan=(req.operation==='stage'?preparePausedCampaignPlan:restorePausedCampaignPlan)(req.scope,req.draft,cap,deps.now());
    if(plan.planSha256!==req.hash||plan.imageHash!==exactJpgReuse.imageHash||plan.accountId!==exactJpgReuse.accountId)
      throw Error('SINGLE_PAUSED_PLAN_REQUIRED');
    const now=deps.now();
    const deadline=Math.min(now,req.startedAt??now)+operationMs;
    const requireTime=(reserve=0)=>{
      const at=deps.now();
      if(!Number.isFinite(deadline)||!Number.isFinite(at)||at+reserve>=deadline)throw Error('PAUSED_OPERATION_TIME_BUDGET_EXHAUSTED');
    };
    const timed=async<T>(name:string,fn:()=>Promise<T>)=>{
      const start=deps.now();
      try{return await fn();}finally{deps.stageTiming?.(name,Math.max(0,deps.now()-start));}
    };
    const transport:typeof fetch=(input,init)=>{
      requireTime();
      const limit=AbortSignal.timeout(Math.max(1,deadline-deps.now()));
      return (deps.transport??fetch)(input,{...init,signal:init?.signal?AbortSignal.any([init.signal,limit]):limit});
    };
    const reauthorize=async()=>{
      await req.reauthorize();
      const current=approved(deps.environment,req.scope,req.hash,deps.now());
      if(!deps.enabled()||!current||current.appendUntil!==snapshot.appendUntil||current.evidence!==snapshot.evidence)
        throw Error('SINGLE_PAUSED_WINDOW_CLOSED');
      requireTime();
    };
    requireTime();
    await reauthorize();
    const journal=await timed('journal-preflight',()=>deps.inspectJournal(req.scope,req.hash));
    if(journal.status!=='READ_ONLY_WRITER_PREFLIGHT_PASS'||journal.writeEnabled!==false||
       journal.durableAppendVerified!==false||journal.providerExecutionVerified!==false)throw Error('DURABLE_WRITER_PREFLIGHT_UNVERIFIED');
    await reauthorize();
    const adapter=createBoundedPausedTrial({environment:deps.environment,reauthorize,now:deps.now,
      grant:{...req.scope,planSha256:req.hash,appendUntil:snapshot.appendUntil},
      transaction:deps.transaction(req.scope,req.hash),transport,
      beforeIntent:()=>requireTime(preWriteReserveMs),beforeProviderWrite:()=>requireTime(preWriteReserveMs),
      verifyJpgEligibilityForPlan:(scope,plan)=>timed('jpg-proof',async()=>{
        requireTime();
        const proof=await deps.verifyJpg(scope,plan);
        requireTime();
        return proof;
      })});
    return req.operation==='stage'?timed('stage',()=>adapter.stage(req.scope,req.draft,req.hash))
      :timed('reconcile',()=>adapter.reconcile(req.scope,req.draft,req.hash));
  };
}
