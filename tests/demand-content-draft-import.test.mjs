import assert from "node:assert/strict";
import test from "node:test";
import {readContentDraftReference, CONTENT_DRAFT_MAX_BYTES} from "../lib/demand/content-draft-import.ts";

const workspace = "22222222-2222-4222-8222-222222222222";
const draft = {id:"83485742-6873-4beb-9c82-2d26ecdb8aec", workspace_id:workspace,
  status:"draft",product_service:"BROS SELL · Draf ujian rekaan",objective:"Uji serahan draf tanpa belanja"};
// Contract mirrored from the CONTENT Neon exporter. No customer data.
const exportDraft = JSON.stringify({format:"bros-content-campaign-handoff-v1", workspace_id:workspace,
  campaign:draft, content_items:[], scenes:[], media_verified:false, publication_verified:false});
test("CONTENT draft contract -> DEMAND preserves the exact campaign ID",()=>{
  assert.deepEqual(readContentDraftReference(exportDraft),{campaignId:draft.id,product:draft.product_service,objective:draft.objective,status:"draft"});
});
test("wrong format, wrong workspace, invalid campaign ID and non-draft status are rejected",()=>{
  for(const patch of [{format:"bros-demand-case-v1"},{workspace_id:draft.id},{campaign:{...draft,id:"nope"}},{campaign:{...draft,status:"published"}}]) {
    assert.equal(readContentDraftReference(JSON.stringify({...JSON.parse(exportDraft),...patch})),null);
  }
});
test("oversized, malformed, or publication-verified inputs are rejected",()=>{
  assert.equal(readContentDraftReference(" ".repeat(CONTENT_DRAFT_MAX_BYTES+1)),null);
  assert.equal(readContentDraftReference("{"),null);
  assert.equal(readContentDraftReference(JSON.stringify({...JSON.parse(exportDraft),publication_verified:true})),null);
});
test("only the allowlisted campaign reference fields survive, not embedded assets or notes",()=>{
  const result=readContentDraftReference(JSON.stringify({...JSON.parse(exportDraft),campaign:{...draft,private_note:"DO_NOT_COPY",media:[{url:"https://example.invalid"}]}}));
  assert.deepEqual(Object.keys(result).sort(),["campaignId","objective","product","status"]);
  assert.doesNotMatch(JSON.stringify(result),/DO_NOT_COPY|example\.invalid/);
});
