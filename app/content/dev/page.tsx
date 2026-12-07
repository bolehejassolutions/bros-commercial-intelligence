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
 if(!principal)return <main style={{padding:32,fontFamily:'system-ui'}}>
  <h1>BROS CONTENT</h1><p>{usesContentSupabasePreview()?'Sesi Preview belum disahkan.':'Sesi Neon Auth belum disahkan.'}</p>
  <a href="/content/dev/sign-in">Log masuk ke DEVELOPMENT</a>
 </main>;
 const preview = isContentRuntimeEnabled(process.env);
 const autoRequested=process.env.CONTENT_DEV_PUBLIC_AUTO_ENABLED==='true';
 const autoEnabled=autoRequested&&createContentPublicRunner()?.scope.principalId===principal.userId;
 return <ContentWorkspaceClient ownerRelease={getContentOwnerReleaseOrigin(process.env)!==null}
  jobHistoryEnabled={preview && process.env.CONTENT_DEV_JOB_HISTORY_ENABLED === 'true'}
  publicAutoEnabled={autoEnabled}
  jobSubmissionEnabled={preview && process.env.CONTENT_DEV_JOB_SUBMISSION_ENABLED === 'true' && (!autoRequested||autoEnabled)}
 />;
}
