/**
 * Private CONTENT rehearsal request boundary. Not mounted by any route.
 * A future host must verify its protected deployment and provide a reviewed
 * closed-registration auth service and authoritative membership read.
 */
const deny = (status = 404) => new Response(null, {
  status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});

function parseOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value ? value : null;
  } catch {
    return null;
  }
}

export function createContentPrivateRehearsalBoundary(config, dependencies) {
  const origin = parseOrigin(config.expectedOrigin);
  const deployment = typeof config.expectedDeploymentId === 'string' &&
    /^dpl_[a-zA-Z0-9]+$/.test(config.expectedDeploymentId) &&
    config.deploymentId === config.expectedDeploymentId;
  const enabled = config.target === 'preview' && config.enabled === true && origin !== null && deployment;

  function pathFor(request) {
    if (!enabled) return null;
    const url = new URL(request.url);
    if (url.origin !== origin || url.search || url.hash) return null;
    const sender = request.headers.get('origin');
    if (request.method === 'POST' ? sender !== origin : sender !== null && sender !== origin) return null;
    return url.pathname;
  }

  return {
    async auth(request) {
      const path = pathFor(request);
      if (!((['GET', 'POST'].includes(request.method) && path === '/api/auth/get-session') ||
        (request.method === 'POST' && ['/api/auth/sign-in/email', '/api/auth/sign-out'].includes(path))))
        return deny();
      try {
        const response = await dependencies.handleAuth(request);
        const headers = new Headers(response.headers);
        headers.set('cache-control', 'no-store');
        headers.set('x-content-type-options', 'nosniff');
        return new Response(response.body, { status: response.status, headers });
      } catch {
        return deny(503);
      }
    },
    async principal(request) {
      if (request.method !== 'GET' || pathFor(request) !== '/content/dev') return null;
      try {
        const user = await dependencies.readIdentity(request);
        if (!user || typeof user.id !== 'string' || !user.id || typeof user.email !== 'string' || !user.email)
          return null;
        // Check membership on every admission; a previously valid session is not a grant.
        const membership = await dependencies.readMembership(user.id);
        if (!membership || membership.active !== true || membership.authUserId !== user.id ||
          membership.email !== user.email || typeof membership.principalId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(membership.principalId))
          return null;
        return membership.principalId;
      } catch {
        return null;
      }
    },
  };
}
