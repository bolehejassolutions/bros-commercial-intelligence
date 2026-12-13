/**
 * Unmounted CONTENT identity-continuity rehearsal for the data-only migration.
 * Neither callback may use browser input. The first is a network-backed server
 * authentication check against the pinned issuer; the second is an authoritative,
 * restricted lookup with a consistent view of links and memberships. This module
 * never provisions or grants anything. Do not mount until independent review.
 */
const expectedIssuer = 'https://frdzdmpeokwubqwdzitn.supabase.co/auth/v1';
const uuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
export function createContentIdentityContinuityRehearsal(config, verifyWithIssuer, readBindingAndMembership) {
 const enabled = config?.mode === 'synthetic-rehearsal' && config.issuer === expectedIssuer &&
  typeof verifyWithIssuer === 'function' && typeof readBindingAndMembership === 'function';
 if (!enabled) return async () => null;
 return async (request) => {
  try {
   const evidence = await verifyWithIssuer(expectedIssuer, request);
   if (evidence?.issuer !== expectedIssuer || !uuid(evidence?.subject) ||
       evidence?.serverVerified !== true || evidence?.confirmed !== true ||
       evidence?.role !== 'authenticated' || evidence?.anonymous !== false) return null;
   const subject = evidence.subject;
   const result = await readBindingAndMembership({issuer:expectedIssuer,subject,product:'content'});
   if (!Array.isArray(result?.bindings) || result.bindings.length !== 1 ||
       !Array.isArray(result?.memberships) || result.memberships.length !== 1) return null;
   const [binding]=result.bindings,[membership]=result.memberships;
   if (!binding || !membership || binding.issuer!==expectedIssuer || binding.subject!==subject ||
       !uuid(binding.principalId) || !uuid(binding.tenantId) ||
       binding.approved!==true || binding.revokedAt!==null ||
       membership.product!=='content' || membership.principalId!==binding.principalId ||
       membership.tenantId!==binding.tenantId || membership.active!==true || membership.revokedAt!==null) return null;
   return Object.freeze({tenantId:binding.tenantId,principalId:binding.principalId,rehearsalOnly:true});
  } catch {
   return null;
  }
 };
}
