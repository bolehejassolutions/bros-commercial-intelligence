import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createReviewScopedDurableJournal } from '../lib/demand/review-scoped-durable-journal.ts';

const modulePath=process.env.PGLITE_QA_MODULE;
if(!modulePath?.startsWith('file:'))throw Error('Point PGLITE_QA_MODULE at a local PGlite install.');
const { PGlite }=await import(modulePath);
const base=resolve(tmpdir());
const dir=await mkdtemp(join(base,'bros-demand-journal-restart-'));
const scope={tenantId:'11111111-1111-4111-8111-111111111111',principalId:'22222222-2222-4222-8222-222222222222'};
const plan='a'.repeat(64), role='bros_demand_paused_plan_writer', database='bros_intelligence_dev';
const sql=await readFile(new URL('../docs/DEMAND_DEV_ONE_PLAN_JOURNAL_REVIEW_ONLY.sql',import.meta.url),'utf8');
let db, checks=0, providerSends=0, providerReads=0;
const done=()=>checks++;
try {
  db=new PGlite(dir);
  await db.exec('CREATE DATABASE bros_intelligence_dev');
  await db.close();
  db=new PGlite(dir,{database});
  await db.exec(`CREATE SCHEMA bci_dev;
    CREATE TABLE bci_dev.tenant_memberships(tenant_id uuid,principal_id uuid,product text,active boolean,revoked_at timestamptz);
    CREATE TABLE bci_dev.demand_meta_pilot_events(id uuid DEFAULT gen_random_uuid(),created_at timestamptz NOT NULL DEFAULT now(),
      tenant_id uuid,principal_id uuid,product text,policy_key text,step text,kind text,result jsonb,
      CONSTRAINT demand_meta_paused_namespace_steps CHECK(kind IN ('intent','confirmed','revoked')),
      UNIQUE(tenant_id,product,policy_key,step,kind));
    ALTER TABLE bci_dev.tenant_memberships ENABLE ROW LEVEL SECURITY;
    ALTER TABLE bci_dev.tenant_memberships FORCE ROW LEVEL SECURITY;
    ALTER TABLE bci_dev.demand_meta_pilot_events ENABLE ROW LEVEL SECURITY;
    ALTER TABLE bci_dev.demand_meta_pilot_events FORCE ROW LEVEL SECURITY;
    INSERT INTO bci_dev.tenant_memberships VALUES ('${scope.tenantId}','${scope.principalId}','demand',true,NULL);`);
  const expiry=new Date(Math.floor((Date.now()+3600000)/1000)*1000).toISOString();
  await db.query("SELECT set_config('demand_operator.tenant_id',$1,false),set_config('demand_operator.principal_id',$2,false),set_config('demand_operator.plan_sha256',$3,false),set_config('demand_operator.append_until',$4,false)",
    [scope.tenantId,scope.principalId,plan,expiry.replace('.000Z','Z')]);
  await db.exec(sql);
  assert.equal((await db.query('SELECT rolcanlogin FROM pg_roles WHERE rolname=$1',[role])).rows[0].rolcanlogin,false);done();
  // Exercise the handoff locally using synthetic data and no password/remote roles.
  await db.exec('ALTER ROLE bros_demand_paused_plan_writer LOGIN; SET SESSION AUTHORIZATION bros_demand_paused_plan_writer');
  const tx=(work)=>db.transaction(t=>work((q,p)=>t.query(q,Array.from(p))));
  const grant={...scope,planSha256:plan,appendUntil:expiry};
  const make=()=>createReviewScopedDurableJournal(tx,scope,plan,grant);
  const first=make();
  assert.deepEqual(await first.recoveryState(),{confirmed:{},pending:[]});done();
  const result=async id=>{providerSends++;return {id};};
  await first.perform('campaign',()=>result('12345601'));
  await first.perform('adset',()=>result('12345602'));
  await assert.rejects(()=>first.perform('creative_a',async()=>{
    providerSends++;throw Error('Synthetic disconnect after provider received request');
  }),/META_WRITE_MAY_HAVE_COMMITTED_RECONCILE_REQUIRED/);done();

  // Close the database completely, reopen from disk and create a fresh ledger.
  await db.close();
  db=new PGlite(dir,{database});
  await db.exec('SET SESSION AUTHORIZATION bros_demand_paused_plan_writer');
  const restarted=make();
  assert.deepEqual(await restarted.recoveryState(),{confirmed:{campaign:{id:'12345601'},adset:{id:'12345602'}},pending:['creative_a']});done();
  await assert.rejects(()=>restarted.snapshot(),/RECONCILE_REQUIRED/);done();
  await assert.rejects(()=>restarted.perform('creative_a',()=>result('12345699')),/RECONCILE_REQUIRED/);done();
  assert.equal(providerSends,3);done();
  await assert.rejects(()=>restarted.confirmRecovered('creative_a','12345603',async()=>{providerReads++;throw Error('unmatched readback');}),/unmatched readback/);done();
  await restarted.confirmRecovered('creative_a','12345603',async()=>{providerReads++;});
  assert.deepEqual(await restarted.perform('creative_a',()=>result('12345699')),{id:'12345603'});done();
  assert.equal(providerSends,3);assert.equal(providerReads,2);done();
  await restarted.perform('ad_a',()=>result('12345604'));
  assert.equal(Object.keys(await restarted.snapshot()).length,4);done();
  const expired=createReviewScopedDurableJournal(tx,scope,plan,grant,()=>Date.parse(expiry));
  assert.equal(Object.keys(await expired.snapshot()).length,4);done();
  await assert.rejects(()=>expired.perform('ad_a',()=>result('12345699')),/DURABLE_JOURNAL_APPEND_NOT_AUTHORIZED/);done();
  assert.throws(()=>createReviewScopedDurableJournal(tx,scope,'b'.repeat(64),grant),/EXACT_DURABLE_PLAN_REQUIRED/);done();
  await assert.rejects(()=>restarted.perform('activate_campaign',()=>result('12345699')),/DURABLE_JOURNAL_STEP_INVALID/);done();
  assert.equal(providerSends,4);done();
  console.log(`${checks} database restart assertions passed; 4 synthetic submits, 0 duplicate submits, 2 synthetic readbacks`);
} finally {
  if(db&&!db.closed)await db.close();
  if(dirname(dir)!==base)throw Error('Unexpected disposable database path');
  await rm(dir,{recursive:true,force:true});
}
