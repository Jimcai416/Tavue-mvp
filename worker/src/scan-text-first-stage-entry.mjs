import scanner from "./index.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      const configured = !!env.ANTHROPIC_API_KEY && !!env.SCAN_STAGE_STATE && !!env.SCAN_STAGE_RATE;
      return Response.json({ service: "tavue-scan-text-stage", configured }, { status: configured ? 200 : 503 });
    }
    if (url.pathname !== "/scan" || !["POST", "OPTIONS"].includes(request.method)) {
      return Response.json({ code: "route_not_found" }, { status: 404 });
    }
    if (!env.ANTHROPIC_API_KEY || !env.SCAN_STAGE_STATE || !env.SCAN_STAGE_RATE) {
      return Response.json({ code: "staging_not_configured" }, { status: 503 });
    }
    const state = env.SCAN_STAGE_STATE.getByName("scan-text-stage-v1");
    // Explicit allowlist: no production storage, feedback, analytics, image
    // provider credentials, shared queues, or other Worker routes.
    return scanner.fetch(request, {
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
      REQUIRE_CLIENT_ID: "true",
      SCAN_TEXT_FIRST: "true",
      SCAN_TEXT_FIRST_ONLY: "true",
      DAILY_SCAN_LIMIT: "0",
      SCAN_LIMITS: state,
      SCAN_MODEL_BUDGET: state,
      SCAN_BURST_LIMITER: {
        async limit(input) {
          try { return await env.SCAN_STAGE_RATE.limit(input); }
          catch { return { success: false }; }
        },
      },
    });
  },
};
