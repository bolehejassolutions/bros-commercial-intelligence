import {getContentOwnerReleaseDbHost} from './content-owner-release.ts';
/** One exact hosted CONTENT DEV login; a URI cannot weaken TLS validation. */
export function parseContentHostedPlanConnection(env:Readonly<Record<string,string|undefined>>){
 const host=env.VERCEL_ENV==='production'?getContentOwnerReleaseDbHost(env):'ep-snowy-mud-bi38acsz.c-5.ap-southeast-1.aws.neon.tech';
 const user='content_dev_job_plan_worker_v1';
 const database='bros_intelligence_dev';
 const raw=env.CONTENT_HOSTED_DEV_PLAN_DATABASE_URL;
 const db=raw&&URL.canParse(raw)?new URL(raw):null;
 if(env.CONTENT_HOSTED_DEV_WORKER_ENABLED!=='true'||!host||
   !db||db.protocol!=='postgresql:'||db.hostname!==host||(db.port&&db.port!=='5432')||
   db.username!==user||!db.password||db.pathname!=='/'+database||
   !['?sslmode=require','?sslmode=verify-full'].includes(db.search)||db.hash)
  throw new Error('Expected an enabled hosted DEV worker and its direct, restricted TLS login.');
 return {host,port:5432,database,user,password:decodeURIComponent(db.password),
  ssl:{rejectUnauthorized:true,servername:host},max:1,connectionTimeoutMillis:5000};
}
