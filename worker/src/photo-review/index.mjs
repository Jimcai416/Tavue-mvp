import {teamTables,audit} from "./team.mjs";
import { syncApple } from "./apple-downloads.mjs";
import { consoleRoute } from "./console.mjs";
import { accountPhotoRoute } from "./account-photos.mjs";
import { CSS, renderReview } from "./review-page.mjs";

import { authRoute, emailLoginReady, emailSession, LOGIN_CSS, pruneLogins, sameOriginForm } from "./review-login.mjs";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["pending", "approved", "rejected"]);
const MAX_BYTES = 2 * 1024 * 1024;
const headers = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "cross-origin-resource-policy": "same-origin",
  "x-robots-tag": "noindex, nofollow",
  "referrer-policy": "same-origin",
  "content-security-policy": "default-src 'none'; style-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};
const json = (body, status = 200) => Response.json(body, { status, headers });
const gone = () => json({ error: "not_found" }, 404);
const photoKey = (id) => "private/review/" + id + ".jpg";
const text = (value, n) => typeof value === "string" ? value.trim().slice(0, n) : "";

async function matchesSecret(got, secret) {
  if (typeof secret !== "string" || secret.length < 32 || got.length > 512) return false;
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([got, secret].map(v => crypto.subtle.digest("SHA-256", encoder.encode(v))));
  const aa = new Uint8Array(a), bb = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}

async function admin(request, env, ctx) {
  // Cloudflare supplies this trusted identity only after its Access policy passes.
  // Do not accept request headers as authentication and never fall back to a
  // password on a deployment configured for Access.
  if (env.REVIEW_AUTH_MODE === "access") {
    if (!env.REVIEW_OWNER_EMAIL || typeof ctx?.access?.getIdentity !== "function") return gone();
    const identity = await ctx.access.getIdentity();
    return identity?.email?.toLowerCase() === env.REVIEW_OWNER_EMAIL.toLowerCase() ? null : gone();
  }
  if (!env.REVIEW_PASSWORD || env.REVIEW_PASSWORD.length < 32) return gone();
  const auth = request.headers.get("authorization") || "";
  if (!/^Basic [A-Za-z0-9+/=]{1,512}$/.test(auth)) return challenge();
  try {
    const value = atob(auth.slice(6));
    if (value.startsWith("reviewer:") && await matchesSecret(value.slice(9), env.REVIEW_PASSWORD)) return null;
  } catch {}
  return challenge();
}

function challenge() {
  return new Response("Tavue private photo review", { status: 401, headers: {
    ...headers, "content-type": "text/plain; charset=utf-8", "www-authenticate": 'Basic realm="Tavue Photo Review", charset="UTF-8"',
  } });
}

async function readLimited(request, limit) {
  const length = request.headers.get("content-length");
  if (length && Number(length) > limit) throw new RangeError("payload_too_large");
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new RangeError("payload_too_large");
      }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const payload = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) { payload.set(chunk, at); at += chunk.length; }
  return payload;
}

