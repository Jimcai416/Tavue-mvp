import { ScanJobs } from "./scan-jobs.mjs";
import scanner from "./index.js";
import { accountAuthConfiguration, authenticateFastScan } from "./scan-account-auth.mjs";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization, x-tavue-client",
  "Cache-Control": "no-store",
};
const json = (value, status) => Response.json(value, { status, headers: cors });

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const configured = (env.SCAN_ACCOUNT_CHANNEL !== "production" || !!env.SCAN_COORDINATOR) && !!env.ANTHROPIC_API_KEY && !!env.SCAN_ACCOUNT_STATE && !!env.SCAN_ACCOUNT_RATE &&
      !!accountAuthConfiguration(env);
    if (path === "/health" && request.method === "GET") {
      return json({ service: (env.SCAN_ACCOUNT_CHANNEL === "production" ? "tavue-fast-scan-accounts" : "tavue-fast-scan-accounts-beta"), configured }, configured ? 200 : 503);
    }
    const allowanceRoute = path === "/fast-scan/allowance";
    const methods = (allowanceRoute || path === "/scan/status") ? ["GET", "OPTIONS"] : path === "/scan" ? ["POST", "OPTIONS"] : [];
    if (!methods.includes(request.method)) return json({ code: "route_not_found" }, 404);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (!configured) return json({ code: "fast_scan_auth_unavailable" }, 503);
    const auth = await authenticateFastScan(request.headers.get("authorization"), env);
    if (!auth.subject) return json({ code: auth.code }, auth.status);
    const state = env.SCAN_ACCOUNT_STATE.getByName(auth.subject);
    const countApprovedPhotos = approvedCounter(env, auth.subject);
    if (allowanceRoute) {
      if (auth.unlimited) return json({ unlimited: true, dailyLimit: null, remaining: null, resetAt: null }, 200);
      try { return json(await state.getAllowance(await countApprovedPhotos()), 200); }
      catch { return json({ code: "fast_scan_allowance_unavailable" }, 503); }
    }
    const headers = new Headers(request.headers);
    headers.delete("authorization");
    headers.delete("x-carte-client");
    headers.set("x-tavue-client", auth.subject);
    headers.set("x-scan-unmetered", auth.unlimited ? "1" : "0");
    headers.delete("x-scan-owner");
    const internal = new Request(request, { headers });
    if (!env.SCAN_COORDINATOR && (path === "/scan/status" || env.SCAN_ACCOUNT_CHANNEL === "production")) {
      return json({ code: "scan_coordinator_unavailable" }, 503);
    }
    const source = env.SCAN_COORDINATOR
      ? await env.SCAN_COORDINATOR.getByName(auth.subject).fetch(internal)
      : await runScan(internal, env, state, auth.unlimited, countApprovedPhotos);
    const outgoing = new Headers(source.headers);
    for (const [key, value] of Object.entries(cors)) outgoing.set(key, value);
    return new Response(source.body, { status: source.status, headers: outgoing });
  },
};

export function approvedCounter(env, subject) {
  return async () => {
      if (env.SCAN_ACCOUNT_CHANNEL !== "production" || env.SCAN_PHOTO_REWARDS !== "true" || !env.SCAN_PHOTO_REVIEW_DB) return undefined;
      try {
        const row = await env.SCAN_PHOTO_REVIEW_DB.prepare("SELECT COUNT(*) AS approved FROM contributions WHERE account_subject=? AND status='approved'").bind(subject).first();
        return Number.isSafeInteger(row?.approved) ? row.approved : undefined;
      } catch { return undefined; }
    };
}

async function runScan(request, env, state, unlimited, countApprovedPhotos, jobs, ctx) {
  return scanner.fetch(request, {
      MODEL: env.MODEL?.trim() || undefined,
      SCAN_JOBS: jobs,
      SCAN_CONTEXT: ctx,
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
      REQUIRE_CLIENT_ID: "true",
      SCAN_PARALLEL: true,
      SCAN_TEXT_FIRST: "true",
      SCAN_TEXT_FIRST_ONLY: "true",
      DAILY_SCAN_LIMIT: "0",
      SCAN_LIMITS: state,
      SCAN_ACCOUNT_BUDGET: {
        async reserveForScan(session) {
          const daily = await state.reserveForScan(session);
          if (daily !== "quota") return daily;
          const approved = await countApprovedPhotos();
          return approved ? state.reserveForScan(session, approved) : "quota";
        },
      },
      SCAN_ACCOUNT_UNMETERED: unlimited,
      SCAN_BURST_LIMITER: {
        async limit(input) {
          try { return await env.SCAN_ACCOUNT_RATE.limit(input); }
          catch { return { success: false }; }
        },
      },
    });
}

// Accessible solely by the binding. The public entry point validates identity,
// strips authorization and replaces both identity headers before dispatch.
export class ScanCoordinator {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.jobs = new ScanJobs(ctx);
  }

  fetch(request) {
    if (new URL(request.url).pathname === "/scan/status") {
      return this.jobs.lookup(request.headers.get("x-tavue-session"));
    }
    const subject = request.headers.get("x-tavue-client");
    const work = runScan(request, this.env, this.env.SCAN_ACCOUNT_STATE.getByName(subject),
      request.headers.get("x-scan-unmetered") === "1", approvedCounter(this.env, subject), this.jobs, this.ctx);
    this.ctx.waitUntil(work.then(() => {}));
    return work;
  }

  alarm() { return this.jobs.alarm(); }
}
