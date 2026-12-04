import { ACQ_V3, acqObjects } from "../../lib/demand/acq-v3-report.ts";

/** Synthetic Graph wire values for both the isolated browser and the HTTP tests. */
export function acqFixture(url: URL): Record<string, unknown> {
  const [,version,id,edge] = url.pathname.split("/");
  const item = acqObjects.find(row => row.id === id);
  if (!item || version !== "v26.0") throw Error("Unexpected fixture binding");
  const common = {account_id: ACQ_V3.account.slice(4),
    ...(item.kind === "adset" || item.kind === "ad" ? {campaign_id: ACQ_V3.campaign} : {}),
    ...(item.kind === "ad" ? {adset_id: ACQ_V3.adset} : {})};
  if (edge === "insights") {
    if (url.searchParams.get("level") !== item.kind || url.searchParams.get("limit") !== "2") throw Error("Unexpected report scope");
    const {since,until} = JSON.parse(url.searchParams.get("time_range")!);
    const zero = id === ACQ_V3.ads[1];
    if (id === ACQ_V3.ads[2] || (item.kind === "campaign" && since === "2025-03-02")) return {data: []};
    return {data: [{...common,...(item.kind === "account" ? {} : {[item.kind + "_id"]: id}),account_currency:"MYR",
      date_start:since, date_stop:until,spend:zero ? "0" : "12.34", impressions:"100",reach:"88",clicks:"2",
      ctr:"2.0",cpc:zero ? "0" : "6.17",cpm:zero ? "0" : "123.4",actions: [
        {action_type:"purchase",value:zero ? "0" : "2"}, {action_type:"offsite_conversion.fb_pixel_purchase",value:zero ? "0" : "2"},
      ]}]};
  }
  if (edge !== undefined) throw Error("Unexpected Graph edge");
  if (item.kind === "account") return {...common,id,name:"Fixture account",account_status:1,currency:"MYR",timezone_name:"Asia/Kuala_Lumpur"};
  const status={...common,id,name:"Fixture " + item.kind,status:"ACTIVE",effective_status:"ACTIVE"};
  if (item.kind === "ad") return status;
  if (item.kind === "campaign") return {...status,lifetime_budget:"35000",budget_remaining:"27481",
    start_time:"2026-12-01T08:00:00+0800",stop_time:"2026-12-08T08:00:00+0800"};
  return {...status,start_time:"2026-12-01T08:00:00+0800",end_time:"2026-12-08T08:00:00+0800",targeting:{age_min:20,age_max:55,geo_locations:{countries:["MY"]}},
    promoted_object:{pixel_id:"1636131111400103",custom_event_type:"PURCHASE"}};
}