async function submit(request, env) {
  const sent = request.headers.get("authorization") || "";
  if (env.REVIEW_INTAKE_ENABLED !== "true" || !sent.startsWith("Bearer ") ||
      !await matchesSecret(sent.slice(7), env.REVIEW_INTAKE_TOKEN)) return gone();
  if (!(request.headers.get("content-type") || "").startsWith("application/json")) return json({ error: "json_required" }, 415);
  let input;
  try { input = JSON.parse(new TextDecoder().decode(await readLimited(request, Math.ceil(MAX_BYTES * 4 / 3) + 8192))); }
  catch (e) { return json({ error: e instanceof RangeError ? "photo_too_large" : "invalid_json" }, e instanceof RangeError ? 413 : 400); }
  const dish = text(input?.dish, 120), restaurant = text(input?.restaurant, 120);
  const id = input?.id;
  const encoded = input?.imageBase64;
  if (!ID.test(id ?? "") || !dish || !restaurant || input?.consented !== true ||
      typeof encoded !== "string" || encoded.length > Math.ceil(MAX_BYTES * 4 / 3) + 4) return json({ error: "invalid_submission" }, 400);
  let image;
  try { image = Uint8Array.from(atob(encoded), c => c.charCodeAt(0)); }
  catch { return json({ error: "invalid_photo" }, 400); }
  if (image.byteLength > MAX_BYTES) return json({ error: "photo_too_large" }, 413);
  if (image.length < 16 || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff ||
      image[image.length - 2] !== 0xff || image[image.length - 1] !== 0xd9)
    return json({ error: "jpeg_required" }, 415);

  // Keep an immutable object per contribution ID; retries never replace reviewed bytes.
  const existing = await env.REVIEW_DB.prepare("SELECT status FROM contributions WHERE id = ?").bind(id).first();
  if (existing) return json({ id, status: existing.status });
  const object = await env.REVIEW_ASSETS.put(photoKey(id), image, {
    onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "image/jpeg" },
  });
  if (!object) return json({ error: "submission_in_progress_retry" }, 409);
  try {
    await env.REVIEW_DB.prepare("INSERT INTO contributions (id,dish,restaurant,created_at) VALUES (?,?,?,?)")
      .bind(id, dish, restaurant, Date.now()).run();
  } catch (error) {
    // If the write landed but its response was lost, retain the matching object.
    const row = await env.REVIEW_DB.prepare("SELECT status FROM contributions WHERE id = ?").bind(id).first();
    if (row) return json({ id, status: row.status });
    await env.REVIEW_ASSETS.delete(photoKey(id));
    throw error;
  }
  return json({ id, status: "pending" }, 201);
}

async function decisions(request, env, url, id, actor) {
  if (!sameOriginForm(request, url))
    return json({ error: "same_origin_required" }, 403);
  let params;
  try { params = new URLSearchParams(new TextDecoder().decode(await readLimited(request, 2048))); }
  catch { return json({ error: "invalid_decision" }, 400); }
  const decision = params.get("decision");
  if (decision !== "approved" && decision !== "rejected") return json({ error: "invalid_decision" }, 400);
  const note = text(params.get("note"), 240);
  const update = env.REVIEW_DB.prepare(
    "UPDATE contributions SET status = ?, review_note = ?, reviewed_at = ? WHERE id = ? AND status = 'pending' AND withdrawn_at IS NULL RETURNING id"
  ).bind(decision, note, Date.now(), id);
  let saved;
  if(actor){
    await teamTables(env.REVIEW_DB);
    const [result]=await env.REVIEW_DB.batch([update,audit(env.REVIEW_DB,actor.email,decision,id,actor.role)]);
    saved=result.results[0];
  }else saved=await update.first();
  if (!saved) return json({ error: "already_reviewed_or_missing" }, 409);
  if ((request.headers.get("accept") || "").includes("application/json")) return json({ id, status: decision });
  return new Response(null, { status: 303, headers: { ...headers, location: "/review?updated=" + decision } });
}

