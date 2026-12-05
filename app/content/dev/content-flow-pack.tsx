'use client';

import {useId,useState} from 'react';
import type {ContentFlowPackDraft} from '@/lib/content/neon-content-flow-pack';

export default function ContentFlowPack({pack}:Readonly<{pack:ContentFlowPackDraft|null}>){
 const selectId=useId();
 const[selected,setSelected]=useState(1);
 const[manual,setManual]=useState<'pack'|'clip'|null>(null);
 const[status,setStatus]=useState('');
 if(!pack)return null;
 const clip=pack.clips.find(value=>value.number===selected)??pack.clips[0];
 const manualText=manual==='clip'?clip.text:pack.text;
 async function copy(which:'pack'|'clip'){
  if(!pack)return;
  try{
   await navigator.clipboard.writeText(which==='clip'?clip.text:pack.text);
   setManual(null);
   setStatus(which==='clip'?`Babak ${clip.number} disalin. Tampal ke Google Flow.`:
    'Pek disalin. Tampal arahan umum dan satu babak pada satu masa dalam Google Flow.');
  }catch{
   setManual(which);
   setStatus('Salinan automatik tidak tersedia. Pilih dan salin teks di bawah.');
  }
 }
 return <details style={{margin:'8px 0'}}>
  <summary style={{cursor:'pointer'}}>Pek Google Flow (draf)</summary>
  <p style={{fontSize:13}}>Arahan daripada babak yang sudah disimpan. Tiada video dijana atau dihantar ke Google.</p>
  <button type="button" onClick={()=>void copy('pack')}>Salin pek Google Flow</button>{' '}
  <button type="button" onClick={()=>setManual(value=>value==='pack'?null:'pack')} aria-expanded={manual==='pack'}>
   {manual==='pack'?'Sembunyikan teks':'Lihat teks'}
  </button>
  <div style={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:6,marginTop:8}}>
   <label htmlFor={selectId}>Babak</label>
   <select id={selectId} value={clip.number} onChange={event=>{setSelected(Number(event.target.value));setStatus('');}}>
    {pack.clips.map(value=><option key={value.number} value={value.number}>Babak {value.number} · {value.duration}s</option>)}
   </select>
   <button type="button" onClick={()=>void copy('clip')}>Salin babak ini</button>
  </div>
  {status&&<p role="status" style={{fontSize:13}}>{status}</p>}
  {manual&&<label style={{display:'grid',gap:6,marginTop:8}}>
   {manual==='clip'?`Teks babak ${clip.number}`:'Teks pek Google Flow'}
   <textarea readOnly value={manualText} rows={10} onFocus={event=>event.currentTarget.select()} style={{width:'100%',boxSizing:'border-box'}}/>
  </label>}
 </details>;
}
