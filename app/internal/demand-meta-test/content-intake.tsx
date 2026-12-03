"use client";

import { useState } from "react";

type Source = {proofEnvelopeId: string; title: string};
type Image = {src: string; sha256: string};
const proofPattern = /^content-instance-script-proof-[a-f0-9]{64}$/;
const digest = /^[a-f0-9]{64}$/;
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export default function ContentIntake({getToken}: {getToken: () => Promise<string>}) {
  const [sources, setSources] = useState<Source[]>([]);
  const [selected, setSelected] = useState("");
  const [images, setImages] = useState<Image[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function read(proof?: string) {
    if (busy) return;
    setBusy(true); setMessage(""); setImages([]);
    if (!proof) { setSources([]); setSelected(""); }
    try {
      const result = await fetch("/api/internal/neon-content-review" + (proof ? "?proof=" + encodeURIComponent(proof) : ""), {
        method:"GET", cache:"no-store", redirect:"error", headers:{Authorization:"Bearer " + await getToken()},
      });
      if (!result.ok) {
        setMessage(result.status === 401 ? "Your CONTENT session needs sign-in." : result.status === 403 ?
          "CONTENT could not confirm access to the original. Its reviewer can check membership and the registered source." :
          "The CONTENT original reader is unavailable (HTTP " + result.status + ").");
        return;
      }
      if (!result.headers.get("cache-control")?.includes("no-store") ||
          !result.headers.get("vary")?.toLowerCase().includes("authorization")) throw Error();
      const data = await result.json();
      if (data.providerSent !== false) throw Error();
      if (!proof) {
        if (!Array.isArray(data.sources) || data.sources.length > 50 ||
            !data.sources.every((item:unknown)=>isRecord(item) && typeof item.title === "string" &&
              typeof item.proofEnvelopeId === "string" && proofPattern.test(item.proofEnvelopeId))) throw Error();
        setSources(data.sources); setSelected(data.sources[0]?.proofEnvelopeId ?? "");
        setMessage(data.sources.length ? "" : "CONTENT returned no original packs for this operator.");
        return;
      }
      const envelope = data.envelope;
      if (envelope?.proofEnvelopeId !== proof || !Array.isArray(envelope.automatedReviewFlags) || envelope.automatedReviewFlags.length ||
          !Array.isArray(data.images) || !data.images.length || data.images.length > 6 || !Array.isArray(envelope.shotMediaBindings)) throw Error();
      const originals: Image[] = data.images.map((src:unknown, index:number)=>{
        const binding = envelope.shotMediaBindings.find((ref: unknown)=>isRecord(ref) && ref.mediaSlot === index+1);
        if (typeof src !== "string" || src.length > 17_000_000 || !src.startsWith("data:image/png;base64,iVBOR") ||
            typeof binding?.sourceSha256 !== "string" || !digest.test(binding.sourceSha256)) throw Error();
        return {src,sha256:binding.sourceSha256};
      });
      setImages(originals); setMessage("CONTENT verified the original files and automated media checks. Signed creative reuse requires reviewer approval.");
    } catch { setMessage("The original pack or its QA evidence could not be verified."); }
    finally { setBusy(false); }
  }
  return <details className="acq-secondary"><summary>Inspect original CONTENT media</summary>
    <button type="button" disabled={busy} onClick={()=>read()}>Load eligible source packs</button>
    {sources.length > 0 && <><label>Source pack<select value={selected} disabled={busy} onChange={event=>{
      setSelected(event.target.value); setImages([]); setMessage("");
    }}>{sources.map(source=><option key={source.proofEnvelopeId} value={source.proofEnvelopeId}>{source.title}</option>)}</select></label>
      <button type="button" disabled={busy || !selected} onClick={()=>read(selected)}>Inspect original files and QA</button></>}
    {message && <p role="status">{message}</p>}
    {images.length > 0 && <><div className="acq-originals">{images.map((image,index)=>
      <figure key={image.sha256}><img src={image.src} alt={"CONTENT original " + (index+1)} loading="lazy" />
        <figcaption>Original {index+1} · SHA-256 <code>{image.sha256}</code></figcaption></figure>)}</div>
      <a href="/internal/neon-preview/content-review">Open creative review</a></>}
  </details>;
}
