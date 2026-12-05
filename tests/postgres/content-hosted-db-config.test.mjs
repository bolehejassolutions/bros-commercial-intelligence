import assert from 'node:assert/strict';
import test from 'node:test';
import {CONTENT_HOSTED_DEV_DB_HOST as host, parseContentHostedDbConfig as parse} from '../../lib/content/neon-content-hosted-db-config.ts';

const reader = 'content_dev_reader_v2';
const writer = 'content_dev_job_writer_v2';
const draft = 'content_dev_draft_writer_v2';
const db = 'bros_intelligence_dev';
const connection = (role=reader, hostname=host, tail='?sslmode=require', port='') =>
 `postgresql://${role}:synthetic%20only@${hostname}${port}/${db}${tail}`;
for (const role of [reader, writer, draft]) {
 test(`isolated direct config for ${role} uses strict certificate and hostname checks`, () => {
  assert.deepEqual(parse(connection(role,host,'?sslmode=verify-full',':5432'),role),
   {host,port:5432,database:db,user:role,password:'synthetic only',
    ssl:{rejectUnauthorized:true,servername:host}});
 });
 test(`rejects cross-environment and mismatched login before a pool for ${role}`, () => {
  for (const other of [
   connection(role,'ep-other-dev.c-5.ap-southeast-1.aws.neon.tech'),
   connection(role,host.replace('.', '-pooler.')),
   connection(role,`${host}.invalid.example`),
   connection(role,host,'?sslmode=require',':5433'),
   connection(role).replace('/'+db,'/postgres'),
   connection(role===reader ? writer : reader),
   connection('postgres'),
  ]) assert.throws(() => parse(other,role), {message:'Invalid isolated CONTENT database configuration'});
 });
}
test('refuses ambiguous, weaker or passwordless configuration without exposing input', () => {
 for (const invalid of [
  undefined, 'not a URL containing synthetic-secret', connection(reader,host,''),
  connection(reader,host,'?sslmode=prefer'),
  connection(reader,host,'?sslmode=disable'),
  connection(reader,host,'?sslmode=require&sslmode=disable'),
  connection(reader,host,'?sslmode=require&options=unexpected'),
  connection(reader,host,'?sslmode=require#fragment'),
  connection().replace('postgresql:', 'https:'),
  connection().replace('synthetic%20only', '%ZZ'),
  connection().replace(':synthetic%20only', ''),
 ]) assert.throws(() => parse(invalid,reader),{message:'Invalid isolated CONTENT database configuration'});
});
test('rejects role names outside the app role allowlist even at the pinned target', () => {
 assert.throws(() => parse(connection('postgres'),'postgres'),{message:'Invalid isolated CONTENT database configuration'});
});
