/** CONTENT DEV-only restricted database adapter factory.
 * This module does not connect automatically or expose routes.
 * Only a separately provisioned, dedicated restricted PostgreSQL login may be
 * supplied via distinct CONTENT_NEON_READER_DATABASE_URL and
 * CONTENT_NEON_WRITER_DATABASE_URL secrets.
 */
import 'server-only';
import {Pool} from 'pg';
import {createContentTransaction} from './neon-content-transaction.ts';
import {createContentWorkspaceReader} from './neon-content-workspace-reader.ts';
import {createContentWorkspaceIndexReader} from './neon-content-workspace-index.ts';
import {createContentCampaignDraftWriter} from './neon-content-campaign-draft-writer.ts';
import {createContentJobHistoryReader} from './neon-content-generation-job-history-reader.ts';

import {parseContentHostedDbConfig} from './neon-content-hosted-db-config.ts';

export function createRestrictedContentAdapters(role:'content_dev_reader_v2'|'content_dev_draft_writer_v2'){
 if(role!=='content_dev_reader_v2'&&role!=='content_dev_draft_writer_v2')throw new Error('Invalid CONTENT role');
 const raw=role==='content_dev_reader_v2'?process.env.CONTENT_NEON_READER_DATABASE_URL:process.env.CONTENT_NEON_WRITER_DATABASE_URL;
 const config=parseContentHostedDbConfig(raw,role,process.env);
 const pool=new Pool({...config,max:2,idleTimeoutMillis:10000,
  connectionTimeoutMillis:5000,allowExitOnIdle:true});
 const transaction=createContentTransaction(pool);
 return {
  role,
  readWorkspace:role==='content_dev_reader_v2'?createContentWorkspaceReader(transaction):null,
  listWorkspaces:role==='content_dev_reader_v2'?createContentWorkspaceIndexReader(transaction):null,
  listJobs:role==='content_dev_reader_v2'?createContentJobHistoryReader(transaction):null,
  createDraft:role==='content_dev_draft_writer_v2'?createContentCampaignDraftWriter(transaction):null,
  close:()=>pool.end()
 };
}
