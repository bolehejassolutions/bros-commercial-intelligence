import { resolveReadScope } from "./config.ts";

type Environment = Readonly<Record<string, string | undefined>>;
type Handler = (request: Request) => Promise<Response>;
export const standaloneCreatorPath = "/api/internal/demand-meta-campaigns";

export function standalonePausedEnabled(env: Environment, host: string | null): boolean {
  return env.DEMAND_STANDALONE_PAUSED_PREVIEW === "enabled" &&
    resolveReadScope(env, host)?.mode === "preview";
}

/** Keep standalone admission in front of the existing operator/approval gates. */
export function createStandalonePausedHandler(env: Environment, handle: Handler): Handler {
  return async (request) => {
    const url = new URL(request.url);
    if (url.pathname !== standaloneCreatorPath || !standalonePausedEnabled(env, url.host)) {
      return Response.json({ error: "Campaign operations unavailable." }, {
        status: 404, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
      });
    }
    return handle(request);
  };
}
