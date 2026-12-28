import {teamSession, teamTables, teamAction, activate, memberLogin} from "./team.mjs";
export const manageTeam=(env,actor,body)=>teamAction(env,actor,body,hash,randomToken);
import bcrypt from "bcryptjs";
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
  const owner=await env.REVIEW_DB.prepare("SELECT id FROM review_sessions WHERE id = ? AND expires_at > ?")
    .bind(id, Date.now()).first();
  if(owner)return {id,email:env.REVIEW_TO.toLowerCase(),role:"owner"};
  return teamSession(env.REVIEW_DB,id);
}

const MIN_PASSWORD_LENGTH = 10;

export function prefersEnglish(request){
  return (request.headers.get("cookie")||"").split(";").some(part=>part.trim()==="__Host-tavue-lang=en");
}
const translate=headers=>(zh,en)=>headers["content-language"]==="en"?en:zh;

function page(headers, stage, error = "", status = 200, cookieValue = "") {
  const t=translate(headers);
  const h = new Headers(headers);
  h.set("content-type","text/html; charset=utf-8");
  if(cookieValue)h.append("set-cookie",cookieValue);
  const email = '<label for="email">'+t("邮箱","Email")+'</label><input required id="email" name="email" type="email" autocomplete="username" maxlength="254">';
  const code = '<label for="code">'+t("8 位邮箱验证码","8-digit email code")+'</label><input required id="code" name="code" type="text" autocomplete="one-time-code" inputmode="numeric" maxlength="8" pattern="[0-9]{8}">';
  const password = (name,label,newPassword=false)=>'<label for="'+name+'">'+label+'</label><input required type="password" id="'+name+'" name="'+name+'" autocomplete="'+(newPassword?'new-password':'current-password')+'" maxlength="128"'+(newPassword?' minlength="'+MIN_PASSWORD_LENGTH+'"':'')+'>';
  const setup = stage==="setup"||stage==="set";
  const [action, fields, button, hint] = {
    join:["join",email+'<label for="invite">'+t("邀请码","Invite code")+'</label><input required id="invite" name="invite" autocomplete="off" maxlength="32" autocapitalize="none" spellcheck="false">'+password("password",t(`新密码（${MIN_PASSWORD_LENGTH}–128 个字符）`,`New password (${MIN_PASSWORD_LENGTH}–128 characters)`),true)+password("confirm",t("确认新密码","Confirm password"),true),t("激活账号","Activate account"),t("使用所有者提供的邀请码。","Enter the invite code from the owner.")],
    ready:["password",email+password("password",t("后台密码","Password")),t("登录","Sign in"),t("账号已激活，请登录。","Account activated. Sign in to continue.")],
    password:["password",email+password("password",t("后台密码","Password")),t("登录","Sign in"),""],
    email:["send",email,t("发送登录验证码","Send code"),t("仅限所有者。","Owner only.")],
    code:["verify",code,t("登录","Sign in"),t("请在 10 分钟内，在当前浏览器中输入登录验证码。","Enter the code here within 10 minutes.")],
    setup:["send",email+'<input type="hidden" name="purpose" value="setup">',t("发送设置验证码","Send setup code"),t("仅限所有者。团队成员请联系所有者重发邀请码。","Owner only. Team members can ask the owner for a new invite.")],
    set:["set",code+password("password",t(`新密码（${MIN_PASSWORD_LENGTH}–128 个字符）`,`New password (${MIN_PASSWORD_LENGTH}–128 characters)`),true)+password("confirm",t("确认新密码","Confirm password"),true),t("保存密码并登录","Save and sign in"),t("请在 10 分钟内输入设置验证码。保存后其他登录会话将失效。","Enter the code within 10 minutes. Saving signs out other sessions.")]
  }[stage];
  return new Response(`<!doctype html><html lang="${headers["content-language"]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${t("登录 · Tavue 管理后台","Sign in · Tavue Console")}</title><link rel="stylesheet" href="/review/style.css"></head><body><div class="wrap">
    <header class="top"><span class="brand">Tavue</span>
    <form class="logout" method="post" action="/review/login/language"><input type="hidden" name="stage" value="${stage}">
    <button lang="${t("en","zh-CN")}" name="lang" value="${t("en","zh")}">${t("English","中文")}</button></form></header>
    <main class="login"><h1>${setup?t("设置后台密码","Set password"):stage==="join"?t("加入团队","Join team"):t("管理后台","Console")}</h1>
    <nav class="methods"><a href="/review/login?method=password" ${stage==="password"?'aria-current="page"':""}>${t("邮箱密码","Password")}</a>
    <a href="/review/login?start=1" ${!setup&&stage!=="password"?'aria-current="page"':""}>${t("邮箱验证码","Email code")}</a></nav>
    ${hint?'<p class="lead">'+hint+'</p>':""}${error?'<p class="login-error" role="alert">'+error+'</p>':""}
    <form class="login-form" method="post" action="/review/login/${action}">${fields}<button type="submit">${button}</button></form>
    ${stage==="code"?'<a href="/review/login?start=1">'+t("重新获取验证码","Resend code")+'</a> · ':''}
    <a href="/review/login?method=setup">${stage==="set"?t("重新获取设置验证码","Resend setup code"):t("首次设置 / 忘记密码","Set or reset password")}</a>
    · <a href="/review/login?method=join">${t("加入团队","Join team")}</a>
    </main></div></body></html>`,{status,headers:h});
}

