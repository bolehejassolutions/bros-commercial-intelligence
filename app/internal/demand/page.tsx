import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { demandMetaSignInRedirect, isDemandMetaPreviewUiEnabled } from "@/lib/demand/meta-preview-ui-gate";
import DemandMetaTestClient from "../demand-meta-test/test-client";
import "../neon-preview/preview.css";
import "../bros-luminous.css";
import "./dashboard.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata = { robots: { index: false, follow: false }, title: "BROS DEMAND | Campaign overview" };

export default async function DemandDashboardPage() {
  if (!isDemandMetaPreviewUiEnabled(process.env)) notFound();
  const signIn = demandMetaSignInRedirect((await headers()).get("host"), "/internal/demand");
  if (signIn) redirect(signIn);
  return <DemandMetaTestClient dashboard creativeReuseAvailable={false} />;
}
