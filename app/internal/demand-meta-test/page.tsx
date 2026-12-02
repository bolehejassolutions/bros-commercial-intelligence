import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import DemandMetaTestClient from "./test-client";
import { demandMetaSignInRedirect, isDemandCreativeReusePreviewEnabled, isDemandMetaPreviewUiEnabled } from "@/lib/demand/meta-preview-ui-gate";
import "../neon-preview/preview.css";
import "../bros-luminous.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata = { robots: { index: false, follow: false }, title: "BROS DEMAND | Meta campaign monitor" };

/**
 * The test UI is NOT evidence of live Meta access, and must not be
 * available in Production or in a different PR/worker Preview.
 * The API keeps its separate default-OFF switch and JWT admission gate.
 */
export default async function DemandMetaTestPage() {
  if (!isDemandMetaPreviewUiEnabled(process.env)) {
    notFound();
  }
  const signIn = demandMetaSignInRedirect((await headers()).get("host"));
  if (signIn) redirect(signIn);
  return <DemandMetaTestClient creativeReuseAvailable={isDemandCreativeReusePreviewEnabled(process.env)} />;
}
