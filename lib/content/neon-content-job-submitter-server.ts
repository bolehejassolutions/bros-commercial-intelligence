import 'server-only';
import {Pool} from 'pg';
import {createPooledContentJobSubmitter} from './neon-content-generation-job-atomic-submission.ts';
import {parseContentHostedDbConfig} from './neon-content-hosted-db-config.ts';

export function createContentJobSubmitter(onlyTenant?:string) {
 const config = parseContentHostedDbConfig(process.env.CONTENT_NEON_JOB_WRITER_DATABASE_URL, 'content_dev_job_writer_v2',process.env);
 const pool = new Pool({...config, max:1, connectionTimeoutMillis:5000, idleTimeoutMillis:10000});
 return {submit:createPooledContentJobSubmitter(pool,onlyTenant), close:() => pool.end()};
}
