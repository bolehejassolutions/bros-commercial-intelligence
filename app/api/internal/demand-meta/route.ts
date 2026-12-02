import { handleDemandMetaOperatorStatus, handleDemandMetaPrivatePreview } from "@/lib/demand/meta-direct-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

// Authenticated, READ-ONLY and default-OFF Preview policy.
// Every non-GET verb uses the same fail-closed HTTP handler.
// Use the existing DEMAND admission path for both Neon-authenticated views.
function handleDemandMetaRead(request: Request) {
  const view = new URL(request.url).searchParams.get("view");
  return view === "status" || view === "acq-v3"
    ? handleDemandMetaOperatorStatus(request)
    : handleDemandMetaPrivatePreview(request);
}

export const GET = handleDemandMetaRead;
export const POST = handleDemandMetaRead;
export const PUT = handleDemandMetaRead;
export const PATCH = handleDemandMetaRead;
export const DELETE = handleDemandMetaRead;
export const OPTIONS = handleDemandMetaRead;
export const HEAD = handleDemandMetaRead;
