const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TEST_PROJECT = "https://jwrrtjunuhnmignqyevd.supabase.co";
const PRODUCTION_PROJECT = "https://rmklwaxofmdtwdxbfcht.supabase.co";
const TOKEN = /^Bearer ([A-Za-z0-9_.-]{20,8192})$/;
export async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}
export function accountAuthConfiguration(env) {
  const production = env.SCAN_ACCOUNT_CHANNEL === "production";
  if (!production && env.SCAN_ACCOUNT_CHANNEL && env.SCAN_ACCOUNT_CHANNEL !== "testflight") return null;
  const origin = env.SCAN_SUPABASE_ORIGIN;
  if (production ? !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(origin ?? "") ||
      origin !== PRODUCTION_PROJECT || origin !== env.SCAN_PRODUCTION_SUPABASE_ORIGIN
    : origin !== TEST_PROJECT) return null;
  if (!/^sb_publishable_[\w-]+$/.test(env.SCAN_SUPABASE_KEY ?? "") ||
      !/^[a-f0-9]{64}$/.test(env.SCAN_OWNER_EMAIL_SHA256 ?? "")) return null;
  return { origin, production };
}
export async function accountIdentity(id, address, env, production) {
  const [subject, email] = await Promise.all([
    digest((production ? "tavue-fast-scan-public:v1:" : "tavue-fast-scan-account:v1:") + id.toLowerCase()),
    digest(address.trim().toLowerCase()),
  ]);
  const owner = email === env.SCAN_OWNER_EMAIL_SHA256;
  const grants = (env.SCAN_UNLIMITED_EMAIL_SHA256S ?? "").split(",").map(hash => hash.trim());
  return { subject, owner, unlimited: owner || grants.includes(email) };
}

export async function authenticateFastScan(authorization, env, get = fetch) {
  const matched = (authorization ?? "").match(TOKEN);
  if (!matched) return { code: "fast_scan_sign_in", status: 401 };
  const config = accountAuthConfiguration(env);
  if (!config) return { code: "fast_scan_auth_unavailable", status: 503 };
  try {
    const response = await get(config.origin + "/auth/v1/user", {
      headers: { authorization, apikey: env.SCAN_SUPABASE_KEY },
      // Some Workers compatibility modes reject "error" before sending.
      // Manual never forwards the auth header on redirect; 3xx fails below.
      redirect: "manual", signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return [400, 401, 403].includes(response.status)
      ? { code: "fast_scan_sign_in", status: 401 }
      : { code: "fast_scan_auth_unavailable", status: 503 };
    const user = await response.json();
    if (!UUID.test(user?.id ?? "") || user.role !== "authenticated" ||
        user.is_anonymous === true || !user.email_confirmed_at || typeof user.email !== "string") {
      return { code: "fast_scan_sign_in", status: 401 };
    }
    return await accountIdentity(user.id, user.email, env, config.production);
  } catch {
    return { code: "fast_scan_auth_unavailable", status: 503 };
  }
}
