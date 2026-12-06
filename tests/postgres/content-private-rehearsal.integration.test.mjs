// Disposable rehearsal only. Never imported by the app or deployed.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { admin } from 'better-auth/plugins';
import { getMigrations } from 'better-auth/db/migration';
import { createContentPrivateRehearsalBoundary } from '../../lib/content/content-private-rehearsal-boundary.mjs';

const origin = 'https://content-private-rehearsal.invalid';
const approvedEmail = 'content-rehearsal-operator@example.test';
const otherEmail = 'content-rehearsal-unbound@example.test';
const deploymentId = 'dpl_ContentSyntheticRehearsal';
const syntheticPrincipal = '5e78916a-f47b-444e-b565-ef8c8e9d276f';

async function fixture(t, config = {}) {
  const store = { user: [], account: [], session: [], verification: [] };
  const auth = betterAuth({
    baseURL: origin,
    secret: randomBytes(48).toString('hex'),
    database: memoryAdapter(store),
    emailAndPassword: { enabled: true, disableSignUp: true },
    plugins: [admin()],
  });
  let active = true;
  let memberId = null;
  let membershipUnavailable = false;
  const dispose = () => {
    active = false;
    memberId = null;
    for (const rows of Object.values(store)) rows.length = 0;
  };
  t.after(dispose);
  const boundary = createContentPrivateRehearsalBoundary(
    { target: 'preview', enabled: true, expectedOrigin: origin, expectedDeploymentId: deploymentId, deploymentId, ...config },
    {
      handleAuth: request => auth.handler(request),
      readIdentity: async request => (await auth.api.getSession({ headers: request.headers }))?.user ?? null,
      readMembership: async id => {
        if (membershipUnavailable) throw Error('Synthetic membership lookup unavailable');
        return id === memberId ? { active, authUserId: id, email: approvedEmail, principalId: syntheticPrincipal } : null;
      },
    },
  );
  return {
    counts: () => Object.fromEntries(Object.entries(store).map(([key, rows]) => [key, rows.length])),
    dispose,
    async seed() {
      const password = randomBytes(24).toString('hex');
      const { user } = await auth.api.createUser({ body: { name: 'Synthetic CONTENT operator', email: approvedEmail, password, role: 'user' } });
      memberId = user.id;
      await auth.api.createUser({ body: { name: 'Synthetic unbound account', email: otherEmail, password, role: 'user' } });
      return password;
    },
    direct: (request) => auth.handler(request),
    route: boundary.auth,
    principal: boundary.principal,
    revoke: () => { active = false; },
    setMembershipUnavailable: unavailable => { membershipUnavailable = unavailable; },
  };
}

