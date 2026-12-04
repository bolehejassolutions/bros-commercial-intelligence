"use client";

import { useState } from "react";

type Source = {proofEnvelopeId: string; title: string};
type Image = {src: string; sha256: string; assetId: string; creativeVersion: string};
const proofPattern = /^content-instance-script-proof-[a-f0-9]{64}$/;
const digest = /^[a-f0-9]{64}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hexDigest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest(
  "SHA-256", new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2,"0")).join("");
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export default function ContentIntake({getToken}: {getToken: () => Promise<string>}) {
  const [sources, setSources] = useState<Source[]>([]);
  const [selected, setSelected] = useState("");
  const [images, setImages] = useState<Image[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [verified, setVerified] = useState<{slot: number; digest: string} | null>(null);
  async function verifySignedReview(image: Image, slot: number) {
    if (busy) return;
    setBusy(true); setVerified(null); setMessage("");
    try {
      // Local review fixture only. Never send it to a provider or submit it as a campaign.
      const draft = {name:"Internal signed creative receipt check",budgetMinor:1,durationDays:1,
        startTime:new Date(Date.now()+2*60*60*1000).toISOString(),landingUrl:"https://bros.bolehejas.com/",
        primaryText:"Internal review only",headline:"Signed original",description:"",
        imageHash:image.sha256.slice(0,32)};
      const response = await fetch("/api/internal/demand-meta-campaigns", {
        method:"POST",cache:"no-store",redirect:"error",credentials:"same-origin",
        headers:{Authorization:"Bearer "+await getToken(),"Content-Type":"application/json"},
        body:JSON.stringify({action:"review_creative",assetId:image.assetId,creativeVersion:image.creativeVersion,draft}),
      });
      if (!response.ok) {
        setMessage(response.status===401 ? "Sign in again to verify the receipt." : response.status===503 ?
          "No signed review is configured in this Preview." :
          "This image could not be verified. Check that its signed approval is active.");
        return;
      }
      const receipt = await response.json();
      if (!response.headers.get("cache-control")?.includes("no-store") ||
          receipt.source!=="BROS_DEMAND_CONTENT_CREATIVE_REVIEW" || receipt.state!=="REVIEW_ONLY_NOT_AUTHORIZED" ||
          receipt.assetId!==image.assetId || receipt.creativeVersion!==image.creativeVersion ||
          receipt.mediaSha256!==image.sha256 || receipt.metaUploadAllowed!==false ||
          receipt.campaignExecutionAllowed!==false || typeof receipt.reviewDigest!=="string" ||
          !digest.test(receipt.reviewDigest)) throw Error();
      setVerified({slot,digest:receipt.reviewDigest});
      setMessage("Signed review verified in DEMAND Preview. No image was uploaded and no campaign action ran.");
    } catch {setMessage("The signed review receipt could not be verified.");}
    finally {setBusy(false);}
  }
  async function read(proof?: string) {
    if (busy) return;
    setBusy(true); setMessage(""); setImages([]); setVerified(null);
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
          typeof envelope.tenantId !== "string" || !uuid.test(envelope.tenantId) || !Array.isArray(data.images) || !data.images.length || data.images.length > 6 || !Array.isArray(envelope.shotMediaBindings)) throw Error();
      const originals: Image[] = await Promise.all(data.images.map(async (src:unknown, index:number)=>{
        const binding = envelope.shotMediaBindings.find((ref: unknown)=>isRecord(ref) && ref.mediaSlot === index+1);
        if (typeof src !== "string" || src.length > 17_000_000 || !src.startsWith("data:image/png;base64,iVBOR") ||
            typeof binding?.sourceSha256 !== "string" || !digest.test(binding.sourceSha256)) throw Error();
        return {src,sha256:binding.sourceSha256,
          assetId:"content-asset-"+await hexDigest(JSON.stringify([envelope.tenantId,proof,index+1])),
          creativeVersion:"content-version-"+binding.sourceSha256};
      }));
      setImages(originals); setMessage("CONTENT verified the original files and automated media checks. Signed creative reuse requires reviewer approval.");
    } catch { setMessage("The original pack or its QA evidence could not be verified."); }
    finally { setBusy(false); }
  }
  return <details className="acq-secondary"><summary>Inspect original CONTENT media</summary>
    <button type="button" disabled={busy} onClick={()=>read()}>Load eligible source packs</button>
    {sources.length > 0 && <><label>Source pack<select value={selected} disabled={busy} onChange={event=>{
      setSelected(event.target.value); setImages([]); setMessage(""); setVerified(null);
    }}>{sources.map(source=><option key={source.proofEnvelopeId} value={source.proofEnvelopeId}>{source.title}</option>)}</select></label>
      <button type="button" disabled={busy || !selected} onClick={()=>read(selected)}>Inspect original files and QA</button></>}
    {message && <p role="status">{message}</p>}
    {verified && <p>Original {verified.slot} · Review-only receipt <code>{verified.digest}</code></p>}
    {images.length > 0 && <><div className="acq-originals">{images.map((image,index)=>
      <figure key={image.sha256}><img src={image.src} alt={"CONTENT original " + (index+1)} loading="lazy" />
        <figcaption>Original {index+1} · SHA-256 <code>{image.sha256}</code></figcaption>
        <button type="button" disabled={busy} onClick={()=>verifySignedReview(image,index+1)}>
          Verify signed review for Image {index+1}
        </button></figure>)}</div>
      <a href="/internal/neon-preview/content-review">Open creative review</a></>}
  </details>;
}
