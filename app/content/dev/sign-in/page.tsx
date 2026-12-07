import {getContentOwnerReleaseOrigin} from '@/lib/content/content-owner-release.ts';
import {contentPrivatePreviewOrigin} from '@/lib/content/content-private-preview-session.ts';
import Image from 'next/image';
import ContentDevPasswordSignIn from './password-sign-in';
export const dynamic='force-dynamic';
export default async function ContentDevSignIn({searchParams}:{searchParams:Promise<{google?:string}>}){
 if(!contentPrivatePreviewOrigin()||process.env.CONTENT_PRIVATE_GOOGLE_AUTH!=='true')return <ContentDevPasswordSignIn/>;
 const failed=(await searchParams).google==='failed';
 const ownerRelease=getContentOwnerReleaseOrigin(process.env)!==null;
 return <main style={{minHeight:'100svh',display:'grid',placeItems:'center',boxSizing:'border-box',padding:'24px 16px',background:'radial-gradient(ellipse at top,#113544 0%,#07111e 64%)',color:'#edf7ff',fontFamily:'system-ui,Segoe UI,sans-serif'}}>
  <section aria-labelledby="content-sign-in-title" style={{width:'min(100%,440px)',boxSizing:'border-box',padding:'clamp(22px,6vw,38px)',background:'#0d1b2d',border:'1px solid #215566',borderRadius:18}}>
   <Image src="/bros-content-official.webp" alt="Logo rasmi BROS CONTENT" width={540} height={270} priority unoptimized
    style={{display:'block',width:172,maxWidth:'100%',height:'auto',marginBottom:18}}/>
   <p style={{fontSize:12,letterSpacing:'0.08em',fontWeight:700,color:'#a5f3fc'}}>{ownerRelease?'NEON · AKSES PEMILIK':'PREVIEW NEON · RUANG UJIAN'}</p>
   <h1 id="content-sign-in-title" style={{fontSize:'clamp(26px,6vw,34px)',margin:'8px 0'}}>Log masuk</h1>
   <p style={{color:'#bfd0df'}}>Gunakan akaun Google BOLEHEJAS yang dibenarkan. {ownerRelease?'Pendaftaran awam ditutup.':'Ruang ujian ini berasingan daripada BROS CONTENT live.'}</p>
   <form action="/api/auth/google/start" method="post">
    <button type="submit" style={{width:'100%',minHeight:44,marginTop:12,borderRadius:8,border:0,background:'#67e8f9',color:'#07111e',fontWeight:700,cursor:'pointer'}}>Teruskan dengan Google</button>
   </form>
   {failed&&<p role="alert" style={{padding:12,border:'1px solid #ad665d',borderRadius:8,color:'#ffd0cb'}}>Log masuk Google belum berjaya. Cuba sekali lagi dan pilih akaun BOLEHEJAS.</p>}
  </section>
 </main>;
}
