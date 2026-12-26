import { createDemandDecisionReviewHttpHandler } from "@/lib/bci/neon-demand-decision-review-http";
import { createLineageReceiptHttpHandler } from "@/lib/bci/neon-lineage-receipt-http";
import { appendFixedDemandMetaReceiptLineage, appendFixedDemandMetaSignal, reviewFixedDemandMetaSignal } from "@/lib/bci/neon-lineage-receipt-runtime";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const POST = createLineageReceiptHttpHandler({
  env: () => process.env,
  execute: appendFixedDemandMetaReceiptLineage,
  executeSignal: appendFixedDemandMetaSignal,
});


export const GET = createDemandDecisionReviewHttpHandler({env:()=>process.env,review:reviewFixedDemandMetaSignal});
