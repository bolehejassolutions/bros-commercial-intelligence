import { headers } from "next/headers";
import { notFound } from "next/navigation";
import Workspace from "./workspace";
import { standalonePausedEnabled } from "../server/standalone-paused";
import { ga4Config } from "../server/ga4-read";
import { resolveReadScope, authBase } from "../server/config";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function Page() {
  const host=(await headers()).get("host");
  const scope=resolveReadScope(process.env,host);
  if(!scope && process.env.VERCEL_ENV!=="preview") notFound();
  return <Workspace enabled={!!scope} authEndpoint={scope?.authBase ?? authBase}
    pausedCreatorEnabled={standalonePausedEnabled(process.env,host)} release={scope?.mode==="release"} ga4Enabled={scope?.mode==="preview" && !!ga4Config(process.env)} />;
}