export const LOGIN_CSS = '.top .logout button{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:10px;padding:8px 14px;cursor:pointer}.login h1{letter-spacing:-.03em}.login input{min-width:0}.login{max-width:420px;margin:clamp(30px,8vh,95px) auto 0;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:clamp(20px,6vw,35px);box-shadow:var(--shadow)}.login h1{font-size:clamp(36px,8vw,54px)}.login-form{display:grid;gap:9px;margin:20px 0 13px}.login-form label,.login a,.logout button{font-size:13px;font-weight:650}.login-form input{min-width:0;border-radius:9px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;padding:10px}.login-form button,.logout button{font:inherit;border-radius:10px;padding:9px 13px;cursor:pointer;border:1px solid var(--line);background:var(--card);color:var(--ink)}.login-form button{background:var(--accent);border-color:var(--accent);color:var(--on);font-weight:700}.login-form input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.login-error{color:var(--accent);font-size:14px}.methods{display:flex;gap:6px;margin:19px 0;padding:4px;background:var(--wash);border-radius:12px}.methods a{flex:1;text-align:center;text-decoration:none;padding:10px 4px;border-radius:9px;color:var(--muted)}.methods [aria-current]{background:var(--card);color:var(--accent)}.login .lead{font-size:14px}.login h1{font-size:30px}.login-form input{font-size:16px}.login-form button{min-height:46px}.login>a{color:var(--accent)}';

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

// Separate scopes prevent exchanging a sign-in OTP for a password reset.
// bcrypt receives a fixed-length, server-keyed input, including for long Unicode passwords.
const SETUP = "__Host-tavue-setup";
const PASSWORD_WINDOW = 15 * MINUTE;
async function ensurePasswordTables(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS review_admin_password (account TEXT PRIMARY KEY, digest TEXT NOT NULL, changed_at INTEGER NOT NULL, last_used INTEGER)"),
    db.prepare("CREATE TABLE IF NOT EXISTS review_password_attempts (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL)")
  ]);
}

