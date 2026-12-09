'use client';
import {useRef,useState,useEffect} from 'react';
import {openDirectDraft} from '@/lib/bci/content-draft-direct';
const target="https://bros-demand-git-work-demand-stan-8a28cb-bolehejassolutions-8492.vercel.app";
const fixture={campaignId:'5cf8ff3e-fd55-4bdf-bd14-f6902081b94d',product:'Semak ukuran sebelum menjahit (contoh)',objective:'Ujian serahan draf antara dua tab',status:'draft'} as const;
export default function Preview(){
 const [status,setStatus]=useState('');
 const pending=useRef<(()=>void)|null>(null);
 useEffect(()=>()=>pending.current?.(),[]);
 return <main lang="ms" style={{background:'#101b33',color:'#f0f5ff',minHeight:'100vh',padding:24,fontFamily:'system-ui'}}>
  <p>BROS CONTENT · Preview pemilik</p><h1>Uji Buka di DEMAND</h1>
  <p>Draf contoh sahaja. Tiada perubahan pada ruang kerja anda.</p>
  <p><strong>{fixture.product}</strong></p>
  <p>Pastikan DEMAND staging sudah log masuk pada pelayar ini.</p>
  <button type="button" style={{minHeight:44,padding:'0 18px',cursor:'pointer'}} onClick={()=>{
   pending.current?.();setStatus('Menunggu DEMAND…');
   pending.current=openDirectDraft(fixture,target,outcome=>setStatus(outcome==='received'
    ? 'Lulus: DEMAND menerima rujukan draf contoh.' : 'Tiada pengesahan. Pastikan DEMAND sudah log masuk atau guna import JSON.'));
  }}>Buka di DEMAND</button><p role="status">{status}</p>
 </main>;
}
