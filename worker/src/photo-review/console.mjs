import { appleStats } from "./apple-downloads.mjs";
import { emailLoginReady, emailSession, manageTeam, prefersEnglish } from "./review-login.mjs";
import { consoleShell, styles, script } from "./console-ui.mjs";

const project = "https://rmklwaxofmdtwdxbfcht.supabase.co";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pageNumber = n => Number.isInteger(n) && n > 0 && n <= 1000000;

async function directory(env, term, page_no, account_id = null) {
  const key = env.CONSOLE_DIRECTORY_TOKEN;
  if (!key || env.SCAN_SUPABASE_ORIGIN !== project || env.SCAN_PRODUCTION_SUPABASE_ORIGIN !== project)
    throw Error("Missing directory");
  const response = await fetch(project + "/functions/v1/tavue-console-directory", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(7000),
    headers: { authorization: "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify({ term, page_no, account_id }),
  });
  if (!response.ok) throw Error("Directory unavailable");
  const data = await response.json();
  if (!Array.isArray(data.users) || !Number.isSafeInteger(data.total)) throw Error("Invalid directory");
  return data;
}

async function accountView(env, user, details) {
  let fast = null;
  if (user.verified && !user.blocked) {
    try { fast = await env.FAST_ADMIN.status(user, details); }
    catch { /* A broken scan service must never appear as zero credit. */ }
  }
  const { id, nickname, verified, blocked, created_at, last_sign_in_at } = user;
  const email = details ? user.email : user.email?.replace(/^(.).*@/, "$1•••@");
  return { id, email, nickname, verified, blocked, created_at, last_sign_in_at, fast };
}

async function analytics(env, days) {
  if (!/^[a-f0-9]{32}$/.test(env.CONSOLE_CF_ACCOUNT_ID) || !env.CONSOLE_ANALYTICS_TOKEN)
    throw Error("Missing analytics");
  const today = Math.floor(Date.now()/86400000);
  const since = (today - days + 1) * 86400;
  const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + env.CONSOLE_CF_ACCOUNT_ID + "/analytics_engine/sql", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(9000),
    headers: { authorization: "Bearer " + env.CONSOLE_ANALYTICS_TOKEN },
    body: `SELECT formatDateTime(timestamp, '%Y-%m-%d', 'Etc/UTC') AS day,
      blob2 AS platform, blob1 AS event, SUM(_sample_interval) AS scans,
      SUM(double2 * _sample_interval) AS duration
      FROM carte_beta_events WHERE timestamp >= toDateTime(${since})
      AND blob1 IN ('scan_completed','scan_failed')
      GROUP BY day, platform, event ORDER BY day FORMAT JSON`,
  });
  if (!response.ok) throw Error("Analytics unavailable");
  const { data } = await response.json();
  if (!Array.isArray(data)) throw Error("Invalid analytics");
  return { today, data };
}

