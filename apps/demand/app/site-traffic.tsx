"use client";

import { useEffect, useState } from "react";
import type { AcqView } from "@/lib/demand/acq-v3-report";

type Status = "reported" | "no_rows" | "withheld" | "timezone_mismatch" | "unavailable" | "identity_unavailable" | "property_rejected" | "busy";
type Read = { key:string; status:Status; sessions:number|null; engagedSessions:number|null };
const messages:Record<Exclude<Status,"reported">,string> = {
  no_rows:"GA4 returned no matching traffic rows. That does not establish zero sessions.",
  withheld:"GA4 flagged this report as limited. Session totals aren’t shown.",
  timezone_mismatch:"GA4 uses a different reporting timezone. Totals aren’t shown against the Malaysia date range.",
  unavailable:"The GA4 report couldn’t be loaded. The Meta report above is unaffected.",
  identity_unavailable:"The Preview connection could not authenticate with Google. No GA4 counts are shown.",
  property_rejected:"Google rejected the GA4 property request. Check the property Viewer grant and Data API configuration.",
  busy:"GA4 is temporarily busy. Try the traffic report again in a moment.",
};
const format = new Intl.NumberFormat("en-MY");
const isCount = (n:unknown):n is number => typeof n==="number" && Number.isSafeInteger(n) && n>=0;

export default function SiteTraffic({enabled,view,since,until,getToken}:{
  enabled:boolean;view:AcqView;since:string;until:string;getToken:()=>Promise<string>;
}) {
  const [data,setData]=useState<Read|null>(null);
  const [attempt,retry]=useState(0);
  const key=[view,since,until,attempt].join("/");
  useEffect(()=>{
    if (!enabled) return;
    const ctrl=new AbortController();
    (async()=>{
      try {
        const jwt=await getToken();
        if(ctrl.signal.aborted)return;
        const query=new URLSearchParams({view,since,until});
        const response=await fetch("/api/internal/demand-ga4?"+query,{method:"GET",signal:ctrl.signal,
          headers:{Authorization:"Bearer "+jwt},cache:"no-store",redirect:"error"});
        if (!response.headers.get("cache-control")?.includes("no-store") ||
            !response.headers.get("vary")?.toLowerCase().includes("authorization")) throw Error();
        const json=await response.json();
        if (!response.ok) {
          const status=(
            response.status===502 && json?.error==="GA4_PROPERTY_ACCESS_REJECTED" ? "property_rejected" :
            (response.status===502 || response.status===503) && json?.error==="GA4_IDENTITY_UNAVAILABLE" ? "identity_unavailable" :
            (response.status===503 && json?.error==="GA4_PROVIDER_BUSY") || (response.status===429 && json?.error==="GA4_BUSY") ? "busy" :
            "unavailable"
          );
          if(!ctrl.signal.aborted)setData({key,status,sessions:null,engagedSessions:null});
          return;
        }
        if (json?.source!=="GA4_DATA_API" || json.view!==view || json.since!==since || json.until!==until) throw Error();
        if (json.state==="reported" && isCount(json.sessions) && isCount(json.engagedSessions) && json.engagedSessions<=json.sessions) {
          if(!ctrl.signal.aborted)setData({key,status:"reported",sessions:json.sessions,engagedSessions:json.engagedSessions});
        } else if (["no_rows","withheld","timezone_mismatch"].includes(json.state) &&
            json.sessions===null && json.engagedSessions===null) {
          if(!ctrl.signal.aborted)setData({key,status:json.state,sessions:null,engagedSessions:null});
        } else throw Error();
      } catch {if(!ctrl.signal.aborted)setData({key,status:"unavailable",sessions:null,engagedSessions:null});}
    })();
    return ()=>ctrl.abort();
  },[enabled,key,view,since,until,getToken]);

  const active=data?.key===key ? data : null;
  return <section className="demand-ga4" aria-labelledby="demand-ga4-heading">
    <h3 id="demand-ga4-heading">Website traffic · GA4</h3>
    <p className="luminous-note">Website sessions attributed to the selected campaign’s UTM tags. This is not the same count as Meta landing-page views.</p>
    {!enabled ? <p>GA4 is not connected yet.</p> :
     !active ? <p role="status">Reading website traffic from GA4…</p> :
     active.status==="reported" && active.sessions!==null && active.engagedSessions!==null ?
       <dl className="acq-metrics">
         <div><dt>GA4 sessions</dt><dd>{format.format(active.sessions)}</dd></div>
         <div><dt>GA4 engaged sessions</dt><dd>{format.format(active.engagedSessions)}</dd></div>
       </dl> :
       <><p role="status">{active.status==="reported" ? messages.unavailable : messages[active.status]}</p>
         {(active.status==="busy" || active.status==="unavailable") &&
           <button type="button" onClick={()=>retry(v=>v+1)}>Retry GA4 report</button>}</>}
  </section>;
}
