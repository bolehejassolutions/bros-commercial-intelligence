// Internal evidence for one owner-authorized image deposit; not a CONTENT or campaign approval.
const reviewed = {
  imageHash: "52180a6b20a5780e9c340158c04ef475",
  sourceSha256: "c29639cc9f8b0168bf46c5746ae268420c682810cacb6634050830981f63bae6",
  renditionSha256: "dc3eb53c7e177c9cf35727bd0aae81ac142919c9a4e1b3686bc5f691eac730fb",
  expiresAt: "2026-12-11T20:30:00.000Z",
} as const;

export function createRegisteredRenditionReadback(now: () => number, match: (ref:string, digest:string) =>
  Promise<"EXACT_BYTES"|"DIFFERENT_BYTES"|"UNVERIFIED">) {
  return async () => {
    const fresh = () => Number.isFinite(now()) && now() < Date.parse(reviewed.expiresAt);
    const result = fresh() ? await match(reviewed.imageHash, reviewed.renditionSha256) : "UNVERIFIED";
    return {
      source: "BROS_DEMAND_REGISTERED_RENDITION_READ_ONLY",
      state: fresh() && result === "EXACT_BYTES" ? "REVIEWED_META_RENDITION_MATCH" :
        fresh() && result === "DIFFERENT_BYTES" ? "PROVIDER_RENDITION_CHANGED" : "UNVERIFIED",
      imageHash: reviewed.imageHash,
      sourceSha256: reviewed.sourceSha256,
      renditionSha256: reviewed.renditionSha256,
      contentApprovalVerified: false, metaUploadAllowed: false, campaignExecutionAllowed: false, spendAuthorized: false,
    } as const;
  };
}
