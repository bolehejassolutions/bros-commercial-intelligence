// Disposable rehearsal only. Never imported by the app or deployed.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { admin } from 'better-auth/plugins';

const origin = 'https://content-private-rehearsal.invalid';
const approvedEmail = 'content-rehearsal-operator@example.test';
const otherEmail = 'content-rehearsal-unbound@example.test';
const missing = () => new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });

async function fixture(t, { target = 'preview', enabled = true } = {}) {
  const store = { user: [], account: [], session: [], verification: [] };
  const auth = betterAuth({
    baseURL: origin,
    secret: randomBytes(48).toString('hex'),
    database: memoryAdapter(store),
    emailAndPassword: { enabled: true, disableSignUp: true },
    plugins: [admin()],
  });
  let open = true;
  let memberId = null;
  const dispose = () => {
    open = false;
    memberId = null;
    for (const rows of Object.values(store)) rows.length = 0;
  };
  t.after(dispose);
  const admits = (request) => {
    if (!open || target !== 'preview' || enabled !== true) return false;
    const u = new URL(request.url);
    if (u.origin !== origin || u.search) return false;
    const from = request.headers.get('origin');
    return request.method === 'POST' ? from === origin : !from || from === origin;
  };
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
    async route(request) {
      if (!admits(request)) return missing();
      const path = new URL(request.url).pathname;
      const allowed = (['GET', 'POST'].includes(request.method) && path === '/api/auth/get-session') ||
        (request.method === 'POST' && ['/api/auth/sign-in/email', '/api/auth/sign-out'].includes(path));
      return allowed ? auth.handler(request) : missing();
    },
    async principal(request) {
      if (request.method !== 'GET' || !admits(request) ||
        new URL(request.url).pathname !== '/content/dev') return null;
      const session = await auth.api.getSession({ headers: request.headers });
      return memberId && session?.user?.id === memberId && session.user.email === approvedEmail ? memberId : null;
    },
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
  assert.ok(await f.principal(access(ownerCookie)));
  assert.equal((await session(otherCookie)).user.email, otherEmail);
  assert.equal(await f.principal(access(otherCookie)), null);
  assert.equal(await f.principal(access('')), null);
  assert.equal((await f.route(request('/api/auth/sign-out', {}, { cookie: ownerCookie }))).status, 200);
  assert.equal(await session(ownerCookie), null);
  assert.equal(await f.principal(access(ownerCookie)), null);
  assert.equal(f.counts().session, 1);

  f.dispose();
  assert.deepEqual(f.counts(), { user: 0, account: 0, session: 0, verification: 0 });
  assert.equal(await f.principal(access(otherCookie)), null);
  assert.equal((await f.route(request('/api/auth/get-session', undefined, { cookie: otherCookie }))).status, 404);
});

test('rehearsal route defaults to no access outside enabled Preview', async t => {
  for (const config of [{ target: 'production' }, { target: 'preview', enabled: false }, { target: 'development' }]) {
    const f = await fixture(t, config);
    assert.equal((await f.route(request('/api/auth/get-session'))).status, 404);
    assert.equal(await f.principal(request('/content/dev')), null);
    assert.equal(f.counts().session, 0);
  }
});
