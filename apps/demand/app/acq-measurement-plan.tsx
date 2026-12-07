import type { AcqReport } from "@/lib/demand/acq-v3-report";
import { planAcqV4Measurement } from "@/lib/demand/acq-v4-measurement";

const count = new Intl.NumberFormat("en-MY");

export default function AcqMeasurementPlan({report}:{report:AcqReport}) {
  if (report.view !== "acq-v4") return null;
  const plan=planAcqV4Measurement(report);
  const draftName="BROS-DEMAND-ACQ-V4-measurement-"+report.since+"-"+report.until+".json";
  return <section className="demand-ga4 demand-measurement" aria-labelledby="demand-measurement-heading">
    <h3 id="demand-measurement-heading">Diagnosis &amp; next test</h3>
    {!plan ? <p>Meta returned no campaign row for this window. Load dates with campaign activity before drafting a test. No rows does not mean zero.</p> : <>
      <p>{plan.finding}{" "}
        {plan.baseline.linkClicks === null ? "Link clicks unknown" : count.format(plan.baseline.linkClicks)+" link clicks"}{" · "}
        {plan.baseline.landingPageViews === null ? "landing-page views unknown" : count.format(plan.baseline.landingPageViews)+" landing-page views"}.
      </p>
      <p className="luminous-note">{plan.limitation} Source: Meta · {report.since} to {report.until} MYT.</p>
      <details className="acq-secondary">
        <summary>Open no-spend test draft</summary>
        <dl className="acq-settings">
          <div><dt>Hypothesis</dt><dd>{plan.hypothesis}</dd></div>
          <div><dt>What to test</dt><dd>{plan.protocol}</dd></div>
          <div><dt>Primary measure</dt><dd>{plan.primaryMetric}</dd></div>
          <div><dt>How to decide</dt><dd>{plan.decisionRule}</dd></div>
          <div><dt>Time and budget</dt><dd>15 minutes · RM0 extra · Draft, not run</dd></div>
        </dl>
        <a download={draftName} href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(plan,null,2))}>Download test draft</a>
      </details>
    </>}
  </section>;
}
