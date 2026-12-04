export const operatorEmail = "rasymokh@gmail.com" as const;
export const authBase = "https://ep-fancy-queen-b30g0cjn.neonauth.c-4.ap-southeast-1.aws.neon.tech/bros_intelligence_dev/auth";

type Environment = Readonly<Record<string,string|undefined>>;

export function standaloneReadEnabled(env: Environment, host: string | null): boolean {
  const expected = env.DEMAND_STANDALONE_HOST;
  return env.VERCEL_ENV === "preview" &&
    env.DEMAND_STANDALONE_READS === "enabled" &&
    !!expected && !!host && host === expected &&
    /^bros-demand(?:-[a-z0-9-]+)?\.vercel\.app$/.test(expected) &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(env.BROS_DEMAND_META_TENANT_ID ?? "") &&
    /^v[1-9]\d?\.\d+$/.test(env.BROS_DEMAND_META_API_VERSION ?? "") &&
    !!env.BCI_NEON_DEV_MEMBERSHIP_DATABASE_URL &&
    /^[!-~]{20,4096}$/.test(env.BROS_DEMAND_META_ADS_READ_TOKEN ?? "");
}
