import { headers } from "next/headers";
import { notFound } from "next/navigation";
import Workspace from "./workspace";
import { ga4Config } from "../server/ga4-read";
import { resolveReadScope, authBase } from "../server/config";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function Page() {
  const scope=resolveReadScope(process.env,(await headers()).get("host"));
  if(!scope && process.env.VERCEL_ENV!=="preview") notFound();
  return <Workspace enabled={!!scope} authEndpoint={scope?.authBase ?? authBase}
    release={scope?.mode==="release"} ga4Enabled={scope?.mode==="preview" && !!ga4Config(process.env)} />;
}
