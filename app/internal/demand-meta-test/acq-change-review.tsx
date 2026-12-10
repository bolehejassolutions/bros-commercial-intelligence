"use client";

import { useState } from "react";
import type { AcqReport } from "@/lib/demand/acq-v3-report";
import type { AcqOperation, AcqOperationPreview } from "@/lib/demand/acq-operation-review";

export default function AcqChangeReview({report, getToken}: {report: AcqReport; getToken: () => Promise<string>}) {
  const [operation, setOperation] = useState<AcqOperation>("pause");
  const [name, setName] = useState("");
  const [preview, setPreview] = useState<AcqOperationPreview | null>(null);
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const needsName = operation === "create" || operation === "edit";

  function clearReview() { setPreview(null); setApproved(false); setMessage(""); }
  async function submit(confirm: boolean) {
    if (busy || (confirm && (!approved || !preview))) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/internal/demand-meta-campaigns", {
        method:"POST", cache:"no-store", redirect:"error",
        headers:{"Content-Type":"application/json", Authorization:"Bearer " + await getToken()},
        body:JSON.stringify({action:confirm ? "rehearse_acq_operation" : "review_acq_operation",
          since:report.since, until:report.until, draft:{operation, name:needsName ? name.trim() : ""},
          ...(confirm && preview ? {approvedDigest:preview.digest, expiresAt:preview.expiresAt} : {})}),
      });
      if (!response.headers.get("cache-control")?.includes("no-store") ||
          !response.headers.get("vary")?.toLowerCase().includes("authorization")) throw Error();
      const data = await response.json();
      if (!response.ok) {
        clearReview();
        setMessage(response.status === 409 ? "The flight settings or review changed. Refresh the report and review again." :
          response.status === 401 || response.status === 403 ? "Sign in again to review this campaign." : "Campaign review unavailable.");
        return;
      }
      if (data.operation !== operation || data.providerWrites !== 0 ||
          !Array.isArray(data.changes) || data.state !== (confirm ? "REHEARSED" : "REVIEWED") || typeof data.name !== "string" ||
          data.target !== (operation === "create" ? report.objects[0].id : report.objects[1].id) ||
          !/^[a-f0-9]{64}$/.test(data.digest) || !Number.isSafeInteger(data.expiresAt) ||
          (confirm && data.digest !== preview?.digest)) throw Error();
      setPreview(data);
      setApproved(false);
    } catch { clearReview(); setMessage("Could not verify the operation review."); }
    finally { setBusy(false); }
  }
  return <details className="acq-secondary"><summary>Rehearse a campaign change</summary>
    <p>Review an operation against the approved ACQ-V3 flight. This preview simulates the change. Live campaign controls are locked.</p>
    <label>Operation<select value={operation} disabled={busy} onChange={event=>{
      clearReview(); setName(""); setOperation(event.target.value as AcqOperation);
    }}>
      <option value="pause">Pause campaign</option><option value="activate">Activate campaign</option>
      <option value="edit">Edit campaign name</option><option value="create">Create a paused campaign</option>
    </select></label>
    {needsName && <label>Proposed campaign name<input maxLength={100} value={name} disabled={busy}
      onChange={event=>{clearReview(); setName(event.target.value);}} /></label>}
    <button type="button" disabled={busy || (needsName && !name.trim())} onClick={()=>submit(false)}>Review operation</button>
    {preview && <div>
      <p>{preview.name} · {preview.before ?? "New campaign"} → {preview.after}</p>
      {preview.changes.length ? <ul>{preview.changes.map(change=><li key={change.field}>
        {change.field === "lifetimeBudgetMinor" ? "Lifetime budget (sen)" : change.field} · {change.previous ?? "New"} → {change.proposed}
      </li>)}</ul> : <p>The campaign already has the requested settings.</p>}
      {preview.state === "REVIEWED" ? <>
        <label><input type="checkbox" disabled={busy} checked={approved} onChange={event=>setApproved(event.target.checked)} />
          Approve this simulation</label>
        <button type="button" disabled={busy || !approved} onClick={()=>submit(true)}>Run approved simulation</button>
      </> : <p role="status">Simulation completed with zero Meta writes.</p>}
    </div>}
    {message && <p role="status">{message}</p>}
  </details>;
}
