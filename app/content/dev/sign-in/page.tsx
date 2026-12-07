import {contentPrivatePreviewOrigin} from '@/lib/content/content-private-preview-session.ts';
import ContentDevPasswordSignIn from './password-sign-in';
export const dynamic='force-dynamic';
export default async function ContentDevSignIn({searchParams}:{searchParams:Promise<{google?:string}>}){
 if(!contentPrivatePreviewOrigin()||process.env.CONTENT_PRIVATE_GOOGLE_AUTH!=='true')return <ContentDevPasswordSignIn/>;
 const failed=(await searchParams).google==='failed';
 return <main style={{maxWidth:440,margin:'6rem auto',padding:'1.5rem',fontFamily:'system-ui'}}>
  <p style={{fontSize:12,letterSpacing:2}}>BROS CONTENT · DEVELOPMENT</p>
  <h1>Log masuk</h1><p>Gunakan akaun Google BOLEHEJAS yang dibenarkan.</p>
  <form action="/api/auth/google/start" method="post"><button type="submit">Teruskan dengan Google</button></form>
  {failed&&<p role="alert">Log masuk Google belum berjaya. Pastikan anda memilih akaun BOLEHEJAS.</p>}
 </main>;
}
