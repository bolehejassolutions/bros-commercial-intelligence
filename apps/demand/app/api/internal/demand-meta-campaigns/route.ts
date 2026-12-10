import { createStandaloneCampaignRuntime } from "@/lib/demand/meta-direct-runtime";
import { createDemandPausedCampaignRuntimeHandler } from "@/lib/demand/meta-paused-campaign-runtime";
import { createStandalonePausedHandler, standalonePausedEnabled } from "../../../../server/standalone-paused";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;
const creator = createStandaloneCampaignRuntime(() => standalonePausedEnabled(
  process.env, process.env.DEMAND_STANDALONE_HOST ?? null,
));
const handler = createStandalonePausedHandler(process.env, createDemandPausedCampaignRuntimeHandler(creator, undefined, true));
export const GET = handler;
export const POST = handler;
