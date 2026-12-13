"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createAuthClient, type VanillaBetterAuthClient } from "@neondatabase/auth";
import { BetterAuthVanillaAdapter, type BetterAuthVanillaAdapterInstance } from "@neondatabase/auth/vanilla/adapters";
import { requestNeonPreviewSession, requestNeonPreviewToken } from "@/lib/bci/neon-preview-client-token";
import { isAcqView, type AcqView } from "@/lib/demand/acq-v3-report";
import SiteTraffic from "./site-traffic";
import AcqMeasurementPlan from "./acq-measurement-plan";
import AcqPilotCase from "./acq-pilot-case";
import PausedCampaignCreator from "@/app/internal/demand-meta-test/paused-campaign-creator";
import AcqMonitor from "@/app/internal/demand-meta-test/acq-monitor";

const operatorEmail = "rasymokh@gmail.com";
const authClients = new Map<string,VanillaBetterAuthClient>();
function clientFor(endpoint:string) {
  const found=authClients.get(endpoint);
  if(found)return found;
  const client=createAuthClient<BetterAuthVanillaAdapterInstance>(endpoint,{
    adapter:BetterAuthVanillaAdapter({fetchOptions:{credentials:"include"}}),
  });
  authClients.set(endpoint,client);
  return client;
}
type Stage = "checking" | "signin" | "code" | "ready";

export default function Workspace({ enabled, ga4Enabled, authEndpoint, release, pausedCreatorEnabled }: { enabled:boolean; ga4Enabled:boolean; authEndpoint:string; release:boolean; pausedCreatorEnabled:boolean }) {
  const auth=useCallback(()=>clientFor(authEndpoint),[authEndpoint]);
  const verified=useCallback(()=>requestNeonPreviewSession(auth(),operatorEmail),[auth]);
  const [motionPaused, setMotionPaused] = useState(false);
  const [view, setView] = useState<AcqView>("acq-v4");
  const [stage, setStage] = useState<Stage>("checking");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    verified().then(ok => { if (live) setStage(ok ? "ready" : "signin"); })
      .catch(() => { if(live) { setStage("signin"); setMessage("The sign-in session could not be checked."); }});
    return () => { live = false; };
  }, [enabled,verified]);
  useEffect(() => {
    if (!cooldown) return;
    const t = setTimeout(() => setCooldown(c => Math.max(0,c-1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  async function sendCode() {
    if (busy || cooldown || !enabled) return;
    setBusy(true);
    try {
      const r = await auth().emailOtp.sendVerificationOtp({email:operatorEmail, type:"sign-in"});
      if(r.error) throw Error();
      setStage("code"); setCode(""); setCooldown(60); setMessage("Enter the verification code here. Don’t share it in chat.");
    } catch { setMessage("I couldn’t send the code. Check access or try again."); }
    finally { setBusy(false); }
  }
  async function signIn(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !enabled || !/^[0-9]{6}$/.test(code)) return;
    setBusy(true);
    try {
      const r = await auth().signIn.emailOtp({email:operatorEmail,otp:code});
      if(r.error || !(await verified())) throw Error();
      setStage("ready"); setMessage("");
    } catch { setMessage("Sign-in failed. Request a new code."); }
    finally { setCode(""); setBusy(false); }
  }
  async function signOut() {
    if (busy) return;
    setBusy(true);
    try {
      const r=await auth().signOut();
      if(r.error) throw Error();
      setStage("signin"); setMessage("Signed out.");
    } catch { setMessage("Sign-out wasn’t confirmed."); }
    finally { setBusy(false); }
  }
  const token = useCallback(async () => {
    if (!(await verified())) {
      setStage("signin"); setMessage("Your session expired. Sign in again."); throw Error();
    }
    return requestNeonPreviewToken(auth());
  }, [auth,verified]);
  return <main className="bros-luminous demand-studio demand-dashboard demand-standalone">
    <div className="demand-dashboard-wrap">
      <header className="demand-dashboard-header">
        <span className="demand-kicker">BROS DEMAND</span>
        <span className="luminous-product-pill">{release ? "PRIVATE · READ-ONLY" : "PRIVATE STAGING · READ-ONLY"}</span>
      </header>
      <section className="demand-aurora-hero" aria-labelledby="demand-overview-heading" data-motion-paused={motionPaused}>
        <div className="demand-aurora-copy">
          <h1 id="demand-overview-heading">Campaign overview</h1>
          <p className="demand-dashboard-lede">Check delivery, spend and landing-page performance.</p>
        </div>
        <div className="demand-aurora-art">
          <span className="demand-aurora-orbit" aria-hidden="true" />
          <img src="/brands/bros-demand-stacked-chrome.webp" alt="BROS DEMAND" width={520} height={260} />
          <button className="demand-aurora-toggle" type="button"
            aria-label={motionPaused ? "Play decorative motion" : "Pause decorative motion"}
            onClick={() => setMotionPaused(paused => !paused)}>
            <span aria-hidden="true">{motionPaused ? "▶" : "Ⅱ"}</span>
          </button>
        </div>
      </section>
      {!enabled ? <section className="luminous-section" aria-label="Staging status">
        <p>Live reports and sign-in are disabled on this deployment until staging access is configured.</p>
      </section> : stage === "ready" ? <>
        <nav className="demand-dashboard-nav" aria-label="DEMAND workspace">
          <label className="demand-campaign-picker" htmlFor="demand-campaign">Campaign
            <select id="demand-campaign" value={view} onChange={e => { if (isAcqView(e.target.value)) setView(e.target.value); }}>
              <option value="acq-v4">ACQ-V4 · Landing-page test</option>
              <option value="acq-v3">ACQ-V3 · Previous campaign</option>
            </select>
          </label>
          <button type="button" onClick={signOut} disabled={busy}>Sign out</button>
        </nav>
        {message && <p role="status">{message}</p>}
        <AcqMonitor key={view} getToken={token} dashboard standalone view={view}
          renderSiteTraffic={report => <>
            <AcqMeasurementPlan report={report} />
            <AcqPilotCase report={report} />
            <SiteTraffic key={report.collectedAt} enabled={ga4Enabled} view={report.view}
              since={report.since} until={report.until} getToken={token} />
          </>} />
        {pausedCreatorEnabled && !release && <section className="luminous-section" aria-labelledby="paused-operations">
          <h2 id="paused-operations">Campaign operations</h2>
          <p>Private Preview. Create only as PAUSED after separate approval. Activation and spending are unavailable.</p>
          <PausedCampaignCreator signedIn registeredRenditionReview getToken={token} onSessionExpired={() => {
            setStage("signin"); setMessage("Your session expired. Sign in again.");
          }} />
        </section>}
        <p className="luminous-note">Meta reporting is read-only. No payment changes are available here.</p>
      </> : <section className="luminous-section demand-dashboard-access" aria-labelledby="operator-heading">
        <h2 id="operator-heading">Operator sign-in</h2>
        {(message || stage === "checking") && <p role="status">{message || "Checking sign-in…"}</p>}
        {stage === "signin" && <button type="button" onClick={sendCode} disabled={busy||cooldown>0}>Send email code</button>}
        {stage === "code" && <form className="auth-form" onSubmit={signIn}>
          <label htmlFor="demand-code">Email verification code</label>
          <input id="demand-code" type="text" inputMode="numeric" autoComplete="one-time-code"
            value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,"").slice(0,6))} required maxLength={6} />
          <button type="submit" disabled={busy||code.length!==6}>Sign in</button>
          <button type="button" onClick={sendCode} disabled={busy||cooldown>0}>Resend code</button>
        </form>}
      </section>}
    </div>
  </main>;
}
