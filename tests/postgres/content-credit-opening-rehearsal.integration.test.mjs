import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import pg from 'pg';

test('exact CONTENT ledger: source history stays separate and opening balance is applied only once', async ()=>{
 const raw=process.env.ADMIN_DATABASE_URL;
 const target=raw && URL.canParse(raw) ? new URL(raw) : null;
 assert.ok(process.env.CI==='true' && process.env.CONTENT_PG_INTEGRATION_CI==='disposable_only' &&
  target?.protocol==='postgresql:' && target.hostname==='127.0.0.1' && target.port==='5432' &&
  target.pathname==='/bros_intelligence_dev' && target.username==='postgres' && target.password &&
  !target.search && !target.hash,'Refusing anything other than the disposable CI database');
 const pool=new pg.Pool({connectionString:raw,max:1});
 const db=await pool.connect();
 try {
  const check=await db.query("select current_database() as db, inet_server_addr() is not null as tcp");
  assert.deepEqual(check.rows,[{db:'bros_intelligence_dev',tcp:true}]);
  await db.query('begin');
  const baseline=await readFile(new URL('../../migrations/content_dev/20261107_content_v361_parity.sql',import.meta.url),'utf8');
  // The main integration suite has a deliberately small credit_ledger stub.
  // Load the versioned parity DDL into a transaction-local alternate schema instead
  // of altering that stub or any source table. DDL and fixtures are rolled back.
  await db.query(baseline.replaceAll('content_dev','content_credit_rehearsal'));
  await db.query(`
   CREATE TEMP TABLE opening_evidence(
    source_owner uuid PRIMARY KEY, tenant uuid NOT NULL, principal uuid NOT NULL,
    frozen_balance integer NOT NULL CHECK(frozen_balance >= 0),
    verified_by_review boolean NOT NULL CHECK(verified_by_review)
   ) ON COMMIT DROP;
   CREATE TEMP TABLE historical_events(
    event_id uuid PRIMARY KEY, source_owner uuid NOT NULL REFERENCES opening_evidence(source_owner), amount integer NOT NULL
   ) ON COMMIT DROP;
   INSERT INTO opening_evidence VALUES
    ('71000000-0000-4000-8000-000000000001','72000000-0000-4000-8000-000000000001','73000000-0000-4000-8000-000000000001',7,true),
    ('71000000-0000-4000-8000-000000000002','72000000-0000-4000-8000-000000000002','73000000-0000-4000-8000-000000000002',0,true);
   INSERT INTO historical_events VALUES
    ('74000000-0000-4000-8000-000000000001','71000000-0000-4000-8000-000000000001',2),
    ('74000000-0000-4000-8000-000000000002','71000000-0000-4000-8000-000000000001',0);
  `);
  const q=`
   INSERT INTO content_credit_rehearsal.credit_ledger(tenant_id,owner_principal_id,source,source_reference,delta,verified_at)
   SELECT tenant,principal,'manual_reconciliation','synthetic-opening:v1:'||source_owner,frozen_balance,
     '2026-12-07T00:00:00Z'::timestamptz
   FROM opening_evidence WHERE verified_by_review AND frozen_balance>0
   ON CONFLICT (source,source_reference) DO NOTHING
  `;
  const proofs = async () => (await db.query(`
   SELECT count(*)::int AS mismatches FROM opening_evidence e
   LEFT JOIN content_credit_rehearsal.credit_ledger l
    ON l.source='manual_reconciliation' AND l.source_reference='synthetic-opening:v1:'||e.source_owner
   WHERE coalesce(l.delta,0)<>e.frozen_balance OR
    (l.id IS NOT NULL AND (l.owner_principal_id<>e.principal OR l.tenant_id<>e.tenant))
  `)).rows[0].mismatches;
  assert.equal((await db.query(q)).rowCount,1);
  assert.equal((await db.query(q)).rowCount,0);
  assert.equal(await proofs(),0);
  const totals=await db.query(`
   SELECT (SELECT count(*)::int FROM content_credit_rehearsal.credit_ledger) AS openings,
          (SELECT sum(delta)::int FROM content_credit_rehearsal.credit_ledger) AS spendable_example,
          (SELECT sum(amount)::int FROM historical_events) AS archived_activity,
          (SELECT count(*)::int FROM content_credit_rehearsal.generation_jobs) AS replayed_jobs
  `);
  assert.deepEqual(totals.rows,[{openings:1,spendable_example:7,archived_activity:2,replayed_jobs:0}]);
  // A changed snapshot vs. an existing opening cannot silently become a new grant.
  await db.query('update opening_evidence set frozen_balance=8 where frozen_balance=7');
  assert.equal((await db.query(q)).rowCount,0);
  assert.equal(await proofs(),1);
 } finally {
  try{await db.query('rollback');}finally{db.release();await pool.end();}
 }
});
