'use client';

import {useState} from 'react';

export default function ContentFlowPack({pack}:Readonly<{pack:string|null}>){
 const[manual,setManual]=useState(false);
 const[status,setStatus]=useState('');
 if(!pack)return null;
 async function copy(){
  if(!pack)return;
  try{
   await navigator.clipboard.writeText(pack);
   setManual(false);
   setStatus('Pek disalin. Tampal arahan umum dan satu babak pada satu masa dalam Google Flow.');
  }catch{
   setManual(true);
   setStatus('Salinan automatik tidak tersedia. Pilih dan salin teks di bawah.');
  }
 }
 return <details style={{margin:'8px 0'}}>
  <summary style={{cursor:'pointer'}}>Pek Google Flow (draf)</summary>
  <p style={{fontSize:13}}>Arahan daripada babak yang sudah disimpan. Tiada video dijana atau dihantar ke Google.</p>
  <button type="button" onClick={()=>void copy()}>Salin pek Google Flow</button>{' '}
  <button type="button" onClick={()=>setManual(value=>!value)} aria-expanded={manual}>
   {manual?'Sembunyikan teks':'Lihat teks'}
  </button>
  {status&&<p role="status" style={{fontSize:13}}>{status}</p>}
  {manual&&<label style={{display:'grid',gap:6,marginTop:8}}>
   Teks pek Google Flow
   <textarea readOnly value={pack} rows={10} onFocus={event=>event.currentTarget.select()} style={{width:'100%',boxSizing:'border-box'}}/>
  </label>}
 </details>;
}
