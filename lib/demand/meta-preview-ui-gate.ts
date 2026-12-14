/** DEMAND-only operator test UI gate. Independent from Meta read feature switch. */
export const DEMAND_META_PREVIEW_BRANCH = "feat/demand-direct-meta-readonly-20261031";

export function isDemandMetaPreviewUiEnabled(
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  return env.VERCEL_ENV === "preview" &&
    env.VERCEL_GIT_COMMIT_REF === DEMAND_META_PREVIEW_BRANCH;
}

export function isDemandCreativeReusePreviewEnabled(
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  return isDemandMetaPreviewUiEnabled(env) &&
    env.BROS_DEMAND_CONTENT_CREATIVE_REVIEW === "enabled" &&
    env.BCI_CONTENT_DEMAND_REUSE === "enabled";
}

// Neon DEV already trusts this stable host for the gated DEMAND Preview.
const signInHost = "bros-commercial-intelligence-git-e0a70b-bolehejassolutions-8492.vercel.app";
export function demandMetaSignInRedirect(host: string | null, path: "/internal/demand-meta-test" | "/internal/demand" = "/internal/demand-meta-test"): string | null {
  return host === signInHost ? null : `https://${signInHost}${path}`;
}
