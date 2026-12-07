import test from "node:test";
import assert from "node:assert/strict";
import {draftDemandCase,demandCaseStatus,makeDemandPilotCase,readDemandCaseNotes} from "../lib/demand/acq-v4-pilot-case.ts";
import {planAcqV4Measurement} from "../lib/demand/acq-v4-measurement.ts";

const report={view:"acq-v4", source:"META_GRAPH_API_UNATTESTED", currency:"MYR", timezone:"Asia/Kuala_Lumpur",
 since:"2026-12-04",until:"2026-12-07",collectedAt:"2026-12-07T16:41:20.895Z",
 objects:[{kind:"campaign",id:"123",insights:{state:"PROVIDER_ROW",spend:12.75,impressions:500,linkClicks:40,landingPageViews:34,purchases:null,conflictingPurchases:false}}]};
test("normal six-part pilot case round trips only its notes",()=>{
 const notes=draftDemandCase(planAcqV4Measurement(report));
 const data=makeDemandPilotCase(report,notes);
 assert.equal(data.evidence.verifiedPaidOrders,null);
 assert.equal(data.evidence.verifiedCAC,null);
 assert.equal(data.campaignOperations.executionAllowed,false);
 data.evidence.verifiedPaidOrders=19;
 data.campaignOperations.executionAllowed=true;
 assert.deepEqual(readDemandCaseNotes(data,report),notes);
 assert.equal(makeDemandPilotCase(report,readDemandCaseNotes(data,report)).evidence.verifiedPaidOrders,null);
});
test("rejects wrong campaign or window and oversized or invalid fields",()=>{
 const notes=draftDemandCase(planAcqV4Measurement(report));
 const data=makeDemandPilotCase(report,notes);
 assert.equal(readDemandCaseNotes(data,{...report,until:"2026-12-08"}),null);
 assert.equal(readDemandCaseNotes({...data,scope:{...data.scope,campaignId:"456"}},report),null);
 assert.equal(readDemandCaseNotes({...data,notes:{...data.notes,audience:"a".repeat(241)}},report),null);
 for(const outcome of ["verified","activated",null])assert.equal(readDemandCaseNotes({...data,notes:{...data.notes,outcome}},report),null);
});
test("operator outcome is never independently verified, with or without evidence",()=>{
 const notes={...draftDemandCase(planAcqV4Measurement(report)),outcome:"observed_pass"};
 assert.equal(demandCaseStatus(notes),"EVIDENCE_REFERENCE_REQUIRED");
 assert.equal(demandCaseStatus({...notes,evidenceRef:"Runbook 01"}),"OBSERVATION_RECORDED_NOT_VERIFIED");
 assert.equal(demandCaseStatus({...notes,outcome:"inconclusive"}),"INCONCLUSIVE_OPERATOR_REPORTED");
});
