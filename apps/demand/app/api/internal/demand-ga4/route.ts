import { createGA4Handler, ga4Config } from "../../../../server/ga4-read";
import { authorize } from "../../../../server/standalone-report";
import { standaloneReadEnabled } from "../../../../server/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 45;
const handle = createGA4Handler({
  authorize,
  config: host => standaloneReadEnabled(process.env,host) ? ga4Config(process.env) : null,
  now: () => new Date(),
  transport: (url,init) => fetch(url,init),
});
export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const HEAD = handle;
export const OPTIONS = handle;
