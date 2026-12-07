import type { AcqReport } from "./acq-v3-report.ts";
import { planAcqV4Measurement } from "./acq-v4-measurement.ts";

export const caseFields = {
  audience: 240, buyerProblem: 240, offer: 240, objective: 240,
  hypothesis: 400, measure: 240, window: 120, campaignDraft: 600,
  evidenceRef: 240, learning: 600, followUp: 300,
} as const;
export type CaseTextKey = keyof typeof caseFields;
const textKeys = Object.keys(caseFields) as CaseTextKey[];
const outcomes = ["not_run", "inconclusive", "observed_pass", "observed_break"] as const;
const decisions = ["pending", "continue", "iterate", "stop"] as const;
export type CaseNotes = Record<CaseTextKey, string> & {
  outcome: (typeof outcomes)[number]; decision: (typeof decisions)[number];
};
type Plan = NonNullable<ReturnType<typeof planAcqV4Measurement>>;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function draftDemandCase(plan: Plan): CaseNotes {
  return {
    audience: "Peniaga kecil di Malaysia yang kendalikan jualan sendiri (hipotesis).",
    buyerProblem: "Pelanggan bertanya atau minta harga, tetapi susulan jualan tak konsisten (hipotesis).",
    offer: "BROS SELL: sistem jualan untuk menyusun proses jualan dan susulan.",
    objective: "Semak sama ada perjalanan daripada iklan ke checkout boleh diukur.",
    hypothesis: plan.hypothesis, measure: plan.primaryMetric,
    window: "Satu sesi QA, maksimum 15 minit",
    campaignDraft: "BROS SELL · ACQ-V4 · Semakan pengukuran. Kekalkan kempen asal; gunakan trafik QA berasingan dan jangan buat bayaran.",
    outcome: "not_run", evidenceRef: "", learning: "", decision: "pending", followUp: "",
  };
}
export function demandCaseStatus(notes: CaseNotes) {
  if (notes.outcome === "not_run") return "DRAFT_NOT_RUN";
  if (notes.outcome === "inconclusive") return "INCONCLUSIVE_OPERATOR_REPORTED";
  if (!notes.evidenceRef.trim()) return "EVIDENCE_REFERENCE_REQUIRED";
  return "OBSERVATION_RECORDED_NOT_VERIFIED";
}
export function makeDemandPilotCase(report: AcqReport, notes: CaseNotes) {
  const plan = planAcqV4Measurement(report);
  if (!plan) return null;
  const campaign = report.objects.find(o => o.kind === "campaign")!;
  return {
    schema: "BROS_DEMAND_PILOT_CASE_V1", product: "BROS SELL",
    scope: { campaignId: campaign.id, view: report.view, since: report.since, until: report.until, timezone: report.timezone },
    evidence: {
      source: report.source, impressions: campaign.insights.impressions,
      ...plan.baseline,
      qualifiedInquiries: null, checkoutEntries: null, verifiedPaidOrders: null, verifiedCAC: null,
    },
    nextBestAction: { check: plan.check, finding: plan.finding, limitation: plan.limitation, protocol: plan.protocol, decisionRule: plan.decisionRule },
    campaignOperations: { delivery: "DRAFT_ONLY", incrementalBudgetMYR: 0, executionAllowed: false, approvalGranted: false, published: false },
    status: demandCaseStatus(notes),
    sourceOfOutcome: "OPERATOR_NOTES_NOT_INDEPENDENTLY_VERIFIED",
    notes,
  };
}

// Import text notes only. The current, already validated Meta report remains the evidence source.
export function readDemandCaseNotes(value: unknown, report: AcqReport): CaseNotes | null {
  const plan = planAcqV4Measurement(report);
  if (!plan || !isRecord(value) || value.schema !== "BROS_DEMAND_PILOT_CASE_V1" ||
      !isRecord(value.scope) || !isRecord(value.notes)) return null;
  const {scope, notes} = value;
  if (scope.campaignId !== plan.baseline.campaignId || scope.view !== report.view ||
      scope.since !== report.since || scope.until !== report.until || scope.timezone !== report.timezone) return null;
  const next = draftDemandCase(plan);
  for (const key of textKeys) {
    const val = notes[key];
    if (typeof val !== "string" || val.length > caseFields[key] ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(val)) return null;
    next[key] = val;
  }
  if (!outcomes.some(v => v === notes.outcome) || !decisions.some(v => v === notes.decision)) return null;
  next.outcome = notes.outcome as CaseNotes["outcome"];
  next.decision = notes.decision as CaseNotes["decision"];
  return next;
}