export async function consoleRoute(request, env, url, headers, readLimited) {
  const route = url.pathname.slice(6);
  const json = (data, status = 200) => Response.json(data, { status, headers });
  const fail = (error, status = 400) => json({ error }, status);
  if (env.CONSOLE_ENABLED !== "true" || env.REVIEW_AUTH_MODE !== "email" ||
      env.SCAN_ACCOUNT_CHANNEL !== "production" || !emailLoginReady(env, url))
    return fail("not_found", 404);
  const home = !route || route === "/";
  const actor=await emailSession(request, env);
  if (!actor) {
    if (home && request.method === "GET") return new Response(null, { status: 303, headers: { ...headers, location: "/review/login" } });
    return fail("login", 401);
  }
  if (request.method === "GET") {
    const asset = (body, type) => new Response(body, { headers: { ...headers,
      "content-type": type + "; charset=utf-8",
      "content-security-policy": headers["content-security-policy"] + "; connect-src 'self'; script-src 'self'",
    } });
    if (home) return asset(consoleShell(prefersEnglish(request)), "text/html");
    if (route === "/main.css") return asset(styles, "text/css");
    if (route === "/main.js") return asset(script, "application/javascript");
    return fail("not_found",404);
  }
  if (request.method !== "POST" || request.headers.get("origin") !== url.origin ||
      (request.headers.get("sec-fetch-site") || "same-origin") !== "same-origin" ||
      request.headers.get("content-type") !== "application/json") return fail("forbidden",403);
  let body;
  try { body = JSON.parse(new TextDecoder().decode(await readLimited(request, 4096))); }
  catch { return fail("invalid"); }
  if (!body || typeof body !== "object") return fail("invalid");
  if(route==="/me")return json({role:actor.role});
  const access={
    admin:["/users","/user","/grant","/photos","/downloads","/metrics"],
    reviewer:["/photos"], analyst:["/downloads","/metrics","/totals"]
  };
  if(actor.role!=="owner"&&!access[actor.role]?.includes(route))return fail("forbidden",403);
  if(route==="/team"){
    const result=await manageTeam(env,actor,body);
    return json(result,result.error?409:200);
  }
  if(route==="/totals"){
    const {total}=await directory(env,"",1);
    return json({total});
  }
  const { id, term = "", page = 1, days = 7, status = "pending" } = body;
  if (!pageNumber(page)) return fail("invalid");
  if (route === "/downloads") {
    try { return json(await appleStats(env)); }
    catch { return fail("unavailable",503); }
  }
  if (route === "/metrics" && [7,14,30].includes(days)) return json(await analytics(env, days));
  if (route === "/photos" && ["pending","approved","rejected"].includes(status)) {
    const [{results: counts}, {results: photos}] = await Promise.all([
      env.REVIEW_DB.prepare("SELECT status,COUNT(*) AS total FROM contributions WHERE withdrawn_at IS NULL GROUP BY status").all(),
      env.REVIEW_DB.prepare("SELECT id,dish,restaurant,created_at,status,review_note,reviewed_at FROM contributions WHERE withdrawn_at IS NULL AND status=? ORDER BY created_at DESC,id LIMIT 13 OFFSET ?")
        .bind(status, (page-1)*12).all(),
    ]);
    return json({ counts: Object.fromEntries(counts.map(row => [row.status,row.total])), photos: photos.slice(0,12), more: photos.length > 12 });
  }
  if (route === "/users" && typeof term === "string" && term.length <= 254) {
    const result = await directory(env, term.trim(), page);
    return json({ total: result.total, users: await Promise.all(result.users.map(row => accountView(env, row, false))) });
  }
  if ((route === "/user" || route === "/grant" || route === "/unlimited") && typeof id === "string" && uuid.test(id)) {
    const user = (await directory(env, "", 1, id)).users[0];
    if (!user || user.id !== id) return fail("missing",404);
    if (route === "/user"){
      const view=await accountView(env,user,true);
      if(actor.role!=="owner" && view.fast){
        delete view.fast.changes;
        delete view.fast.revision;
        view.fast.history=view.fast.history?.map(({created,amount})=>({created,amount}));
      }
      return json(view);
    }
    const { amount, reason, operation } = body;
    if (typeof operation !== "string" || !uuid.test(operation) ||
        (route==="/grant"&&(!Number.isInteger(amount) || amount < 1 || amount > 100)) ||
        typeof reason !== "string" || !reason.trim() || reason.length > 120) return fail("invalid");
    if (user.blocked || !user.verified || user.email !== body.email) return fail("changed",409);
    if(route==="/unlimited"){
      const {enabled,expected}=body;
      if(actor.role!=="owner"||typeof enabled!=="boolean"||!(expected===null||typeof expected==="string"&&uuid.test(expected)))return fail("invalid");
      const result=await env.FAST_ADMIN.setUnlimited(user,{id:operation,enabled,expected,reason:reason.trim(),actor:actor.email});
      return json(result,result.error?409:200);
    }
    const result = await env.FAST_ADMIN.grant(user, {
      id: operation, amount, reason: reason.trim(), actor: actor.email,
    });
    return json(result, result.error ? 409 : 200);
  }
  return fail("invalid");
}
