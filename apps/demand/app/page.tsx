import { headers } from "next/headers";
import { notFound } from "next/navigation";
import Workspace from "./workspace";
import { ga4Config } from "../server/ga4-read";
import { standaloneReadEnabled } from "../server/config";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function Page() {
  if (process.env.VERCEL_ENV !== "preview") notFound();
  const enabled = standaloneReadEnabled(process.env, (await headers()).get("host"));
  return <Workspace enabled={enabled} ga4Enabled={enabled && !!ga4Config(process.env)} />;
}
