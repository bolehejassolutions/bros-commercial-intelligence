/** One exact hosted CONTENT DEV login; a URI cannot weaken TLS validation. */
export function parseContentHostedPlanConnection(env:Readonly<Record<string,string|undefined>>){
 const host='ep-snowy-mud-bi38acsz.c-5.ap-southeast-1.aws.neon.tech';
 const user='content_dev_job_plan_worker_v1';
 const database='bros_intelligence_dev';
 const raw=env.CONTENT_HOSTED_DEV_PLAN_DATABASE_URL;
 const db=raw&&URL.canParse(raw)?new URL(raw):null;
 if(env.CONTENT_HOSTED_DEV_WORKER_ENABLED!=='true'||env.VERCEL_ENV==='production'||
   !db||db.protocol!=='postgresql:'||db.hostname!==host||(db.port&&db.port!=='5432')||
   db.username!==user||!db.password||db.pathname!=='/'+database||
   !['?sslmode=require','?sslmode=verify-full'].includes(db.search)||db.hash)
  throw new Error('Expected an enabled hosted DEV worker and its direct, restricted TLS login.');
 return {host,port:5432,database,user,password:decodeURIComponent(db.password),
  ssl:{rejectUnauthorized:true,servername:host},max:1,connectionTimeoutMillis:5000};
}
