import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import Preview from './preview';

export const dynamic='force-dynamic';
export default async function Page() {
 const h=await headers();
 if(process.env.VERCEL_ENV!=='preview' ||
    process.env.VERCEL_GIT_COMMIT_REF!=="test/content-owner-handoff-20261209" ||
    h.get('host')!=="bros-content-git-work-content-ne-a475d7-bolehejassolutions-8492.vercel.app") notFound();
 return <Preview/>;
}