async function passwordLogin(form,env,headers) {
  const t=translate(headers);
  const db=env.REVIEW_DB, now=Date.now();
  const email=(form.get("email")||"").trim().toLowerCase();
  const password=form.get("password")||"";
  if(email!==env.REVIEW_TO.toLowerCase()){
    const member=await memberLogin(env,email,password,hash,randomToken,SESSION_TTL);
    if(member?.token)return finishLogin(headers,env,member.token);
    if(member?.limited)return page(headers,"password",t("尝试过于频繁，请稍后再试。","Too many attempts. Try again later."),429);
    if(member)return page(headers,"password",t("邮箱或密码不正确。","Incorrect email or password."),401);
  }
  await ensurePasswordTables(db);
  const [,attempt] = await db.batch([
    db.prepare("DELETE FROM review_password_attempts WHERE created_at<=?").bind(now-PASSWORD_WINDOW),
    db.prepare("INSERT INTO review_password_attempts (id,created_at) SELECT ?,? WHERE (SELECT COUNT(*) FROM review_password_attempts)<8 RETURNING id").bind(randomToken(),now)
  ]);
  if(!attempt.results.length)return page(headers,"password",t("尝试过于频繁。请稍后再试，或使用邮箱验证码。","Too many attempts. Try again later or use an email code."),429);
  const account=await hash(env,"admin-account:"+env.REVIEW_TO.toLowerCase());
  const stored=await db.prepare("SELECT digest FROM review_admin_password WHERE account=?").bind(account).first();
  const input=await hash(env,"admin-password:"+password);
  const ok=stored ? await bcrypt.compare(input,stored.digest) : false;
  const denied=()=>page(headers,"password",t("邮箱或密码不正确。首次登录请先设置密码。","Incorrect email or password. Set a password before signing in."),401);
  if(!ok||email!==env.REVIEW_TO.toLowerCase()||password.length>128)return denied();
  const token=randomToken(), id=await hash(env,"session:"+token);
  // A racing password rotation invalidates old sessions, even mid-compare.
  const [login]=await db.batch([
    db.prepare("INSERT INTO review_sessions (id,expires_at) SELECT ?,? FROM review_admin_password WHERE account=? AND digest=? RETURNING id")
      .bind(id,Date.now()+SESSION_TTL,account,stored.digest),
    db.prepare("UPDATE review_admin_password SET last_used=? WHERE account=? AND digest=?").bind(Date.now(),account,stored.digest),
  ]);
  if(!login.results.length)return denied();
  return finishLogin(headers,env,token);
}

function finishLogin(headers,env,token) {
  return redirect(headers,env.CONSOLE_ENABLED==="true"?"/admin":"/review",[
    setCookie(CHALLENGE,"",0),setCookie(SETUP,"",0),setCookie(SESSION,token,SESSION_TTL/1000)
  ]);
}

