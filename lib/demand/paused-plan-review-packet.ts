import type { PausedCampaignPlan } from "./meta-paused-campaign-plan.ts";

export const PAUSED_PLAN_TARGET = Object.freeze({country:"MY",ageMin:21,ageMax:45,
  placements:Object.freeze(["Facebook Feed","Instagram Feed"] as const), objective:"Website Purchase",cta:"Learn More"});

/** A local review packet, not an approval receipt or executable command. */
export function pausedPlanReviewPacket(plan:PausedCampaignPlan,blockers:readonly string[]) {
  if(plan.status!=="PAUSED"||!(/^[a-f0-9]{64}$/).test(plan.planSha256))throw Error("REVIEWED_PLAN_REQUIRED");
  return {
    format:"BROS_DEMAND_PAUSED_PLAN_REVIEW",version:1,reviewOnly:true,
    creationAuthorized:false,activationAuthorized:false,spendAuthorized:false,
    reference:plan.planSha256,name:plan.name,stateIfCreated:"PAUSED",
    budget:{currency:"MYR",lifetimeMinor:plan.budgetMinor},
    schedule:{timeZone:"Asia/Kuala_Lumpur",start:plan.startTime,end:plan.endTime,durationDays:plan.durationDays},
    target:PAUSED_PLAN_TARGET,
    creative:{imageReference:plan.imageHash,primaryText:plan.primaryText,headline:plan.headline,
      description:plan.description,destination:plan.landingUrl},
    blockers:[...new Set(blockers)],
  } as const;
}

export function serializePausedPlanReviewPacket(plan:PausedCampaignPlan,blockers:readonly string[]) {
  return JSON.stringify(pausedPlanReviewPacket(plan,blockers),null,2)+"\n";
}
