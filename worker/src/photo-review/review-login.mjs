const SESSION = "__Host-tavue-review";
const CHALLENGE = "__Host-tavue-challenge";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const CODE_TTL = 10 * MINUTE;
const SESSION_TTL = 12 * HOUR;
const encode = new TextEncoder();
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));

function randomCode() {
  const nums = new Uint32Array(1);
  // Rejection sampling avoids modulo bias.
  do { crypto.getRandomValues(nums); } while (nums[0] >= 4_200_000_000);
  return String(nums[0] % 100_000_000).padStart(8, "0");
}

function cookie(req, key) {
  const found = (req.headers.get("cookie") || "").split(";")
    .map(value => value.trim()).filter(value => value.startsWith(key + "="));
  const token = found.length === 1 ? found[0].slice(key.length + 1) : "";
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}
// Permit the established session on a top-level GET from an email or app.
// The OTP challenge stays strict; state changes require a same-origin POST.
const setCookie = (key, value, age) => key + "=" + value + "; Path=/; Max-Age=" + age + "; Secure; HttpOnly; SameSite=" + (key === SESSION ? "Lax" : "Strict");
const redirect = (headers, location, cookies = []) => {
  const h = new Headers(headers);
  h.set("location", location);
  for (const value of cookies) h.append("set-cookie", value);
  return new Response(null, { status: 303, headers: h });
};
const plain = (headers, message, status) => new Response(message, { status, headers });