function request(path, data, { cookie, host = origin, from = origin } = {}) {
  return new Request(host + path, {
    method: data ? 'POST' : 'GET',
    headers: { origin: from, ...(data ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
}

async function signIn(f, email, password) {
  const r = await f.route(request('/api/auth/sign-in/email', { email, password }));
  assert.equal(r.status, 200);
  const setCookies = r.headers.getSetCookie();
  assert.ok(setCookies.length);
  assert.ok(setCookies.every(v => /;\s*HttpOnly\b/i.test(v) && /;\s*Secure\b/i.test(v) && !/;\s*Domain=/i.test(v)));
  return setCookies.map(v => v.split(';')[0]).join('; ');
}

test('rehearsal denies registration before enrollment and rejects untrusted provider paths', async t => {
  const f = await fixture(t);
  const data = { name: 'Synthetic denied', email: 'denied@example.test', password: randomBytes(24).toString('hex') };
  const directRegistration = await f.direct(request('/api/auth/sign-up/email', data));
  assert.equal(directRegistration.ok, false);
  assert.equal((await directRegistration.json()).code, 'EMAIL_PASSWORD_SIGN_UP_DISABLED');
  assert.equal((await f.route(request('/api/auth/sign-up/email', data))).status, 404);
  assert.equal((await f.route(request('/api/auth/admin/create-user', data))).status, 404);
  assert.equal((await f.route(request('/api/auth/sign-in/email', data, { from: 'https://unrelated.invalid' }))).status, 404);
  assert.equal((await f.route(request('/api/auth/get-session', undefined, { host: 'https://unrelated.invalid' }))).status, 404);
  assert.deepEqual(f.counts(), { user: 0, account: 0, session: 0, verification: 0 });
});

test('rehearsal admits only the bound identity and revokes sessions on sign-out and teardown', async t => {
  const f = await fixture(t);
  const password = await f.seed();
  const ownerCookie = await signIn(f, approvedEmail, password);
  const otherCookie = await signIn(f, otherEmail, password);
  const access = cookie => request('/content/dev', undefined, { cookie });
  const session = async cookie => (await f.route(request('/api/auth/get-session', undefined, { cookie }))).json();
  assert.equal((await session(ownerCookie)).user.email, approvedEmail);
  assert.equal(await f.principal(access(ownerCookie)), syntheticPrincipal);
  f.setMembershipUnavailable(true);
  assert.equal(await f.principal(access(ownerCookie)), null);
  f.setMembershipUnavailable(false);
  assert.equal(await f.principal(access(ownerCookie)), syntheticPrincipal);
  assert.equal((await session(otherCookie)).user.email, otherEmail);
  assert.equal(await f.principal(access(otherCookie)), null);
  assert.equal(await f.principal(access('')), null);
  assert.equal((await f.route(request('/api/auth/sign-out', {}, { cookie: ownerCookie }))).status, 200);
  assert.equal(await session(ownerCookie), null);
  assert.equal(await f.principal(access(ownerCookie)), null);
  assert.equal(f.counts().session, 1);
  const newCookie = await signIn(f, approvedEmail, password);
  assert.equal(await f.principal(access(newCookie)), syntheticPrincipal);
  f.revoke();
  assert.equal((await session(newCookie)).user.email, approvedEmail);
  assert.equal(await f.principal(access(newCookie)), null);

  f.dispose();
  assert.deepEqual(f.counts(), { user: 0, account: 0, session: 0, verification: 0 });
  assert.equal(await f.principal(access(otherCookie)), null);
  assert.equal(await session(otherCookie), null);
});

test('rehearsal route defaults to no access outside enabled Preview', async t => {
  for (const config of [{ target: 'production' }, { target: 'preview', enabled: false }, { target: 'development' }, { deploymentId: 'dpl_Wrong' },
    { deploymentId: undefined }, { expectedOrigin: origin + '/' }, { expectedOrigin: 'http://insecure.invalid' }]) {
    const f = await fixture(t, config);
    assert.equal((await f.route(request('/api/auth/get-session'))).status, 404);
    assert.equal(await f.principal(request('/content/dev')), null);
    assert.equal(f.counts().session, 0);
  }
});

test('disk-backed rehearsal preserves sessions across fresh adapters and revokes them across instances', async t => {
  // Always use a new, process-owned scratch file. Do not consume any runtime
  // database configuration, network endpoint, hosted identity or secret.
  const dir = await mkdtemp(join(tmpdir(), 'content-private-rehearsal-'));
  const filename = join(dir, 'synthetic-auth.sqlite');
  const secret = randomBytes(48).toString('hex');
  const open = new Set();
  const close = database => {
    database.close();
    open.delete(database);
  };
  t.after(async () => {
    for (const database of open) close(database);
    await rm(dir, { recursive: true, force: true });
  });
  const instance = async ({ initialize = false } = {}) => {
    const database = new DatabaseSync(filename);
    open.add(database);
    const options = {
      baseURL: origin,
      secret,
      database,
      emailAndPassword: { enabled: true, disableSignUp: true },
      // Revocation must never depend on a cached client session.
      session: { cookieCache: { enabled: false } },
      plugins: [admin()],
    };
    if (initialize) {
      await (await getMigrations(options)).runMigrations();
      database.exec('CREATE TABLE rehearsal_membership (auth_user_id TEXT PRIMARY KEY, email TEXT NOT NULL, principal_id TEXT NOT NULL, active INTEGER NOT NULL CHECK (active IN (0, 1))) STRICT');
    }
    const auth = betterAuth(options);
    const boundary = createContentPrivateRehearsalBoundary({
      target: 'preview', enabled: true, expectedOrigin: origin, expectedDeploymentId: deploymentId, deploymentId,
    }, {
      handleAuth: req => auth.handler(req),
      readIdentity: async req => (await auth.api.getSession({ headers: req.headers }))?.user ?? null,
      readMembership: async id => {
        const row = database.prepare('SELECT auth_user_id, email, principal_id, active FROM rehearsal_membership WHERE auth_user_id = ?').get(id);
        return row && { active: row.active === 1, authUserId: row.auth_user_id, email: row.email, principalId: row.principal_id };
      },
    });
    return { database, auth, route: boundary.auth, principal: boundary.principal };
  };
  const first = await instance({ initialize: true });
  const password = randomBytes(24).toString('hex');
  const signup = await first.auth.handler(request('/api/auth/sign-up/email', { name: 'Synthetic Operator', email: approvedEmail, password }));
  assert.equal((await signup.json()).code, 'EMAIL_PASSWORD_SIGN_UP_DISABLED');
  assert.equal(first.database.prepare('SELECT COUNT(*) AS n FROM "user"').get().n, 0);
  const { user } = await first.auth.api.createUser({ body: { name: 'Synthetic Operator', email: approvedEmail, password, role: 'user' } });
  first.database.prepare('INSERT INTO rehearsal_membership VALUES (?, ?, ?, 1)').run(user.id, approvedEmail, syntheticPrincipal);
  const cookie = await signIn(first, approvedEmail, password);
  const admission = request('/content/dev', undefined, { cookie });
  const readSession = request('/api/auth/get-session', undefined, { cookie });
  assert.equal(await first.principal(admission), syntheticPrincipal);
  close(first.database);

  const restarted = await instance();
  assert.equal(await restarted.principal(admission), syntheticPrincipal);
  const peer = await instance();
  peer.database.prepare('UPDATE rehearsal_membership SET active = 0 WHERE auth_user_id = ?').run(user.id);
  assert.equal((await (await restarted.route(readSession)).json()).user.id, user.id);
  assert.equal(await restarted.principal(admission), null, 'membership revoked on peer must be seen despite valid cookie');
  assert.equal((await peer.route(request('/api/auth/sign-out', {}, { cookie }))).status, 200);
  assert.equal(await (await restarted.route(readSession)).json(), null, 'sign-out on peer invalidates the persisted token');
  const tokenAtTeardown = await signIn(peer, approvedEmail, password);
  const teardownRequest = request('/api/auth/get-session', undefined, { cookie: tokenAtTeardown });
  assert.equal((await (await peer.route(teardownRequest)).json()).user.id, user.id);
  close(peer.database);
  close(restarted.database);
  await rm(filename);
  await assert.rejects(stat(filename), { code: 'ENOENT' });
  const empty = await instance({ initialize: true });
  assert.equal(await (await empty.route(teardownRequest)).json(), null, 'discarding the synthetic store invalidates an active token');
  assert.equal(empty.database.prepare('SELECT COUNT(*) AS n FROM "user"').get().n, 0);
  assert.equal(empty.database.prepare('SELECT COUNT(*) AS n FROM rehearsal_membership').get().n, 0);
});
