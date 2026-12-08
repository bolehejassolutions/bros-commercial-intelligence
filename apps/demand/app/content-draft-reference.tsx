"use client";

import { useRef, useState, type ChangeEvent } from "react";
import {
  CONTENT_DRAFT_MAX_BYTES, readContentDraftReference, type ContentDraftReference,
} from "@/lib/demand/content-draft-import";

export default function ContentDraftReferencePanel() {
  const epoch = useRef(0);
  const [draft, setDraft] = useState<ContentDraftReference | null>(null);
  const [message, setMessage] = useState("");
  async function importDraft(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const current = ++epoch.current;
    setDraft(null);
    setMessage("Membaca draf…");
    try {
      const next = file.size <= CONTENT_DRAFT_MAX_BYTES && readContentDraftReference(await file.text());
      if (epoch.current !== current) return;
      if (!next) throw new Error("Unsupported draft export");
      setDraft(next);
      setMessage("Rujukan draf dibuka. Tiada data dihantar.");
    } catch {
      if (epoch.current === current) setMessage("Fail tidak sah. Pilih eksport JSON daripada draf BROS CONTENT.");
    }
  }
  return <section className="luminous-section demand-case" aria-labelledby="content-reference-heading">
    <h2 id="content-reference-heading">Rujukan draf BROS CONTENT</h2>
    <p className="luminous-note">Pilih fail daripada “Eksport kandungan (JSON, tanpa media)”. Ini salinan rujukan berasaskan fail, bukan semakan data pada pelayan CONTENT.</p>
    <label htmlFor="content-draft-file">Buka draf CONTENT</label>{" "}
    <input id="content-draft-file" type="file" accept=".json,application/json" onChange={importDraft} />
    {message && <p role="status">{message}</p>}
    {draft && <dl className="acq-settings">
      <div><dt>ID asal kempen</dt><dd><code style={{overflowWrap:"anywhere"}}>{draft.campaignId}</code></dd></div>
      <div><dt>Produk / servis</dt><dd>{draft.product}</dd></div>
      <div><dt>Objektif kandungan</dt><dd style={{overflowWrap:"anywhere"}}>{draft.objective || "Tidak dinyatakan"}</dd></div>
      <div><dt>Status</dt><dd>Draf sahaja · bukan kempen iklan</dd></div>
    </dl>}
  </section>;
}