async function hash(env, message) {
  const key = await crypto.subtle.importKey("raw", encode.encode(env.REVIEW_AUTH_SECRET), { name:"HMAC", hash:"SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, encode.encode(message))));
}
export function emailLoginReady(env, url) {
  if (typeof env.REVIEW_AUTH_SECRET !== "string" || !/^[a-f0-9]{64}$/.test(env.REVIEW_AUTH_SECRET) ||
      !env.REVIEW_EMAIL || !env.REVIEW_FROM || !env.REVIEW_TO || !env.REVIEW_URL) return false;
  try {
    const expected = new URL(env.REVIEW_URL);
    return expected.protocol === "https:" && url.origin === expected.origin;
  } catch { return false; }
}

export async function emailSession(request, env) {
  const token = cookie(request, SESSION);
  if (!token) return null;
  const id = await hash(env, "session:" + token);
  return (await env.REVIEW_DB.prepare("SELECT id FROM review_sessions WHERE id = ? AND expires_at > ?")
    .bind(id, Date.now()).first())?.id || null;
}

function page(headers, stage, error = "", status = 200, cookieValue = "") {
  const h = new Headers(headers);
  h.set("content-type", "text/html; charset=utf-8");
  if (cookieValue) h.append("set-cookie", cookieValue);
  const code = stage === "code";
  const field = code
    ? '<label for="code">8-digit code</label><input required id="code" name="code" type="text" autocomplete="one-time-code" inputmode="numeric" maxlength="8" pattern="[0-9]{8}">'
    : '<label for="email">Tavue email address</label><input required id="email" name="email" type="email" autocomplete="email" maxlength="254">';
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · Tavue photo review</title><link rel="stylesheet" href="/review/style.css"></head><body><div class="wrap"><header class="top"><span class="brand">Tavue</span><span class="private">Private workspace</span></header><main class="login"><p class="eyebrow">Photo review</p><h1>Sign in</h1><p class="lead">'+
    (code ? "If the address is authorised, check its inbox for a code. Use it on this browser within 10 minutes." : "Use your Tavue email to get a one-time access code.")+
    '</p>'+(error ? '<p class="login-error" role="alert">'+error+'</p>' : "")+
    '<form class="login-form" method="post" action="/review/login/'+(code ? "verify" : "send")+'">'+field+
    '<button type="submit">'+(code ? "Sign in" : "Email me a code")+'</button></form>'+
    (code ? '<a href="/review/login?start=1">Request a new code</a>' : "")+
    '</main></div></body></html>', { status, headers:h });
}

export const LOGIN_CSS = '.login{max-width:420px;margin:clamp(30px,8vh,95px) auto 0;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:clamp(20px,6vw,35px);box-shadow:var(--shadow)}.login h1{font-size:clamp(36px,8vw,54px)}.login-form{display:grid;gap:9px;margin:20px 0 13px}.login-form label,.login a,.logout button{font-size:13px;font-weight:650}.login-form input{min-width:0;border-radius:9px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;padding:10px}.login-form button,.logout button{font:inherit;border-radius:10px;padding:9px 13px;cursor:pointer;border:1px solid var(--line);background:var(--card);color:var(--ink)}.login-form button{background:var(--accent);border-color:var(--accent);color:var(--on);font-weight:700}.login-form input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.login-error{color:var(--accent);font-size:14px}';

export function sameOriginForm(request, url) {
  const media = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (media !== "application/x-www-form-urlencoded") return false;
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  if (origin === url.origin) return true;
  // Browser-owned Fetch Metadata covers privacy-preserving navigations;
  // never override a nonempty foreign Origin or trust same-site subdomains.
  return (!origin || origin === "null") && site === "same-origin";
}

export async function authRoute(request, env, url, headers, readLimited) {
  const route = url.pathname, method = request.method;
  if (route === "/review/login" && method === "GET") {
    if (await emailSession(request, env)) return redirect(headers, env.CONSOLE_ENABLED === "true" ? "/admin" : "/review");
    return page(headers, cookie(request, CHALLENGE) && !url.searchParams.has("start") ? "code" : "email");
  }
  if (method !== "POST") return plain(headers,"Not found",404);
  if (!sameOriginForm(request, url))
    return plain(headers, "Same-origin form required", 403);

  const db = env.REVIEW_DB;
  const now = Date.now();
  if (route === "/review/logout") {
    const id = await emailSession(request,env);
    if (id) await db.prepare("DELETE FROM review_sessions WHERE id = ?").bind(id).run();
    return redirect(headers,"/review/login", [setCookie(SESSION,"",0),setCookie(CHALLENGE,"",0)]);
  }
  let form;
  try { form = new URLSearchParams(new TextDecoder().decode(await readLimited(request, 1024))); }
  catch { return plain(headers, "Invalid form", 400); }

  if (route === "/review/login/send") {
    if (await emailSession(request, env)) return redirect(headers, env.CONSOLE_ENABLED === "true" ? "/admin" : "/review");
    const token = randomToken();
    // Do not disclose the allowlisted account in the public page or responses.
    if ((form.get("email") || "").trim().toLowerCase() !== env.REVIEW_TO.toLowerCase()) {
      return redirect(headers, "/review/login", [setCookie(CHALLENGE,token,CODE_TTL/1000)]);
    }
    const code = randomCode();
    const id = await hash(env,"challenge:" + token);
    const digest = await hash(env,"code:" + token + ":" + code);
    const accepted = await db.prepare(
      "INSERT INTO review_challenges (id,digest,created_at,expires_at) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM review_challenges WHERE created_at > ?) AND (SELECT count(*) FROM review_challenges WHERE created_at > ?) < 5 RETURNING id"
    ).bind(id,digest,now,now+CODE_TTL,now-90_000,now-HOUR).first();
    if (accepted) {
      try {
        await env.REVIEW_EMAIL.send({from:env.REVIEW_FROM,to:env.REVIEW_TO,
          subject:"Tavue photo review: your sign-in code",
          text:"Your Tavue photo review sign-in code is " + code + ".\n\nIt expires in 10 minutes. If you did not request it, ignore this email."});
      } catch {
        // Retain the rate-limit debit even if the provider rejects the email.
        await db.prepare("UPDATE review_challenges SET used = 1 WHERE id = ?").bind(id).run();
        return page(headers,"email","The email could not be sent. Wait a couple of minutes and try again.",503);
      }
    } else if (cookie(request, CHALLENGE)) {
      return page(headers,"code","If you requested a code recently, use that email or try again in a few minutes.",429);
    }
    return redirect(headers,"/review/login",[setCookie(CHALLENGE,token,CODE_TTL/1000)]);
  }
  if (route !== "/review/login/verify") return plain(headers,"Not found",404);
  const token = cookie(request,CHALLENGE);
  const code = (form.get("code") || "").trim();
  if (!token || !/^\d{8}$/.test(code)) return page(headers,"code","Enter the 8-digit code from your email.",400);
  const id = await hash(env,"challenge:" + token);
  const digest = await hash(env,"code:" + token + ":" + code);
  const row = await db.prepare(
    "UPDATE review_challenges SET attempts = attempts + 1, used = CASE WHEN digest = ? THEN 1 ELSE 0 END WHERE id = ? AND expires_at > ? AND attempts < 5 AND used = 0 RETURNING used"
  ).bind(digest,id,now).first();
  if (row?.used !== 1) return page(headers,"code","That code didn’t work. Check your latest email or request a new code.",401);
  const session = randomToken();
  const sessionId = await hash(env,"session:" + session);
  await db.prepare("INSERT INTO review_sessions (id,expires_at) VALUES (?,?)").bind(sessionId,now+SESSION_TTL).run();
  return redirect(headers,env.CONSOLE_ENABLED === "true" ? "/admin" : "/review",[setCookie(CHALLENGE,"",0),setCookie(SESSION,session,SESSION_TTL/1000)]);
}

export async function pruneLogins(env) {
  const now = Date.now();
  const db = env.REVIEW_DB;
  await db.batch([
    db.prepare("DELETE FROM review_challenges WHERE created_at < ?").bind(now-HOUR),
    db.prepare("DELETE FROM review_sessions WHERE expires_at < ?").bind(now),
  ]);
}