export async function notifyPending(env, now = Date.now()) {
  if (!env.REVIEW_EMAIL || !env.REVIEW_FROM || !env.REVIEW_TO || !env.REVIEW_URL) return { configured: false };
  const reviewUrl = new URL(env.REVIEW_URL);
  if (reviewUrl.protocol !== "https:" || reviewUrl.username || reviewUrl.password || reviewUrl.search || reviewUrl.hash)
    throw Error("Use a clean HTTPS review dashboard URL");
  const claim = crypto.randomUUID(), until = now + 25 * 60_000;
  const { results: jobs } = await env.REVIEW_DB.prepare(
    "UPDATE contributions SET notice_claim = ?, notice_lease_until = ? WHERE id IN (SELECT id FROM contributions WHERE status = 'pending' AND withdrawn_at IS NULL AND notice_sent_at IS NULL AND (notice_lease_until IS NULL OR notice_lease_until < ?) ORDER BY created_at LIMIT 100) RETURNING id"
  ).bind(claim, until, now).all();
  if (!jobs.length) return { configured: true, sent: 0 };
  try {
    await env.REVIEW_EMAIL.send({
      from: env.REVIEW_FROM, to: env.REVIEW_TO,
      subject: "Tavue: " + jobs.length + " new photo" + (jobs.length === 1 ? "" : "s") + " to review",
      text: "New dish photos are waiting for review.\n\nOpen the private dashboard: " + reviewUrl.href,
    });
  } catch (error) {
    await env.REVIEW_DB.prepare("UPDATE contributions SET notice_claim = NULL, notice_lease_until = NULL WHERE notice_claim = ?").bind(claim).run();
    throw error;
  }
  await env.REVIEW_DB.prepare(
    "UPDATE contributions SET notice_sent_at = ?, notice_claim = NULL, notice_lease_until = NULL WHERE notice_claim = ?"
  ).bind(now, claim).run();
  return { configured: true, sent: jobs.length };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), method = request.method, route = url.pathname;
    if (route === "/admin" || route.startsWith("/admin/")) {
      try { return await consoleRoute(request, env, url, headers, readLimited); }
      catch { return json({ error: "unavailable" },503); }
    }
    if (route.startsWith("/account/photos")) {
      try { return await accountPhotoRoute(request, env, url, readLimited); }
      catch { return json({ code: "photos_unavailable" }, 503); }
    }
    if (route === "/internal/photos" && method === "POST") return submit(request, env);
    if (route !== "/review" && route !== "/review/style.css" && !route.startsWith("/review/")) return gone();
    const emailAuth = env.REVIEW_AUTH_MODE === "email";
    let actor;
    if (emailAuth) {
      if (!emailLoginReady(env, url)) return gone();
      if (route === "/review/login" || route.startsWith("/review/login/") || route === "/review/logout")
        return authRoute(request, env, url, headers, readLimited);
      if(route!=="/review/style.css")actor=await emailSession(request,env);
      if(actor&&!["owner","admin","reviewer"].includes(actor.role))return gone();
      if (route !== "/review/style.css" && !actor) {
        if (method === "GET" && route === "/review")
          return new Response(null, { status: 303, headers: { ...headers, location: "/review/login" } });
        return gone();
      }
    } else {
      const denied = await admin(request, env, ctx);
      if (denied) return denied;
    }
    if (method === "GET" && route === "/review/style.css") {
      return new Response(CSS + LOGIN_CSS, { headers: { ...headers, "content-type": "text/css; charset=utf-8" } });
    }
    if (method === "GET" && route === "/review") {
      const selected = url.searchParams.get("status") || "pending";
      if (!STATUSES.has(selected)) return gone();
      const page = Number(url.searchParams.get("page") || "1");
      if (!Number.isInteger(page) || page < 1 || page > 5000) return gone();
      const [{ results: photos }, { results: counts }] = await Promise.all([
        env.REVIEW_DB.prepare("SELECT id,dish,restaurant,status,created_at,reviewed_at,review_note FROM contributions WHERE status = ? AND withdrawn_at IS NULL ORDER BY created_at DESC,id LIMIT 25 OFFSET ?").bind(selected, (page - 1)*24).all(),
        env.REVIEW_DB.prepare("SELECT status,COUNT(*) AS total FROM contributions WHERE withdrawn_at IS NULL GROUP BY status").all(),
      ]);
      return new Response(renderReview({ photos: photos.slice(0, 24), counts, selected, page, more: photos.length > 24,
        updated: url.searchParams.get("updated"), emailAuth, alerts: Boolean(env.REVIEW_EMAIL && env.REVIEW_FROM && env.REVIEW_TO && env.REVIEW_URL) }),
      { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
    }
    const [, , area, id] = route.split("/");
    if (route.split("/").length !== 4 || !ID.test(id || "")) return gone();
    if (method === "POST" && area === "decision") return decisions(request, env, url, id, actor);
    if (method === "GET" && area === "photo") {
      const row = await env.REVIEW_DB.prepare("SELECT id FROM contributions WHERE id = ? AND withdrawn_at IS NULL").bind(id).first();
      if (!row) return gone();
      const photo = await env.REVIEW_ASSETS.get(photoKey(id));
      return photo ? new Response(photo.body, { headers: { ...headers, "content-type": "image/jpeg" } }) : gone();
    }
    return gone();
  },
  async scheduled(_controller, env) {
    await Promise.all([syncApple(env).catch(()=>console.warn("Apple download sync unavailable")), notifyPending(env), env.REVIEW_AUTH_MODE === "email" ? pruneLogins(env) : null]);
  },
};