export async function authRoute(request, env, url, headers, readLimited) {
  headers={...headers,"content-language":prefersEnglish(request)?"en":"zh-CN"};
  const t=translate(headers);
  const route = url.pathname, method = request.method;
  if (route === "/review/login" && method === "GET") {
    const method=url.searchParams.get("method");
    if(method==="setup"||method==="set"||method==="join")return page(headers,method);
    if (await emailSession(request, env)) return redirect(headers, env.CONSOLE_ENABLED === "true" ? "/admin" : "/review");
    return page(headers, url.searchParams.has("start")?"email":method==="password"?"password":cookie(request, CHALLENGE)?"code":"password");
  }
  if (method !== "POST") return plain(headers,"Not found",404);
  if (!sameOriginForm(request, url))
    return plain(headers, "Same-origin form required", 403);

  const db = env.REVIEW_DB;
  const now = Date.now();
  if (route === "/review/logout") {
    const actor=await emailSession(request,env);
    if(actor)await db.prepare(actor.role==="owner"?"DELETE FROM review_sessions WHERE id=?":"DELETE FROM console_session WHERE id=?").bind(actor.id).run();
    return redirect(headers,"/review/login", [setCookie(SESSION,"",0),setCookie(CHALLENGE,"",0),setCookie(SETUP,"",0)]);
  }
  let form;
  try { form = new URLSearchParams(new TextDecoder().decode(await readLimited(request, 4096))); }
  catch { return plain(headers, "Invalid form", 400); }

  if(route==="/review/login/language"){
    const lang=form.get("lang"),stage=form.get("stage");
    const targets={setup:"?method=setup",set:"?method=set",email:"?start=1",join:"?method=join",password:"?method=password",ready:"?method=password",code:""};
    if(!["zh","en"].includes(lang)||!Object.hasOwn(targets,stage))return plain(headers,"Invalid preference",400);
    return redirect(headers,"/review/login"+targets[stage],["__Host-tavue-lang="+lang+"; Path=/; Max-Age=31536000; Secure; SameSite=Lax"]);
  }
  if(route==="/review/login/join"){
    const password=form.get("password")||"",email=(form.get("email")||"").trim().toLowerCase();
    if(Array.from(password).length<MIN_PASSWORD_LENGTH||password.length>128||!password.trim()||password!==form.get("confirm"))
      return page(headers,"join",t(`密码需为 ${MIN_PASSWORD_LENGTH}–128 个字符，两次输入必须相同。`,`Enter matching passwords of ${MIN_PASSWORD_LENGTH}–128 characters.`),400);
    if(!await activate(env,email,(form.get("invite")||"").trim(),password,hash))
      return page(headers,"join",t("邮箱或邀请码无效，请联系所有者。","Invalid email or invite code. Contact the owner."),401);
    return page(headers,"ready");
  }
  if(route==="/review/login/password")return passwordLogin(form,env,headers);
  if (route === "/review/login/send") {
    const setup=form.get("purpose")==="setup";
    const next=setup?"/review/login?method=set":"/review/login";
    const key=setup?SETUP:CHALLENGE;
    if (!setup&&await emailSession(request, env)) return redirect(headers, env.CONSOLE_ENABLED === "true" ? "/admin" : "/review");
    const token = randomToken();
    // Do not disclose the allowlisted account in the public page or responses.
    if ((form.get("email") || "").trim().toLowerCase() !== env.REVIEW_TO.toLowerCase()) {
      return redirect(headers, next, [setCookie(key,token,CODE_TTL/1000)]);
    }
    const code = randomCode();
    const id = await hash(env,"challenge:" + token);
    const digest = await hash(env,(setup?"setup-code:":"code:") + token + ":" + code);
    const accepted = await db.prepare(
      "INSERT INTO review_challenges (id,digest,created_at,expires_at) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM review_challenges WHERE created_at > ?) AND (SELECT count(*) FROM review_challenges WHERE created_at > ?) < 5 RETURNING id"
    ).bind(id,digest,now,now+CODE_TTL,now-90_000,now-HOUR).first();
    if (accepted) {
      try {
        await env.REVIEW_EMAIL.send({from:env.REVIEW_FROM,to:env.REVIEW_TO,
          subject:setup?"Tavue Console: set your admin password":"Tavue Console: your sign-in code",
          text:(setup?"Your Tavue admin password setup code is ":"Your Tavue admin sign-in code is ") + code + ".\n\nIt expires in 10 minutes. If you did not request it, ignore this email."});
      } catch {
        // Retain the rate-limit debit even if the provider rejects the email.
        await db.prepare("UPDATE review_challenges SET used = 1 WHERE id = ?").bind(id).run();
        return page(headers,setup?"setup":"email",t("邮件发送失败，请稍后再试。","Could not send email. Try again later."),503);
      }
    } else if (cookie(request, key)) {
      return page(headers,setup?"set":"code",t("请使用最近收到的验证码，或稍后再试。","Use the latest code or try again later."),429);
    }
    return redirect(headers,next,[setCookie(key,token,CODE_TTL/1000)]);
  }
  const setting=route==="/review/login/set";
  if(!setting&&route!=="/review/login/verify")return plain(headers,"Not found",404);
  const stage=setting?"set":"code";
  const token=cookie(request,setting?SETUP:CHALLENGE);
  const code=(form.get("code")||"").trim();
  if(!token||!/^\d{8}$/.test(code))return page(headers,stage,t("请重新获取并输入 8 位验证码。","Request a new 8-digit code."),400);
  const password=form.get("password")||"";
  if(setting&&(Array.from(password).length<MIN_PASSWORD_LENGTH||password.length>128||!password.trim()||password!==form.get("confirm")))
    return page(headers,stage,t(`密码需为 ${MIN_PASSWORD_LENGTH}–128 个字符，两次输入必须相同。`,`Enter matching passwords of ${MIN_PASSWORD_LENGTH}–128 characters.`),400);
  const id=await hash(env,"challenge:"+token);
  const digest=await hash(env,(setting?"setup-code:":"code:")+token+":"+code);
  const row=await db.prepare(
    "UPDATE review_challenges SET attempts=attempts+1, used=CASE WHEN digest=? THEN 1 ELSE 0 END WHERE id=? AND expires_at>? AND attempts<5 AND used=0 RETURNING used"
  ).bind(digest,id,now).first();
  if(row?.used!==1)return page(headers,stage,t("验证码无效或已过期，请重新获取。","Invalid or expired code. Request a new one."),401);
  const session=randomToken(), sessionId=await hash(env,"session:"+session);
  if(setting){
    await ensurePasswordTables(db);
    const account=await hash(env,"admin-account:"+env.REVIEW_TO.toLowerCase());
    const value=await bcrypt.hash(await hash(env,"admin-password:"+password),12);
    // Removing earlier challenges also prevents an older in-flight reset winning later.
    const result=await db.batch([
      db.prepare("INSERT INTO review_admin_password (account,digest,changed_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM review_challenges WHERE id=? AND used=1 AND expires_at>?) ON CONFLICT(account) DO UPDATE SET digest=excluded.digest,changed_at=excluded.changed_at,last_used=NULL RETURNING account")
        .bind(account,value,Date.now(),id,Date.now()),
      db.prepare("DELETE FROM review_sessions WHERE EXISTS (SELECT 1 FROM review_admin_password WHERE account=? AND digest=?)").bind(account,value),
      db.prepare("DELETE FROM review_password_attempts WHERE EXISTS (SELECT 1 FROM review_admin_password WHERE account=? AND digest=?)").bind(account,value),
      db.prepare("DELETE FROM review_challenges WHERE EXISTS (SELECT 1 FROM review_admin_password WHERE account=? AND digest=?)").bind(account,value),
      db.prepare("INSERT INTO review_sessions (id,expires_at) SELECT ?,? FROM review_admin_password WHERE account=? AND digest=? RETURNING id")
        .bind(sessionId,Date.now()+SESSION_TTL,account,value)
    ]);
    if(!result[4].results.length)return page(headers,stage,t("请重新验证管理员邮箱。","Verify your email again."),409);
  }else{
    const issued=await db.prepare("INSERT INTO review_sessions (id,expires_at) SELECT ?,? FROM review_challenges WHERE id=? AND used=1 RETURNING id").bind(sessionId,now+SESSION_TTL,id).first();
    if(!issued)return page(headers,stage,t("请重新获取验证码。","Request a new code."),401);
  }
  return finishLogin(headers,env,session);
}

export async function pruneLogins(env) {
  await teamTables(env.REVIEW_DB);
  await env.REVIEW_DB.batch([
    env.REVIEW_DB.prepare("DELETE FROM console_session WHERE expires<=?").bind(Date.now()),
    env.REVIEW_DB.prepare("DELETE FROM console_attempt WHERE created<=?").bind(Date.now()-PASSWORD_WINDOW)
  ]);
  const now = Date.now();
  const db = env.REVIEW_DB;
  await db.batch([
    db.prepare("DELETE FROM review_challenges WHERE created_at < ?").bind(now-HOUR),
    db.prepare("DELETE FROM review_sessions WHERE expires_at < ?").bind(now),
  ]);
}
