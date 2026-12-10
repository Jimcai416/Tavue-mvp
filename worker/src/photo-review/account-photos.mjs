import { authenticateFastScan, digest } from "../scan-account-auth.mjs";

const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ref = /^[a-z0-9-]{1,96}$/i;
const MAX_PHOTO = 2 * 1024 * 1024;
const out = (value, status = 200) => Response.json(value, { status, headers: { "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
const key = id => "private/review/" + id + ".jpg";
const safeText = v => typeof v === "string" ? v.trim().slice(0, 120) : "";

function status(row) {
  return { id: row.id, lineRef: row.line_ref, status: row.status, withdrawn: row.withdrawn_at != null };
}

async function upload(request, env, subject, readLimited) {
  if (!(request.headers.get("content-type") || "").startsWith("application/json")) return out({ code: "json_required" }, 415);
  let input;
  try { input = JSON.parse(new TextDecoder().decode(await readLimited(request, Math.ceil(MAX_PHOTO * 4 / 3) + 8192))); }
  catch (e) { return out({ code: e instanceof RangeError ? "photo_too_large" : "invalid_json" }, e instanceof RangeError ? 413 : 400); }
  const { orderRef, lineRef, imageBase64, consented } = input || {};
  const dish = safeText(input?.dish), restaurant = safeText(input?.restaurant);
  if (typeof orderRef !== "string" || !ref.test(orderRef) || typeof lineRef !== "string" || !ref.test(lineRef) ||
      consented !== true || typeof imageBase64 !== "string" || imageBase64.length > Math.ceil(MAX_PHOTO * 4 / 3) + 4 || !dish || !restaurant)
    return out({ code: "invalid_submission" }, 400);
  let bytes;
  try { bytes = Uint8Array.from(atob(imageBase64), c => c.charCodeAt(0)); }
  catch { return out({ code: "invalid_photo" }, 400); }
  if (bytes.length > MAX_PHOTO) return out({ code: "photo_too_large" }, 413);
  if (bytes.length < 16 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 ||
      bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return out({ code: "jpeg_required" }, 415);
  const img = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), x => x.toString(16).padStart(2, "0")).join("");
  const hex = await digest(subject + ":" + orderRef + ":" + lineRef + ":" + img);
  const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join("-");
  const byId = () => env.REVIEW_DB.prepare("SELECT id,line_ref,status,withdrawn_at FROM contributions WHERE id=? AND account_subject=?").bind(id, subject).first();
  const existing = await byId();
  if (existing) return out(status(existing));
  const object = await env.REVIEW_ASSETS.put(key(id), bytes, {
    onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "image/jpeg" },
  });
  if (!object) {
    const retry = await byId();
    return retry ? out(status(retry)) : out({ code: "submission_in_progress_retry" }, 409);
  }
  try {
    const now = Date.now();
    const inserted = await env.REVIEW_DB.prepare(
      "INSERT OR IGNORE INTO contributions (id,dish,restaurant,created_at,account_subject,order_ref,line_ref,image_digest) " +
      "SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM photo_reward_erasure WHERE account_subject=?) " +
      "AND (SELECT COUNT(*) FROM contributions WHERE account_subject=? AND order_ref=? AND status<>'rejected' AND (withdrawn_at IS NULL OR status='approved')) < 5 " +
      "AND (SELECT COUNT(*) FROM contributions WHERE account_subject=? AND created_at>=?) < 15 " +
      "AND NOT EXISTS (SELECT 1 FROM contributions WHERE account_subject=? AND order_ref=? AND line_ref=? AND status='approved') " +
      "RETURNING id,line_ref,status,withdrawn_at"
    ).bind(id, dish, restaurant, now, subject, orderRef, lineRef, img, subject,
      subject, orderRef, subject, now - 86400000, subject, orderRef, lineRef).first();
    if (inserted) return out(status(inserted), 201);
    await env.REVIEW_ASSETS.delete(key(id));
    return out({ code: "photo_already_submitted_or_limit" }, 409);
  } catch (e) {
    const committed = await byId();
    if (committed) return out(status(committed));
    await env.REVIEW_ASSETS.delete(key(id));
    throw e;
  }
}

export async function accountPhotoRoute(request, env, url, readLimited) {
  const action = url.pathname;
  const allowed = action === "/account/photos" ? ["GET", "POST"] :
    action === "/account/photos/withdraw" || action === "/account/photos/erase" ? ["POST"] : [];
  if (!allowed.includes(request.method)) return out({ code: "not_found" }, 404);
  if (env.REVIEW_ACCOUNT_REWARDS !== "true" || env.SCAN_ACCOUNT_CHANNEL !== "production") return out({ code: "photos_unavailable" }, 503);
  const identity = await authenticateFastScan(request.headers.get("authorization"), env);
  if (!identity.subject) return out({ code: identity.code }, identity.status);
  const subject = identity.subject;
  if (action === "/account/photos" && request.method === "POST") {
    if (!env.REVIEW_UPLOAD_RATE) return out({ code: "photos_unavailable" }, 503);
    const { success } = await env.REVIEW_UPLOAD_RATE.limit({ key: subject });
    return success ? upload(request, env, subject, readLimited) : out({ code: "photo_upload_rate_limit" }, 429);
  }
  if (action === "/account/photos") {
    const order = url.searchParams.get("order") || "";
    if (!ref.test(order)) return out({ code: "invalid_order" }, 400);
    const { results } = await env.REVIEW_DB.prepare(
      "SELECT id,line_ref,status,withdrawn_at FROM contributions WHERE account_subject=? AND order_ref=? AND withdrawn_at IS NULL ORDER BY created_at DESC,id LIMIT 50"
    ).bind(subject, order).all();
    return out({ photos: results.map(status) });
  }
  if (action.endsWith("/withdraw")) {
    const id = url.searchParams.get("id") || "";
    if (!idPattern.test(id)) return out({ code: "invalid_submission" }, 400);
    const row = await env.REVIEW_DB.prepare(
      "UPDATE contributions SET withdrawn_at=COALESCE(withdrawn_at,?),dish='',restaurant='',review_note=NULL WHERE id=? AND account_subject=? RETURNING id"
    ).bind(Date.now(), id, subject).first();
    if (!row) return out({ code: "not_found" }, 404);
    await env.REVIEW_ASSETS.delete(key(id));
    return out({ removed: true });
  }
  // Block further uploads before deleting photos. Retrying an interrupted
  // erasure is safe: only the current verified account can address these rows.
  await env.REVIEW_DB.prepare("INSERT OR IGNORE INTO photo_reward_erasure (account_subject,created_at) VALUES (?,?)").bind(subject, Date.now()).run();
  while (true) {
    const { results } = await env.REVIEW_DB.prepare("SELECT id FROM contributions WHERE account_subject=? LIMIT 50").bind(subject).all();
    if (!results.length) break;
    await env.REVIEW_ASSETS.delete(results.map(row => key(row.id)));
    await env.REVIEW_DB.batch(results.map(row => env.REVIEW_DB.prepare("DELETE FROM contributions WHERE id=? AND account_subject=?").bind(row.id, subject)));
  }
  return out({ removed: true });
}
