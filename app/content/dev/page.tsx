import {getContentOwnerReleaseOrigin} from '@/lib/content/content-owner-release.ts';
import {createContentPreviewSessionVerifier,getContentPreviewPageRequest,usesContentSupabasePreview} from '@/lib/content/content-private-preview-session.ts';
/** Authenticated CONTENT DEV application; no public production cutover. */
import {isContentRuntimeEnabled} from '@/lib/content/neon-content-auth-gate.ts';
import {createContentPublicRunner} from '@/lib/content/neon-content-public-runner.ts';
import ContentWorkspaceClient from './content-workspace-client';
export const dynamic='force-dynamic';
export default async function ContentDevPage(){
 const verify=createContentPreviewSessionVerifier();
 const principal=await verify(await getContentPreviewPageRequest());
 const ownerRelease=getContentOwnerReleaseOrigin(process.env)!==null;
 if(!principal)return <main className="content-neon-shell" lang="ms">
  <section className="content-neon-hero content-neon-sign-in">
   <div>
    <span className="content-neon-badge">{ownerRelease?'STUDIO KANDUNGAN · AKSES PEMILIK':'RUANG UJIAN'}</span>
    <h1>BROS CONTENT</h1>
    <p>{ownerRelease?'Log masuk untuk membuka ruang kerja anda.':usesContentSupabasePreview()?'Sesi Preview belum disahkan.':'Sesi Neon Auth belum disahkan.'}</p>
    <a className="content-neon-action" href="/content/dev/sign-in">{ownerRelease?'Log masuk':'Log masuk ke DEVELOPMENT'}</a>
   </div>
  </section>
 </main>;
 const preview = isContentRuntimeEnabled(process.env);
 const autoRequested=process.env.CONTENT_DEV_PUBLIC_AUTO_ENABLED==='true';
 const autoEnabled=autoRequested&&createContentPublicRunner()?.scope.principalId===principal.userId;
 return <ContentWorkspaceClient ownerRelease={ownerRelease}
  jobHistoryEnabled={preview && process.env.CONTENT_DEV_JOB_HISTORY_ENABLED === 'true'}
  publicAutoEnabled={autoEnabled}
  jobSubmissionEnabled={preview && process.env.CONTENT_DEV_JOB_SUBMISSION_ENABLED === 'true' && (!autoRequested||autoEnabled)}
 />;
}
