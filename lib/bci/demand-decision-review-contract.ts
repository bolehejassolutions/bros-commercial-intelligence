/** Safe, renderable historical review only; no identity, raw provider data or authority. */
export type DemandDecisionReview = Readonly<{
  scope: "internal-development"; historical: true; periodStart: string; periodEnd: string;
  observed: Readonly<{spendMinor:number; inlineLinkClicks:number; landingPageViews:number;
    metaAttributedPurchases:number; pixelPurchaseEvents:number}>;
  evidenceRoot: "confirmed"; signal: "confirmed"|"not_confirmed"; caseLink: "review"|"not_linked";
  nextStep: "confirm_signal"|"review_case"|"reconcile_paid_order";
  providerAttested: false; actionAuthorized: false; outcomeVerified: false;
  learningRecorded: false; verifiedPaidOrders: null; verifiedCpaMinor: null; causalLift: null;
}>;
const keys = (v:unknown, expected:readonly string[]): v is Record<string,unknown> => {
  if (!v || typeof v!=="object" || Array.isArray(v) ||
      ![Object.prototype,null].includes(Object.getPrototypeOf(v))) return false;
  const own=Reflect.ownKeys(v);
  return own.length===expected.length && own.every(k=>{
    if(typeof k!=="string" || !expected.includes(k)) return false;
    const d=Object.getOwnPropertyDescriptor(v,k);
    return !!d?.enumerable && Object.hasOwn(d,"value");
  });
};
const count=(v:unknown):v is number=>typeof v==="number" && Number.isSafeInteger(v) && v>=0;
const iso=(v:unknown):v is string=>typeof v==="string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString()===v;
const fields=["scope","historical","periodStart","periodEnd","observed","evidenceRoot","signal",
  "caseLink","nextStep","providerAttested","actionAuthorized","outcomeVerified","learningRecorded",
  "verifiedPaidOrders","verifiedCpaMinor","causalLift"] as const;
const metrics=["spendMinor","inlineLinkClicks","landingPageViews","metaAttributedPurchases","pixelPurchaseEvents"] as const;
export function parseDemandDecisionReview(v:unknown):DemandDecisionReview {
  if(!keys(v,fields) || v.scope!=="internal-development" || v.historical!==true ||
     !iso(v.periodStart) || !iso(v.periodEnd) || v.periodStart>=v.periodEnd ||
     !keys(v.observed,metrics) || !metrics.every(k=>count((v.observed as Record<string,unknown>)[k])) ||
     v.evidenceRoot!=="confirmed" || (v.signal!=="confirmed" && v.signal!=="not_confirmed") ||
     (v.caseLink!=="review" && v.caseLink!=="not_linked") ||
     v.nextStep!==(v.signal==="not_confirmed"?"confirm_signal":v.caseLink==="not_linked"?"review_case":"reconcile_paid_order") ||
     v.providerAttested!==false || v.actionAuthorized!==false || v.outcomeVerified!==false ||
     v.learningRecorded!==false || v.verifiedPaidOrders!==null || v.verifiedCpaMinor!==null || v.causalLift!==null)
    throw Error("BCI_DEMAND_REVIEW_DENIED");
  const r=v as unknown as DemandDecisionReview;
  return Object.freeze({...r,observed:Object.freeze({...r.observed})});
}