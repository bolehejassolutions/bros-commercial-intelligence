export const CONTENT_DRAFT_MAX_BYTES = 512_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

export type ContentDraftReference = Readonly<{
  campaignId: string;
  product: string;
  objective: string;
  status: "draft";
}>;

/** Local, unverified reference only. Never use an uploaded identifier to authorize or query data. */
export function readContentDraftReference(text: string): ContentDraftReference | null {
  if (new TextEncoder().encode(text).byteLength > CONTENT_DRAFT_MAX_BYTES) return null;
  let value: unknown;
  try { value = JSON.parse(text); } catch { return null; }
  const envelope = record(value);
  if (!envelope || envelope.format !== "bros-content-campaign-handoff-v1" ||
      envelope.media_verified !== false || envelope.publication_verified !== false ||
      !isId(envelope.workspace_id)) return null;
  const draft = record(envelope.campaign);
  if (!draft || draft.workspace_id !== envelope.workspace_id ||
      !isId(draft.id) || draft.status !== "draft" ||
      typeof draft.product_service !== "string" || !draft.product_service.trim() ||
      draft.product_service.length > 200 ||
      typeof draft.objective !== "string" || draft.objective.length > 2000) return null;
  return { campaignId: draft.id, product: draft.product_service.trim(),
    objective: draft.objective.trim(), status: "draft" };
}
