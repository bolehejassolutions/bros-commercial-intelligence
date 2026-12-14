import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Explicitly local disposable PostgreSQL WASM. No environment URLs or network calls.
const modulePath=process.env.PGLITE_QA_MODULE;
if(!modulePath?.startsWith('file:'))throw Error('Point PGLITE_QA_MODULE at a local PGlite install.');
const { PGlite }=await import(modulePath);
const db = new PGlite();
const sql=await readFile(new URL('../docs/DEMAND_DEV_ONE_PLAN_JOURNAL_REVIEW_ONLY.sql',import.meta.url),'utf8');
const tenant='11111111-1111-4111-8111-111111111111';
const principal='22222222-2222-4222-8222-222222222222';
const alternate='33333333-3333-4333-8333-333333333333';
const sha='a'.repeat(64);
let checks=0;
const pass=()=>checks++;
const reject=async (work,pattern)=>{await assert.rejects(work,pattern);pass();};
try{
  await db.exec(`CREATE SCHEMA bci_dev;
    CREATE TABLE bci_dev.tenant_memberships(tenant_id uuid,principal_id uuid,product text,active boolean,revoked_at timestamptz);
    CREATE TABLE bci_dev.demand_meta_pilot_events(id uuid DEFAULT gen_random_uuid(), tenant_id uuid,principal_id uuid,
    product text,policy_key text,step text,kind text,result jsonb,
    CONSTRAINT demand_meta_paused_namespace_steps CHECK (kind IN ('intent','confirmed','revoked')),
    UNIQUE(tenant_id,product,policy_key,step,kind));
    ALTER TABLE bci_dev.tenant_memberships ENABLE ROW LEVEL SECURITY;
    ALTER TABLE bci_dev.tenant_memberships FORCE ROW LEVEL SECURITY;
    ALTER TABLE bci_dev.demand_meta_pilot_events ENABLE ROW LEVEL SECURITY;
    ALTER TABLE bci_dev.demand_meta_pilot_events FORCE ROW LEVEL SECURITY;
    CREATE TABLE bci_dev.other_private_rows(secret text);
    INSERT INTO bci_dev.tenant_memberships VALUES ('${tenant}','${principal}','demand',true,NULL),
      ('${tenant}','${alternate}','demand',true,NULL);
    INSERT INTO bci_dev.demand_meta_pilot_events(tenant_id,principal_id,product,policy_key,step,kind,result)
    VALUES ('${tenant}','${principal}','demand','legacy','campaign','intent','{}');`);
  await reject(()=>db.exec(sql),/Reviewed Neon DEV schema required/);
  const localDB=(await db.query('SELECT current_database() db')).rows[0].db;
  assert.match(localDB,/^[a-z][a-z_]+$/);
  const local=sql.replace("current_database() <> 'bros_intelligence_dev'",`current_database() <> '${localDB}'`);
  assert.notEqual(local,sql);
  await reject(()=>db.exec(local),/Exact scope and UTC expiry required/);
  const expires=(await db.query(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC' + interval '1 hour','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS expire`)).rows[0].expire;
  await db.query("SELECT set_config('demand_operator.tenant_id',$1,false),set_config('demand_operator.principal_id',$2,false),set_config('demand_operator.plan_sha256',$3,false),set_config('demand_operator.append_until',$4,false)",[tenant,principal,sha,expires]);
  await db.exec(local);
  const posture=(await db.query("SELECT rolcanlogin, rolsuper, rolbypassrls FROM pg_roles WHERE rolname='bros_demand_paused_plan_writer'")).rows[0];
  assert.deepEqual(posture,{rolcanlogin:false,rolsuper:false,rolbypassrls:false});pass();
  await db.exec('SET ROLE bros_demand_paused_plan_writer');
  const count=async()=>Number((await db.query('SELECT count(*) n FROM bci_dev.demand_meta_pilot_events')).rows[0].n);
  const scope=(t,p,x)=>db.query("SELECT set_config('bci.tenant_id',$1,false),set_config('bci.principal_id',$2,false),set_config('bci.product',$3,false)",[t,p,x]);
  const insert=(params={})=>db.query("INSERT INTO bci_dev.demand_meta_pilot_events(tenant_id,principal_id,product,policy_key,step,kind,result) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)",[
    params.t??tenant,params.p??principal,params.product??'demand',params.key??'bros-demand-paused-v1:'+sha,params.step??'campaign',params.kind??'intent',params.result??'{}']);
  await reject(()=>insert(),/row-level security/);
  await scope(tenant,principal,'demand');
  assert.equal(await count(),0);pass();
  await insert();await insert({kind:'confirmed',result:'{"id":"12345678"}'});
  assert.equal(await count(),2);pass();
  await reject(()=>insert(),/duplicate key/);
  for(const params of [{key:'legacy'},{key:'bros-demand-paused-v1:'+'b'.repeat(64)},{p:alternate},{product:'content'},
    {step:'activate_campaign'},{kind:'revoked'},{kind:'confirmed',step:'adset',result:'{"id":12345678}'},
    {kind:'confirmed',step:'adset',result:'{"id":"12345678","status":"ACTIVE"}'}]){
    await reject(()=>insert(params),/row-level security/);
  }
  for(const settings of [[tenant,alternate,'demand'],[alternate,principal,'demand'],[tenant,principal,'content']]){
    await scope(...settings);assert.equal(await count(),0);pass();
    await reject(()=>insert({step:'adset'}),/row-level security/);
  }
  await scope(tenant,principal,'demand');
  for(const q of ['UPDATE bci_dev.demand_meta_pilot_events SET kind=kind','DELETE FROM bci_dev.demand_meta_pilot_events',
    'SELECT * FROM bci_dev.other_private_rows','UPDATE bci_dev.tenant_memberships SET active=false']){
    await reject(()=>db.query(q),/permission denied/);
  }
  await db.exec('RESET ROLE');
  await db.query("UPDATE bci_dev.tenant_memberships SET active=false WHERE principal_id=$1",[principal]);
  await db.exec('SET ROLE bros_demand_paused_plan_writer');
  assert.equal(await count(),0);pass();
  await reject(()=>insert({step:'adset'}),/row-level security/);
  console.log(`${checks} isolated PostgreSQL journal assertions passed`);
}finally{await db.close();}
