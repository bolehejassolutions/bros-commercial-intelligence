import {contentAuthOrigin} from './content-auth-client.ts';
import {createContentSupabaseRehearsalIdentity} from './content-supabase-rehearsal-identity.mjs';

export function contentAuthIdentity(env:NodeJS.ProcessEnv,serverAuth:Parameters<typeof createContentSupabaseRehearsalIdentity>[1]){
 return createContentSupabaseRehearsalIdentity({
  enabled:true,target:env.VERCEL_ENV,authOrigin:contentAuthOrigin,
  allowedAuthId:env.CONTENT_PRIVATE_SUPABASE_AUTH_ID,
  allowedEmail:env.CONTENT_PRIVATE_SUPABASE_EMAIL,
 },serverAuth);
}
