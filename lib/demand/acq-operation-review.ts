import { createHash } from "node:crypto";
import { ACQ_V3, type AcqReport } from "./acq-v3-report.ts";
import { acqFlight, reviewAcqFlight } from "./acq-v3-review.ts";
import type { PilotScope } from "./meta-pilot-ledger.ts";

const ttl = 10 * 60_000;
export type AcqOperation = "create" | "edit" | "activate" | "pause";
type Draft = { operation: AcqOperation; name: string };
type CampaignState = { name: string; status: string; lifetimeBudgetMinor: number };
type Change = { field: keyof CampaignState; previous: string | number | null; proposed: string | number };
export type AcqOperationPreview = {
  state: "REVIEWED" | "REHEARSED"; operation: AcqOperation; before: string | null; after: string;
  name: string; target: string; changes: Change[]; digest: string; expiresAt: number; providerWrites: 0;
};

export function readAcqDraft(input: unknown): Draft | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const value = input as Record<string, unknown>;
  if (Object.keys(value).length !== 2 || !Object.hasOwn(value, "name") || !Object.hasOwn(value, "operation")) return null;
  const {operation, name} = value;
  if (operation !== "create" && operation !== "edit" && operation !== "activate" && operation !== "pause") return null;
  if (typeof name !== "string") return null;
  if (operation === "create" || operation === "edit") {
    if (!name.trim() || name !== name.trim() || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) return null;
  } else if (name !== "") return null;
  return {operation, name};
}

/** Builds only a review against a native snapshot. No Meta management transport or journal write is reachable. */
export function reviewAcqOperation(scope: PilotScope, report: AcqReport, draft: Draft, now: number, expiresAt = now + ttl): AcqOperationPreview {
  if (!Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(now) || expiresAt <= now || expiresAt > now + ttl)
    throw Error("REVIEW_EXPIRED");
  const campaign = report.objects[1], adset = report.objects[2];
  if (report.objects[0]?.id !== ACQ_V3.account || campaign?.id !== ACQ_V3.campaign || adset?.id !== ACQ_V3.adset ||
      reviewAcqFlight(report).some(check => check.state !== "Matches") ||
      !["ACTIVE", "PAUSED"].includes(campaign.status ?? "") || !campaign.name)
    throw Error("PLAN_CONFIG_UNVERIFIED");
  const { operation } = draft;
  const name = draft.name || campaign.name;
  const target = operation === "create" ? ACQ_V3.account : campaign.id;
  const before = operation === "create" ? null : campaign.status;
  const after = operation === "create" || operation === "pause" ? "PAUSED" : operation === "activate" ? "ACTIVE" : campaign.status!;
  const digest = createHash("sha256").update(JSON.stringify([
    "acq-v3-rehearsal-v1", scope.tenantId, scope.principalId, target, operation, name, before, after, campaign.name,
    campaign.effectiveStatus, adset.status, adset.effectiveStatus, report.since, report.until, acqFlight, expiresAt,
  ])).digest("hex");
  const original: CampaignState | null = operation === "create" ? null : {
    name: campaign.name, status: campaign.status!, lifetimeBudgetMinor: campaign.settings!.lifetimeBudgetMinor!,
  };
  const desired: CampaignState = {name, status:after, lifetimeBudgetMinor:acqFlight.budgetMinor};
  const changes: Change[] = [];
  for (const field of ["name","status","lifetimeBudgetMinor"] as const) {
    const previous = original?.[field] ?? null;
    if (desired[field] !== previous) changes.push({field,previous,proposed:desired[field]});
  }
  return {state:"REVIEWED", operation, name, target, before, after, changes, digest, expiresAt, providerWrites:0};
}

export function rehearseAcqOperation(preview: AcqOperationPreview, approved: string): AcqOperationPreview {
  if (approved !== preview.digest) throw Error("PLAN_CHANGED");
  // Replaying the same reviewed input returns exactly the same result.
  return {...preview, state:"REHEARSED"};
}
