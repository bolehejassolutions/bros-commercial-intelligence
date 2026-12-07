/**
 * Identity reader for an isolated CONTENT rehearsal using an existing Supabase
 * account. Not mounted by any route. A Preview must separately verify its
 * deployment and perform an authoritative active Neon membership lookup.
 * getUser must be the server SSR client's network-backed call, never getSession.
 */
const expectedAuthOrigin = 'https://frdzdmpeokwubqwdzitn.supabase.co';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function createContentSupabaseRehearsalIdentity(config, createServerAuth) {
  const enabled = config?.enabled === true && (config.target === 'preview' || (config.target === 'production' && config.ownerRelease===true &&
    config.allowedEmail==='bolehejassolutions@gmail.com')) &&
    config.authOrigin === expectedAuthOrigin &&
    typeof config.allowedAuthId === 'string' && uuid.test(config.allowedAuthId) &&
    typeof config.allowedEmail === 'string' && emailPattern.test(config.allowedEmail) &&
    config.allowedEmail === config.allowedEmail.toLowerCase() &&
    typeof createServerAuth === 'function';
  if (!enabled) return async () => null;
  const authId = config.allowedAuthId;
  const email = config.allowedEmail;
  return async function readIdentity(request) {
    try {
      // The only permitted source is server-verified Supabase Auth. Never
      // consume a caller-supplied identity header, URL field or cookie claim.
      const auth = await createServerAuth(expectedAuthOrigin, request);
      const { data, error } = await auth.getUser();
      const user = data?.user;
      if (error || !user || user.id !== authId || user.email !== email ||
        user.role !== 'authenticated' || user.is_anonymous !== false ||
        typeof user.email_confirmed_at !== 'string') return null;
      const confirmed = Date.parse(user.email_confirmed_at);
      if (!Number.isFinite(confirmed) || confirmed <= 0 || confirmed > Date.now()) return null;
      return Object.freeze({ id: authId, email });
    } catch {
      return null;
    }
  };
}
