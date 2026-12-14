'use client';
import {useEffect,useState} from 'react';
import {exactJpgReuse,jpgReuseChecks,type JpgReuseScope} from '@/lib/portfolio/content-jpg-reuse-review-contract';
import {signExactOriginalJpgReview} from '@/lib/portfolio/content-jpg-reuse-review-signing';
import type {ContentReviewerKey} from '@/lib/portfolio/content-review-signing';
const labels=['Saya telah menyemak visual dan teks pelan asal.',
  'Logo rasmi dan dakwaan telah disemak.',
  'Pendedahan AI pada visual adalah tepat.',
  'Saya benarkan semakan di DEMAND Preview sahaja.'];
export default function OriginalJpgReview({scope,reviewerKey}:{scope:JpgReuseScope;reviewerKey:ContentReviewerKey|null}){
  const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState(''),[verified,setVerified]=useState(false);
  const [checked,setChecked]=useState<string[]>([]),[receipt,setReceipt]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    let alive=true;let url='';
    if(file&&file.size===339780&&file.type==='image/jpeg'){
      file.arrayBuffer().then(bytes=>crypto.subtle.digest('SHA-256',bytes)).then(digest=>{
        if(!alive)return;
        const hex=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
        if(hex!==exactJpgReuse.sourceSha256){setMessage('Fail ini bukan JPG asal v01.');return;}
        url=URL.createObjectURL(file);setPreview(url);setVerified(true);setMessage('JPG asal v01 disahkan dalam pelayar.');
      }).catch(()=>{if(alive)setMessage('Fail tidak dapat disemak.');});
    }else if(file)setMessage('Pilih fail JPG asal v01.');
    return ()=>{alive=false;if(url)URL.revokeObjectURL(url);};
  },[file]);
  async function sign(){
    if(!file||!verified||!reviewerKey||checked.length!==jpgReuseChecks.length||busy)return;
    setBusy(true);setMessage('');setReceipt('');
    try {
      const r=await signExactOriginalJpgReview(reviewerKey,scope,new Uint8Array(await file.arrayBuffer()),
        jpgReuseChecks.filter(v=>checked.includes(v)));
      setReceipt(JSON.stringify(r));setMessage('Tandatangan semakan siap. Salin resit ke DEMAND Preview.');
    } catch {setMessage('Tandatangan tidak dapat disahkan. Semak JPG, kunci penyemak dan tempoh kelulusan.');}
    finally {setBusy(false);}
  }
  async function copy(){
    try {await navigator.clipboard.writeText(receipt);setMessage('Resit disalin. Tampal di DEMAND Preview.');}
    catch {setMessage('Salin teks resit secara manual daripada ruang di bawah.');}
  }
  return <section className="approval-card" id="original-jpg-v01" aria-labelledby="original-jpg-heading">
    <h2 id="original-jpg-heading">Semak dan tandatangani JPG asal “Saya fikir dulu” v01</h2>
    <p>Untuk satu pelan BROS SELL sahaja. Fail kekal dalam pelayar. Ini bukan kebenaran cipta, lancar atau belanja.</p>
    {!reviewerKey&&<p>Kunci pemilik berdaftar tidak tersedia dalam pelayar ini. Gunakan pelayar asal yang menyimpan kunci itu.</p>}
    <label>JPG asal v01 <input type="file" accept="image/jpeg,.jpg,.jpeg" disabled={busy}
      onChange={e=>{setVerified(false);setPreview('');setChecked([]);setReceipt('');setMessage('');setFile(e.target.files?.[0]??null);}} /></label>
    {preview&&<img src={preview} width={270} height={338} alt="JPG asal Saya fikir dulu v01" />}
    {verified&&<fieldset disabled={busy||!!receipt}><legend>Semakan pemilik</legend>
      {jpgReuseChecks.map((v,i)=><label className="review-choice" key={v}><input type="checkbox"
        checked={checked.includes(v)} onChange={e=>setChecked(e.target.checked?[...checked,v]:checked.filter(x=>x!==v))}/>{labels[i]}</label>)}
    </fieldset>}
    <button type="button" disabled={busy||!verified||!reviewerKey||checked.length!==jpgReuseChecks.length||!!receipt}
      onClick={sign}>Tandatangani semakan JPG</button>
    {receipt&&<><label>Resit bertandatangan<textarea readOnly value={receipt} rows={5}/></label>
      <button type="button" onClick={copy}>Salin resit JPG</button><a href={'https://'+exactJpgReuse.previewHost+'/'}>Buka DEMAND Preview</a></>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
