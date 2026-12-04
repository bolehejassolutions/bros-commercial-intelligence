"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { parseAcqReport, type AcqMetrics, type AcqObject, type AcqReport, type AcqView } from "@/lib/demand/acq-v3-report";
import { demandMetaReportingDate } from "@/lib/demand/meta-reporting-date";
import { dashboardAttention, validAcqWindow } from "@/lib/demand/acq-dashboard";
import { providerMessages } from "@/lib/demand/provider-messages";
import { acquisitionAnalytics, attributionHandoff, landingFunnel, reviewAcqFlight } from "@/lib/demand/acq-v3-review";
import "./acq-monitor.css";

const defaultAcqDay = (view: AcqView) => {
  const now = new Date();
  const yesterday = demandMetaReportingDate(new Date(now.getTime() - 86400000));
  return view === "acq-v4" && yesterday < "2026-12-04" ? demandMetaReportingDate(now) : yesterday;
};

const cash = new Intl.NumberFormat("en-MY", {style: "currency", currency: "MYR"});
const quantity = new Intl.NumberFormat("en-MY", {maximumFractionDigits: 2});
const clock = new Intl.DateTimeFormat("en-MY", {timeZone: "Asia/Kuala_Lumpur", dateStyle: "medium", timeStyle: "short"});
const amounts = new Set<keyof AcqMetrics>(["spend", "cpc", "cpm", "cpa"]);
const measures = [
  ["spend", "Spend"], ["impressions", "Impressions"], ["reach", "Reach"], ["clicks", "Clicks"],
  ["ctr", "CTR"], ["cpc", "CPC"], ["cpm", "CPM"], ["purchases", "Meta purchases"], ["cpa", "Meta CPA"],
] as const;
const dashboardMeasures = [["spend", "Spend"], ["impressions", "Impressions"], ["reach", "Reach"],
  ["clicks", "Clicks"], ["purchases", "Meta purchases"], ["cpa", "Meta CPA"]] as const;
const names = {account: "Account", campaign: "Campaign", adset: "Ad set", ad: "Ad"};
const statusNames: Record<string, string> = {"1":"Active", "2":"Disabled", "3":"Unsettled", "7":"Pending review",
  "8":"Pending settlement", "9":"In grace period", "100":"Pending closure", "101":"Closed"};
function metric(key: keyof AcqMetrics, value: number | null) {
  if (value === null) return "Unknown";
  return amounts.has(key) ? cash.format(value) : quantity.format(value) + (key === "ctr" ? "%" : "");
}
const budget = (v: number | null) => v === null ? "Unknown" : cash.format(v / 100);
const time = (v: string | null) => v === null ? "Unknown" : clock.format(new Date(v)) + " MYT";
function delivery(row: AcqObject) {
  if (row.kind === "account") return row.status ? statusNames[row.status] ?? "Meta code " + row.status : "Unknown";
  return row.status === row.effectiveStatus ? row.effectiveStatus : (row.status ?? "Unknown") + " / effective " + (row.effectiveStatus ?? "Unknown");
}
function followUp(row: AcqObject) {
  const data = row.insights;
  if (data.state === "NO_ROWS_NOT_ZERO") return "Check delivery and try a window inside the campaign schedule. Meta returned no rows for these dates.";
  if (data.conflictingPurchases) return "Purchase labels disagree. Review their attribution definitions before using CPA.";
  if (data.purchases !== null && data.purchases > 0) return "Compare the Meta purchase signal with GA4 and the matching BCI payment evidence before attributing revenue.";
  if (data.linkClicks !== null && data.landingPageViews !== null && data.linkClicks > data.landingPageViews)
    return "Meta reported " + data.linkClicks + " link clicks and " + data.landingPageViews + " landing-page views. Check the destination and landing-page event before changing the ads.";
  return "Review Purchase event coverage and the selected attribution window before making a spend decision.";
}

function DeliveryDetails({dashboard, children}: {dashboard: boolean; children: ReactNode}) {
  return dashboard ? <details className="acq-secondary"><summary>Delivery details and reconciliation</summary>{children}</details> : <>{children}</>;
}

