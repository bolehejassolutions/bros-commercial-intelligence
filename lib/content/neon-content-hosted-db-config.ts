import {getContentOwnerReleaseDbHost,getContentOwnerReleaseOrigin} from './content-owner-release.ts';
/** Connection policy for this synthetic hosted CONTENT candidate, not a general
 * Neon validator and not used by the disposable PostgreSQL test adapters.
 */
export const CONTENT_HOSTED_DEV_DB_HOST =
 'ep-snowy-mud-bi38acsz.c-5.ap-southeast-1.aws.neon.tech';
const DATABASE = 'bros_intelligence_dev';
const ROLES = [
 'content_dev_reader_v2', 'content_dev_job_writer_v2', 'content_dev_draft_writer_v2',
] as const;
export type ContentHostedDbRole = typeof ROLES[number];

export function parseContentHostedDbConfig(raw: string | undefined, role: ContentHostedDbRole, env?:Readonly<Record<string,string|undefined>>) {
 try {
  if (!raw || !ROLES.includes(role)) throw new Error();
  const release=env&&getContentOwnerReleaseOrigin(env);
  const host=env?.VERCEL_ENV==='production'?(release?getContentOwnerReleaseDbHost(env):null):CONTENT_HOSTED_DEV_DB_HOST;
  if(!host)throw new Error();
  const url = new URL(raw);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      url.hostname !== host || (url.port && url.port !== '5432') ||
      url.pathname !== '/' + DATABASE || url.username !== role || !url.password ||
      !['?sslmode=require', '?sslmode=verify-full'].includes(url.search) || url.hash)
   throw new Error();
  // Do not pass the original URI or query parameters to pg. Always require
  // certificate and hostname verification independently of URI sslmode.
  return {
   host, port: 5432, database: DATABASE, user: role,
   password: decodeURIComponent(url.password),
   ssl: {rejectUnauthorized: true as const, servername: host},
  };
 } catch {
  throw new Error('Invalid isolated CONTENT database configuration');
 }
}
