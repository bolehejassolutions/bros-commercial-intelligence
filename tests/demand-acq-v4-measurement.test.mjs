import test from 'node:test';
import assert from 'node:assert/strict';
import {planAcqV4Measurement} from '../lib/demand/acq-v4-measurement.ts';
const base={view:'acq-v4',source:'META_GRAPH_API_UNATTESTED',currency:'MYR',timezone:'Asia/Kuala_Lumpur',since:'2026-12-04',until:'2026-12-07',collectedAt:'2026-12-07T16:41:20.895Z'};
function report(overrides={},scope={}) {
 return {...base, ...scope, objects:[{kind:'campaign',id:'1001', insights:{state:'PROVIDER_ROW',linkClicks:105,landingPageViews:90,spend:22.5,purchases:null,conflictingPurchases:false,...overrides}}]};
}
test('traffic produces a bounded QA draft, not paid attribution or an action',()=>{
 const p=planAcqV4Measurement(report());
 assert.equal(p.check,'CHECKOUT_MEASUREMENT');
 assert.equal(p.baseline.landingPageViews,90);
 assert.equal(p.baseline.verifiedPaidOrders,null);
 assert.equal(p.status,'DRAFT_NOT_RUN');
 assert.equal(p.additionalBudgetMYR,0);
 assert.equal(p.executionAllowed,false);
 assert.match(p.protocol,/stop before payment/);
 assert.match(p.decisionRule,/Inconclusive/);
});
test('no report or wrong scope cannot generate a draft',()=>{
 assert.equal(planAcqV4Measurement(report({state:'NO_ROWS_NOT_ZERO'})),null);
 assert.equal(planAcqV4Measurement(report({}, {view:'acq-v3'})),null);
 assert.equal(planAcqV4Measurement({...base,objects:[]}),null);
});
test('ambiguous counts and conflicting purchase labels prompt measurement QA first',()=>{
 for(const m of [{landingPageViews:null},{landingPageViews:110},{linkClicks:0},{conflictingPurchases:true,purchases:5}]){
   const p=planAcqV4Measurement(report(m));
   assert.equal(p.check,'TRAFFIC_MEASUREMENT');
   assert.equal(p.baseline.verifiedPaidOrders,null);
 }
 assert.equal(planAcqV4Measurement(report({purchases:2})).baseline.metaPurchaseEvents,2);
});
