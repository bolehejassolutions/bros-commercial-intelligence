"use client";

import {useRef, useState, type ChangeEvent} from "react";
import type {AcqReport} from "@/lib/demand/acq-v3-report";
import {planAcqV4Measurement} from "@/lib/demand/acq-v4-measurement";
import {caseFields, demandCaseStatus, draftDemandCase, makeDemandPilotCase, readDemandCaseNotes,
  type CaseNotes, type CaseTextKey} from "@/lib/demand/acq-v4-pilot-case";

type Plan = NonNullable<ReturnType<typeof planAcqV4Measurement>>;
const n = new Intl.NumberFormat("ms-MY");
const statusCopy = {
  DRAFT_NOT_RUN: "Draf, belum dijalankan",
  INCONCLUSIVE_OPERATOR_REPORTED: "Pemerhatian operator: belum konklusif",
  EVIDENCE_REFERENCE_REQUIRED: "Tambah rujukan bukti sebelum merekod keputusan ujian",
  OBSERVATION_RECORDED_NOT_VERIFIED: "Pemerhatian operator direkod, belum disahkan bebas",
} as const;

function CaseDesk({report, plan}:{report:AcqReport;plan:Plan}) {
  const [notes,setNotes] = useState(() => draftDemandCase(plan));
  const [message,setMessage] = useState("");
  const [loaded,setLoaded] = useState<CaseNotes|null>(null);
  const fileEpoch = useRef(0);
  const record = makeDemandPilotCase(report, notes)!;
  function update<K extends keyof CaseNotes>(key:K,value:CaseNotes[K]) {
    setNotes(prev => ({...prev,[key]:value}));
  }
  function field(key:CaseTextKey,title:string, rows=2) {
    return <label>{title}<textarea rows={rows} maxLength={caseFields[key]} value={notes[key]}
      onChange={e=>update(key,e.target.value)} /></label>;
  }
  async function importNotes(e: ChangeEvent<HTMLInputElement>) {
    const file=e.currentTarget.files?.[0];
    e.currentTarget.value="";
    const epoch=++fileEpoch.current;
    setLoaded(null);
    if(!file)return;
    try {
      if(file.size>32000)throw Error();
      const next=readDemandCaseNotes(JSON.parse(await file.text()),report);
      if(epoch!==fileEpoch.current)return;
      if(!next)throw Error();
      setLoaded(next);setMessage("Fail sepadan. Sahkan untuk menggantikan nota pada skrin ini.");
    } catch {if(epoch===fileEpoch.current)setMessage("Fail tidak sah atau julat laporan tidak sepadan. Nota sedia ada dikekalkan.");}
  }
  function downloadCase() {
    const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)+"\n"],{type:"application/json"}));
    const link=document.createElement("a");
    link.href=url;link.download="BROS-DEMAND-ACQ-V4-case-"+report.since+"-"+report.until+".json";
    link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
    setMessage("Fail kes disediakan. Simpan di tempat yang Dan boleh buka semula.");
  }
  const show=(count:number|null)=>count===null?"Belum diketahui":n.format(count);
  return <section className="demand-ga4 demand-case" aria-labelledby="demand-case-heading">
    <h3 id="demand-case-heading">Demand Workbench · ACQ-V4</h3>
    <p className="luminous-note">Satu kes daripada laporan {report.since} hingga {report.until} MYT. Simpan fail JSON sebelum tukar tarikh atau tutup halaman. Nota tidak disimpan ke pelayan. Jangan masukkan nama, nombor telefon atau butiran pelanggan.</p>
    <details className="acq-secondary"><summary>1 · Demand Brief</summary>
      <p className="luminous-note">Cadangan awal untuk BROS SELL, bukan penemuan kajian pasaran yang disahkan.</p>
      <div className="demand-case-fields">
        {field("audience","Sasaran pembeli")}{field("buyerProblem","Masalah pembeli")}
        {field("offer","Tawaran")}{field("objective","Objektif")}
      </div>
    </details>
    <details className="acq-secondary"><summary>2 · Diagnosa funnel</summary>
      <dl className="acq-settings">
        <div><dt>Impresi Meta</dt><dd>{show(record.evidence.impressions)}</dd></div>
        <div><dt>Klik pautan</dt><dd>{show(record.evidence.linkClicks)}</dd></div>
        <div><dt>Lawatan halaman menurut Meta</dt><dd>{show(record.evidence.landingPageViews)}</dd></div>
        <div><dt>Pertanyaan layak / masuk checkout / pesanan berbayar dipadankan</dt><dd>Belum diketahui</dd></div>
      </dl>
      <p>{plan.finding} {plan.limitation}</p>
    </details>
    <details className="acq-secondary"><summary>3 · Tindakan seterusnya</summary>
      <p>{plan.protocol}</p><p><strong>Bukti yang dicari:</strong> {plan.primaryMetric}.</p>
    </details>
    <details className="acq-secondary"><summary>4 · Pengurus eksperimen</summary>
      <div className="demand-case-fields">
        {field("hypothesis","Hipotesis",3)}{field("measure","KPI")}{field("window","Tempoh ujian")}
      </div>
      <p><strong>Kriteria ujian lalai:</strong> {plan.decisionRule}</p>
    </details>
    <details className="acq-secondary"><summary>5 · Draf operasi kempen</summary>
      {field("campaignDraft","Arahan draf",3)}
      <p className="luminous-note">Draf sahaja · RM0 tambahan. Tiada hantaran ke Meta, aktivasi atau pindaan pada kempen.</p>
    </details>
    <details className="acq-secondary"><summary>6 · Hasil dan pembelajaran</summary>
      <p className="luminous-note">Jualan dan CAC disahkan: belum tersedia. Nota operator bukan resit atau atribusi jualan.</p>
      <div className="demand-case-fields">
        <label>Hasil ujian<select value={notes.outcome} onChange={e=>update("outcome",e.target.value as CaseNotes["outcome"])}>
          <option value="not_run">Belum diuji</option><option value="inconclusive">Belum konklusif</option>
          <option value="observed_pass">Aliran lulus menurut pemerhatian</option><option value="observed_break">Gangguan ditemui menurut pemerhatian</option>
        </select></label>
        {field("evidenceRef","Rujukan bukti (tanpa butiran pelanggan)")}
        {field("learning","Apa yang dipelajari",3)}
        <label>Keputusan operator<select value={notes.decision} onChange={e=>update("decision",e.target.value as CaseNotes["decision"])}>
          <option value="pending">Belum buat keputusan</option><option value="continue">Teruskan</option>
          <option value="iterate">Ubah dan uji lagi</option><option value="stop">Hentikan</option>
        </select></label>
        {field("followUp","Tindakan susulan")}
      </div>
    </details>
    <p className="demand-case-state"><strong>Status:</strong> {statusCopy[demandCaseStatus(notes)]}</p>
    <div className="demand-case-actions">
      <button type="button" onClick={downloadCase}>Simpan fail kes</button>
      <label>Buka fail kes <input type="file" accept=".json,application/json" onChange={importNotes} /></label>
      {loaded && <button type="button" onClick={()=>{setNotes(loaded);setLoaded(null);setMessage("Nota kes dibuka. Bukti Meta kekal daripada laporan semasa.");}}>Ganti nota dengan fail</button>}
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
export default function AcqPilotCase({report}:{report:AcqReport}) {
  if(report.view!=="acq-v4")return null;
  const plan=planAcqV4Measurement(report);
  return plan?<CaseDesk key={plan.baseline.campaignId+":"+report.since+":"+report.until} report={report} plan={plan}/>:null;
}
