import { readContentDraftReference } from "@/lib/demand/content-draft-import";

export const dynamic = "force-dynamic";

export function GET() {
  // A fixed synthetic fixture only; no user files, secrets, databases or providers.
  if (process.env.VERCEL_ENV !== "preview") return new Response(null, { status: 404 });
  const workspace_id = "22222222-2222-4222-8222-222222222222";
  const campaignId = "83485742-6873-4beb-9c82-2d26ecdb8aec";
  const fixture = {
    format: "bros-content-campaign-handoff-v1",
    workspace_id, campaign: { id: campaignId, workspace_id, status: "draft",
      product_service: "BROS SELL · Draf ujian rekaan", objective: "Uji serahan draf tanpa belanja" },
    content_items: [], scenes: [], media_verified: false, publication_verified: false,
  };
  const imported = readContentDraftReference(JSON.stringify(fixture));
  const sameId = imported?.campaignId === campaignId && imported.status === "draft";
  const wrongFormatRejected = readContentDraftReference(JSON.stringify({...fixture, format: "unsupported"})) === null;
  const ok = sameId && wrongFormatRejected;
  return Response.json({ ok, sameId, wrongFormatRejected, sourceCampaignId: campaignId,
    importedCampaignId: imported?.campaignId ?? null, fixture: "synthetic",
    scope: "server smoke only; not an operator sign-in or live data check" },
    { status: ok ? 200 : 500, headers: {"Cache-Control": "no-store"} });
}
