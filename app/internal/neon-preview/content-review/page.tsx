import {headers} from 'next/headers';
import {notFound,redirect} from 'next/navigation';
import {isNeonPreviewEnabled} from '@/lib/bci/neon-preview-handler';
import {BCI_NEON_PREVIEW_CANONICAL_ORIGIN} from '@/lib/bci/neon-preview-canonical-origin';
import {demandMetaSignInRedirect,isDemandCreativeReusePreviewEnabled} from '@/lib/demand/meta-preview-ui-gate';
import ContentReview from './review-client';
import './studio.css';
import '../../bros-luminous.css';
export const dynamic='force-dynamic';
export const revalidate=0;
export const metadata={robots:{index:false,follow:false},title:'BROS CONTENT — Semakan kandungan'};
export default async function ContentReviewPage(){
  if(isDemandCreativeReusePreviewEnabled(process.env)){
    const signInOrigin=demandMetaSignInRedirect((await headers()).get('host'));
    if(signInOrigin)redirect(new URL('/internal/neon-preview/content-review',signInOrigin).href);
    return <ContentReview demandReuseOnly/>;
  }
  if(!isNeonPreviewEnabled(process.env))notFound();
  if((await headers()).get('host')!==new URL(BCI_NEON_PREVIEW_CANONICAL_ORIGIN).host)
    redirect(BCI_NEON_PREVIEW_CANONICAL_ORIGIN+'/internal/neon-preview/content-review');
  return <ContentReview/>;
}
