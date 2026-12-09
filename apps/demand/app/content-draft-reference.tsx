"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  CONTENT_DRAFT_MAX_BYTES, readContentDraftReference, type ContentDraftReference,
} from "@/lib/demand/content-draft-import";

import { approvedOrigin, receiveDirectDraft } from "@/lib/bci/content-draft-direct";

export default function ContentDraftReferencePanel() {
  const epoch = useRef(0);
  const [draft, setDraft] = useState<ContentDraftReference | null>(null);
  const [message, setMessage] = useState("");
  const [method, setMethod] = useState<"direct" | "file" | null>(null);
  useEffect(()=>{
    const source=approvedOrigin("https://bros-content-git-work-content-ne-a475d7-bolehejassolutions-8492.vercel.app");
    const target=approvedOrigin("https://bros-demand-git-work-demand-stan-8a28cb-bolehejassolutions-8492.vercel.app");
    if(!source||target!==window.location.origin)return;
    return receiveDirectDraft(source,value=>{
      ++epoch.current;
      setDraft(value);
      setMethod("direct");
      setMessage("Rujukan diterima daripada tab CONTENT. Tiada kempen iklan dicipta.");
    });
  },[]);
  async function importDraft(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const current = ++epoch.current;
    setDraft(null);
    setMethod(null);
    setMessage("Membaca draf…");
    try {
      const next = file.size <= CONTENT_DRAFT_MAX_BYTES && readContentDraftReference(await file.text());
      if (epoch.current !== current) return;
      if (!next) throw new Error("Unsupported draft export");
      setDraft(next);
      setMethod("file");
      setMessage("Rujukan draf dibuka. Tiada data dihantar.");
    } catch {
      if (epoch.current === current) setMessage("Fail tidak sah. Pilih eksport JSON daripada draf BROS CONTENT.");
    }
  }
  return <section className="luminous-section demand-case" aria-labelledby="content-reference-heading">
    <h2 id="content-reference-heading">Rujukan draf BROS CONTENT</h2>
    <p className="luminous-note">{method === "direct"
      ? "Dibuka terus daripada tab CONTENT. Rujukan ini tidak disimpan."
      : method === "file" ? "Dibuka daripada fail JSON. Rujukan ini tidak disimpan."
      : "Buka draf terus dari BROS CONTENT, atau gunakan import JSON jika perlu."}</p>
    {message && <p role="status">{message}</p>}
    {draft && <dl className="acq-settings">
      <div><dt>ID asal kempen</dt><dd><code style={{overflowWrap:"anywhere"}}>{draft.campaignId}</code></dd></div>
      <div><dt>Produk / servis</dt><dd>{draft.product}</dd></div>
      <div><dt>Objektif kandungan</dt><dd style={{overflowWrap:"anywhere"}}>{draft.objective || "Tidak dinyatakan"}</dd></div>
      <div><dt>Status</dt><dd>Draf sahaja · bukan kempen iklan</dd></div>
    </dl>}
    <details open={method === "file" || undefined}>
      <summary style={{minHeight:44,cursor:"pointer",alignContent:"center"}}>Import JSON (pilihan lain)</summary>
      <p className="luminous-note">Di CONTENT, pilih “Eksport kandungan (JSON, tanpa media)”.</p>
      <label htmlFor="content-draft-file">Pilih fail eksport CONTENT</label>{" "}
      <input id="content-draft-file" type="file" accept=".json,application/json" onChange={importDraft} />
    </details>
  </section>;
}