export default function AcqMonitor({getToken, dashboard = false, standalone = false, view = "acq-v3", renderSiteTraffic, renderChangeReview}: {getToken: () => Promise<string>; dashboard?: boolean; standalone?: boolean; view?: AcqView; renderSiteTraffic?: (report: AcqReport) => ReactNode; renderChangeReview?: (report: AcqReport) => ReactNode}) {
  const title = view === "acq-v4" ? "ACQ-V4" : "ACQ-V3";
  const firstDay = () => defaultAcqDay(view);
  const [since, setSince] = useState(firstDay);
  const [until, setUntil] = useState(firstDay);
  const [report, setReport] = useState<AcqReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [interactive, setInteractive] = useState(false);
  useEffect(() => { setInteractive(true); }, []);
  const today = demandMetaReportingDate(new Date());

  const requestRunning = useRef(false);
  const autoLoaded = useRef(false);
  const readReport = useCallback(async (from: string, through: string) => {
    if (requestRunning.current) return;
    setSince(from); setUntil(through); if (!standalone) setReport(null);
    if (!validAcqWindow(from, through, today)) {
      setMessage(providerMessages.INVALID_REPORTING_WINDOW); return;
    }
    requestRunning.current = true;
    setBusy(true);
    setMessage("Reading " + title + " from Meta…");
    try {
      const token = await getToken();
      const query = new URLSearchParams({view, since:from, until:through});
      const result = await fetch("/api/internal/demand-meta?" + query, {method: "GET", cache: "no-store", redirect: "error",
        headers: {Authorization: "Bearer " + token}});
      if (!result.headers.get("cache-control")?.includes("no-store") ||
          !result.headers.get("vary")?.toLowerCase().includes("authorization")) throw Error();
      const data = await result.json();
      if (!result.ok) {
        const description = typeof data?.error === "string" && Object.hasOwn(providerMessages, data.error) ? providerMessages[data.error] : "The report is unavailable.";
        setMessage(description + " (HTTP " + result.status + ")"); return;
      }
      const snapshot = parseAcqReport(data, from, through, view);
      if (!snapshot) { setMessage("The response did not match the campaign, objects or reporting window."); return; }
      setReport(snapshot);
      setMessage("");
    } catch { setMessage("Could not complete the signed-in read. Check your session and try again."); }
    finally { requestRunning.current = false; setBusy(false); }
  }, [getToken, standalone, title, today, view]);

  useEffect(() => {
    if (!standalone || autoLoaded.current) return;
    autoLoaded.current = true;
    const start = defaultAcqDay(view);
    void readReport(start, start);
  }, [standalone, readReport, view]);

  function refresh(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void readReport(String(fields.get("since") ?? ""), String(fields.get("until") ?? ""));
  }

  const campaign = report?.objects[1], adset = report?.objects[2];
  const funnel = campaign ? landingFunnel(campaign) : null;
  const checks = report?.view === "acq-v3" ? reviewAcqFlight(report) : [];
  const differences = checks.filter(check => check.state === "Differs").length;
  const unknown = checks.filter(check => check.state === "Unknown").length;
  const attention = campaign && <aside className="demand-dashboard-attention" aria-labelledby="demand-attention-heading">
    <h3 id="demand-attention-heading">What needs attention</h3><p>{dashboardAttention(campaign.insights)}</p>
  </aside>;
  return <section id="demand-monitor" className="demand-toolkit acq-monitor" aria-labelledby="acq-heading">
    <h2 id="acq-heading" className="demand-tools-title">{dashboard ? "BROS SELL · " + title : title + " campaign monitor"}</h2>
    {dashboard && <p className="luminous-note acq-intro">{standalone ? "Meta reporting · Malaysia time · Up to 31 days" : "ACQ-V3 is the only campaign connected in this preview. Select a range of up to 31 days in Malaysia time."}</p>}
    <form className="acq-dates" onSubmit={refresh}>
      <label>From (MYT)<input type="date" name="since" required value={since} max={today} disabled={!interactive || busy}
        onChange={e => {setSince(e.target.value); if (!standalone) setReport(null); setMessage("");}} /></label>
      <label>Through (MYT)<input type="date" name="until" required value={until} max={today} disabled={!interactive || busy}
        onChange={e => {setUntil(e.target.value); if (!standalone) setReport(null); setMessage("");}} /></label>
      <button type="submit" disabled={!interactive || busy}>{busy ? "Reading…" : dashboard ? "Load report" : "Read ACQ-V3"}</button>
    </form>
    {message && <p role="status">{message}</p>}
    {dashboard && !report && !message && <p className="luminous-note">Load the selected dates to see the latest report from Meta.</p>}
    {report && campaign && adset && <>
      {standalone && <p className="acq-date-context">Showing {report.since} to {report.until} MYT · {delivery(campaign)}{report.until === today ? " · Today is still in progress" : ""}</p>}
      {dashboard && standalone && attention}
      <h3>{dashboard ? "Campaign snapshot" : campaign.name ?? title}</h3>
      {!standalone && <p>{delivery(campaign)} · {report.since} to {report.until} MYT{report.until === today ? " · Today is still in progress" : ""}</p>}
      <dl className="acq-metrics">{(dashboard ? dashboardMeasures : measures).map(([key, label]) =>
        <div key={key}><dt>{label}</dt><dd>{metric(key, campaign.insights[key])}</dd></div>)}</dl>
      {dashboard && !standalone && attention}
      {!dashboard && campaign.insights.state === "NO_ROWS_NOT_ZERO" && <p>NO_ROWS_NOT_ZERO · Meta returned no campaign row for this window.</p>}
      <h3>Landing-page performance</h3>
      {funnel && <dl className="acq-metrics">
        <div><dt>Link clicks</dt><dd>{metric("linkClicks",funnel.linkClicks)}</dd></div>
        <div><dt>Landing-page views</dt><dd>{metric("landingPageViews",funnel.landingPageViews)}</dd></div>
        <div><dt>Views per link click</dt><dd>{metric("ctr",funnel.viewRate)}</dd></div>
        <div><dt>Cost per landing-page view</dt><dd>{metric("cpc",funnel.costPerView)}</dd></div>
      </dl>}
      {standalone && renderSiteTraffic?.(report)}
      {!dashboard && <p>{followUp(campaign)}</p>}
      <DeliveryDetails dashboard={dashboard}>
      {report.view === "acq-v3" && <details className="acq-secondary"><summary>Reconcile with GA4 and BCI</summary>
        <p>In BROS SELL Website, select {report.since} through {report.until} and filter Session campaign to <code>{acquisitionAnalytics.campaign}</code> and Session medium to <code>{acquisitionAnalytics.medium}</code>.</p>
        <p>BCI needs a consented checkout reference matched to a paid HitPay order. A settlement also needs its payout reference. Payment and settlement are unverified for this report.</p>
        <a href={acquisitionAnalytics.url} target="_blank" rel="noreferrer">Open BROS SELL Analytics</a>
        <a download={"BCI-ACQ-V3-" + report.since + "-" + report.until + ".json"}
          href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(attributionHandoff(report),null,2))}>Download BCI reconciliation handoff</a>
      </details>}
      <h3>Current delivery settings</h3>
      <dl className="acq-settings">
        {[campaign, adset].map(row => row.settings && <div key={row.id}>
          <dt>{names[row.kind]} budget</dt><dd>Lifetime {budget(row.settings.lifetimeBudgetMinor)} · Daily {budget(row.settings.dailyBudgetMinor)} · Remaining {budget(row.settings.remainingBudgetMinor)}</dd>
          <dt>{names[row.kind]} schedule</dt><dd>{time(row.settings.start)} – {time(row.settings.end)}</dd>
        </div>)}
        <div><dt>Ad set targeting</dt><dd>Countries {adset.settings?.countries?.join(", ") || "Unknown"} · Ages {adset.settings?.ageMin ?? "Unknown"}–{adset.settings?.ageMax ?? "Unknown"}</dd>
        <dt>Conversion event and dataset</dt><dd>{adset.settings?.event ?? "Unknown"} · {adset.settings?.dataset ?? "Unknown"}</dd></div>
      </dl>
      {report.view === "acq-v3" && <details className="acq-secondary"><summary>Approved flight comparison · {differences} differences, {unknown} unknown</summary>
        <dl className="acq-settings">{checks.map(check=><div key={check.label}><dt>{check.label} · {check.state}</dt>
          <dd>{check.observed ?? "Unknown"}{check.state !== "Matches" && " · Approved " + check.expected}</dd></div>)}</dl>
      </details>}
      <h3>Account, campaign, ad set and ads</h3>
      <div className="acq-scroll" tabIndex={0} aria-label="Delivery and performance by object">
        <table><caption>Each row is a separate Meta aggregation.</caption>
          <thead><tr><th scope="col">Object</th><th scope="col">Delivery</th>
            {measures.map(([key,label]) => <th key={key} scope="col">{label}</th>)}</tr></thead>
          <tbody>{report.objects.map(row => <tr key={row.id}>
            <th scope="row">{row.name ?? names[row.kind]}<small>{names[row.kind]} · {row.id}</small></th>
            <td>{delivery(row)}{row.insights.state === "NO_ROWS_NOT_ZERO" && <small>No rows</small>}</td>
            {measures.map(([key]) => <td key={key}>{metric(key,row.insights[key])}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <p className="luminous-note">Meta Graph API {report.apiVersion} · Collected {time(report.collectedAt)}.
        {" "}CPA uses spend divided by reported purchases{campaign.insights.purchaseAction ? " (" + campaign.insights.purchaseAction + ")" : ""}. Merchant settlement requires separate evidence.</p>
      <a download={title + "-" + report.since + "-" + report.until + ".json"}
        href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(report,null,2))}>Download dated report</a>
      </DeliveryDetails>
      {!dashboard && renderChangeReview?.(report)}
    </>}
  </section>;
}
