import { ScanJobs } from "./scan-jobs.mjs";
import { mergeScanPages, COMPACT_SCAN_MODE, COMPACT_CROPS_MODE, COMPACT_SCAN_SCHEMA, compactPrompt, expandCompactScan, sanitizeCompactCrops } from "./scan-compact.mjs";
import { bilingualRule, isBilingualCaption, orderableDishes, LIVE_SCAN_SCHEMA, expandLiveMenu, expandLiveRow } from "./scan-compact.mjs";
import { readCompactProgress } from "./scan-progress.mjs";
import { menuDietaryRules, menuDietarySchema, sanitizeMenuDietary } from "./menu-dietary.mjs";

// Tavue API — Cloudflare Worker
//
// POST /scan  { imageBase64, mediaType }  →  ScanResult JSON
//
// Pipeline:
//   1. One multimodal Claude call: OCR + translate + structure the menu.
//   2. For each dish, resolve a photo: KV cache → Google Image Search → null.
//
// Secrets (set with `wrangler secret put NAME`):
//   ANTHROPIC_API_KEY   required
//   GOOGLE_CSE_KEY      optional — Google Custom Search API key
//   GOOGLE_CSE_CX       optional — Programmable Search Engine ID (image search on)
// KV binding (optional but recommended): DISH_IMAGES

// The account Worker forwards its own MODEL. Keep the standard default and access-denial fallback explicit.
const DEFAULT_MODEL = "claude-haiku-4-5-20251001";
const MAX_DISHES = 160;
const MAX_TOKENS = 32000;
const MAX_IMAGE_BASE64_CHARS = 10_000_000;
const MAX_SCAN_PAGES = 8;
const SCAN_RECOVERY_TTL = 60 * 15;
const SCAN_SESSION = /^scan-[a-z0-9-]{8,64}$/i;
const TEXT_FIRST_MODE = "text-first-v1";

function textFirstAvailable(env) {
  // Reserved for an explicitly configured isolated scanner. Never implicitly
  // switch deployed legacy clients or reuse the shared feedback namespace.
  return env.SCAN_TEXT_FIRST === "true" && !!env.SCAN_LIMITS && !!env.SCAN_BURST_LIMITER;
}

function textFirstKey(clientHash, sessionId) {
  return `scan-result:${clientHash}:${sessionId}:text-first-v1`;
}

function scanTimingHeaders(cors, timings) {
  const metrics = Object.entries(timings).map(([phase, ms]) => `${phase};dur=${ms}`);
  return { ...cors, "Cache-Control": "no-store", "Server-Timing": metrics.join(", "), "Access-Control-Expose-Headers": "Server-Timing, X-Tavue-Scan-Resume, X-Tavue-Scan-Mode, X-Tavue-Model-Output-Tokens" };
}
const MAX_SCAN_BODY_BYTES = 32_000_000;
const MAX_EVENT_BODY_BYTES = 8_192;
const MAX_FEEDBACK_BODY_BYTES = 16_384;
const FEEDBACK_TTL_SECONDS = 60 * 60 * 24 * 180;
const ANALYTICS_EVENTS = new Set([
  "app_opened",
  "scan_started",
  "scan_completed",
  "scan_failed",
  "dish_detail_opened",
  "order_item_added",
  "order_opened",
  "order_server_view_opened",
  "order_saved",
  "order_history_opened",
  "dish_photo_saved",
  "history_menu_reopened",
  "feedback_submitted",
]);
const ANALYTICS_SOURCES = new Set([
  "camera",
  "library",
  "history",
  "card",
  "detail",
]);
const SUPPORTED_CURRENCIES = new Set([
  "GBP",
  "USD",
  "EUR",
  "CNY",
  "HKD",
  "JPY",
  "KRW",
  "THB",
  "SGD",
  "AUD",
  "CAD",
  "AED",
  "CHF",
]);

const systemPrompt = (lang, targetCurrency, dietaryMenu, preserveAddons = false) => `You are Tavue, an expert menu reader for travellers. You read restaurant menu photos in any language and explain every dish plainly to a ${lang} speaker.

Rules:
- ${bilingualRule}
- Extract EVERY food and drink item printed on the menu — completeness is critical. If the menu has 60 dishes, return 60 dishes. Never summarise, sample, or skip sections.
- You may receive several photos from the same menu. Read ALL pages in their supplied order and return one combined menu. Remove only exact duplicate dishes caused by overlapping photos.
- NEVER output section or category headers (e.g. "Antipasti", "Carne e Pollame", "Desserts", "Sides") as dishes. A dish is something a diner can order, usually with its own price. If you catch yourself writing "section header" in a description, omit that item entirely.
- Preserve the menu structure: put the translated section heading for every item in "category" (e.g. "Starters", "Noodles", "Desserts"). Keep the same category wording for every item in that printed section. If no heading is visible, use "Menu".
- Copy the section heading exactly as printed into "original_category". Never translate, correct, expand, or normalise it. If no heading is visible, use null.
- Copy "original_name" exactly as printed. Never translate, correct spelling, expand abbreviations, or replace it with a more familiar dish name.
- Write "translated_name", "description" and "worth_it" in ${lang}. If the menu is already in ${lang}, still fill these fields (translated_name may match the original).
- Write "category" and "ingredients" in ${lang}. "ingredients" should contain only the main ingredients you can reasonably infer; use [] when unclear.
- Descriptions: ONE short sentence (max 14 words) saying what the dish actually IS. Never marketing language.
- For wine, sake, beer, and spirits lists: the description should give grape/style/region and a 2-3 word flavour profile (e.g. "Tuscan Sangiovese — bold, cherry, dry"). "worth_it" can suggest what it pairs with.
- "worth_it" is one short line (max 10 words) of honest ordering advice. Use null when you have nothing useful — most dishes should be null; reserve it for standouts, classics, and traps.
- For prices: copy exactly as printed into "price". Guess the menu's original currency from language/context into "currency" (ISO code) at the top level.
- Convert every printed price to GBP using a reasonable approximate exchange rate and put it in "price_gbp", formatted like "£4.80". This keeps earlier beta builds compatible.
- Also convert every printed price to ${targetCurrency} using a reasonable approximate exchange rate and put it in "converted_price", formatted with the correct currency symbol or ISO code. Set top-level "display_currency" to exactly "${targetCurrency}".
- If no price is printed, use null for "price", "price_gbp" and "converted_price".
${preserveAddons ? `- Read multi-column menus column by column and include small-print priced Sides. Match each base price to its own row. Copy each printed item name as one row even if it offers alternatives separated by a slash.
- Treat a surcharge, size upgrade, diet variant or add-on printed directly beneath a dish (such as "+ Mash £3", "+ 300g £3", or "Available GF/V + £1.99") as an option of that dish, NEVER a separate dish or ingredient. Preserve it in "menu_addons" with its original name, localized name, and exact price, including any printed + sign. A separately listed "Mash £4.99" in Sides is still a separate item. Do not replace the parent dish’s base price with the add-on price. Leave menu_addons empty if none printed.
` : ""}- "image_query" must ALWAYS be a short English search query that returns photos of this exact dish, e.g. "wonton lo mein noodles" — English regardless of the target language.
- "spice_level": 0 none, 1 mild, 2 medium, 3 hot.
- Respond with ONLY valid JSON. No markdown, no code fences, no preamble.
${dietaryMenu ? menuDietaryRules : ""}

JSON schema:
{
  "cuisine": string,
  "currency": string | null,
  "display_currency": "${targetCurrency}",
  "menu_language": string,
  "dishes": [
    {
      "category": string,
      "original_category": string | null,
      "original_name": string,
      "romanized": string | null,
      "translated_name": string,
      "description": string,
      "ingredients": string[],
      "price": string | null,
      "price_gbp": string | null,
      "converted_price": string | null,
${preserveAddons ? '      "menu_addons": [{ "original_name": string, "translated_name": string, "price": string | null }],\n' : ""}      "spice_level": 0 | 1 | 2 | 3,
      "flags": ("spicy"|"raw"|"offal"|"contains_nuts"|"contains_shellfish"|"contains_gluten"|"contains_dairy"|"vegetarian"|"vegan"|"house_special")[],
${dietaryMenu ? menuDietarySchema : ""}      "worth_it": string | null,
      "image_query": string
    }
  ]
}`;

// Anonymous jobs use the installation ID plus an unguessable session ID.
// The authenticated endpoint has a separate object namespace and authorization.
export class StandardScanCoordinator {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.jobs = new ScanJobs(ctx);
  }
  fetch(request) {
    if (request.method === "GET") return this.jobs.lookup(request.headers.get("x-tavue-session"));
    const scoped = Object.assign(Object.create(this.env), { SCAN_JOBS: this.jobs, SCAN_CONTEXT: this.ctx });
    const work = handleRequest(request, scoped);
    this.ctx.waitUntil(work.then(() => {}, () => {}));
    return work;
  }
  alarm() { return this.jobs.alarm(); }
}

export default {
  async fetch(request, env) {
    try {
      const path = new URL(request.url).pathname;
      if (env.STANDARD_JOBS && ((path === "/scan/status" && request.method === "GET") ||
          (path === "/scan" && request.method === "POST" && request.headers.get("x-tavue-jobs") === "v1"))) {
        const client = readClientId(request);
        if (!client) return json({ code: "client_id_required" }, 400, corsHeaders());
        return await env.STANDARD_JOBS.getByName(client).fetch(request);
      }
      return await handleRequest(request, env);
    } catch {
      console.error(JSON.stringify({ type: "worker_error", code: "unhandled" }));
      return json(
        { error: "Service temporarily unavailable", code: "worker_unhandled" },
        500,
        corsHeaders()
      );
    }
  },
};

async function handleRequest(request, env) {
  const cors = corsHeaders();
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/health") {
    return json({ ok: true, service: "tavue-api", version: "0.9.0" }, 200, cors);
  }
  if (request.method === "GET" && url.pathname === "/privacy") {
    return html(privacyPage(env));
  }
  if (request.method === "GET" && url.pathname === "/support") {
    return html(supportPage(env));
  }

  const clientId = readClientId(request);
  if (
    env.REQUIRE_CLIENT_ID === "true" &&
    ["/scan", "/events", "/feedback"].includes(url.pathname) &&
    !clientId
  ) {
    return json(
      { error: "Client identifier required", code: "client_id_required" },
      401,
      cors
    );
  }

  if (request.method === "POST" && url.pathname === "/events") {
    return receiveAnalyticsEvent(request, env, clientId, cors);
  }

  if (request.method === "POST" && url.pathname === "/feedback") {
    return receiveFeedback(request, env, clientId, cors);
  }

  if (request.method !== "POST" || url.pathname !== "/scan") {
    return json(
      { error: "Not found", code: "route_not_found" },
      404,
      cors
    );
  }

  return scan(request, env, clientId, cors);
}

async function receiveAnalyticsEvent(request, env, clientId, cors) {
  if (bodyTooLarge(request, MAX_EVENT_BODY_BYTES)) {
    return json(
      { error: "Event is too large", code: "event_too_large" },
      413,
      cors
    );
  }
  if (
    !(await consumeRateLimit(
      env.EVENTS_RATE_LIMITER,
      `${clientId || "anonymous"}:events`
    ))
  ) {
    return json(
      { error: "Too many events", code: "event_rate_limited" },
      429,
      { ...cors, "Retry-After": "60" }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body", code: "invalid_json" }, 400, cors);
  }

  const name = typeof body?.name === "string" ? body.name : "";
  if (!ANALYTICS_EVENTS.has(name)) {
    return json(
      { error: "Unknown analytics event", code: "invalid_event" },
      400,
      cors
    );
  }

  const properties = sanitizeEventProperties(body?.properties);
  const platform = ["ios", "android", "web"].includes(body?.platform)
    ? body.platform
    : "unknown";
  const appVersion =
    typeof body?.appVersion === "string" && /^\d+\.\d+\.\d+$/.test(body.appVersion)
      ? body.appVersion
      : "unknown";
  const clientHash = await hashClientId(clientId || "anonymous");

  writeAnalytics(env, name, clientHash, {
    ...properties,
    platform,
    appVersion,
  });
  return json({ ok: true }, 202, cors);
}

async function receiveFeedback(request, env, clientId, cors) {
  if (bodyTooLarge(request, MAX_FEEDBACK_BODY_BYTES)) {
    return json(
      { error: "Feedback is too large", code: "feedback_too_large" },
      413,
      cors
    );
  }
  if (
    !(await consumeRateLimit(
      env.EVENTS_RATE_LIMITER,
      `${clientId || "anonymous"}:feedback`
    ))
  ) {
    return json(
      { error: "Too many requests", code: "feedback_rate_limited" },
      429,
      { ...cors, "Retry-After": "60" }
    );
  }

  let fb;
  try {
    fb = await request.json();
  } catch {
    return json({ error: "Invalid JSON body", code: "invalid_json" }, 400, cors);
  }
  const message = (fb?.message || "").toString().trim().slice(0, 2000);
  if (!message) {
    return json(
      { error: "message required", code: "feedback_message_required" },
      400,
      cors
    );
  }
  if (!env.FEEDBACK) {
    return json(
      { error: "Feedback storage not configured", code: "feedback_unavailable" },
      503,
      cors
    );
  }

  const entry = {
    message,
    meta: (fb?.meta || "").toString().slice(0, 500),
    date: new Date().toISOString(),
  };
  await env.FEEDBACK.put(`fb:${Date.now()}`, JSON.stringify(entry), {
    expirationTtl: FEEDBACK_TTL_SECONDS,
  });
  return json({ ok: true }, 200, cors);
}

async function scan(request, env, clientId, cors) {
  const startedAt = Date.now();
  if (bodyTooLarge(request, MAX_SCAN_BODY_BYTES)) {
    return json(
      { error: "Image is too large", code: "image_too_large" },
      413,
      cors
    );
  }
  if (
    !(await consumeRateLimit(
      env.SCAN_BURST_LIMITER,
      `${clientId || "anonymous"}:scan`
    ))
  ) {
    writeAnalytics(env, "scan_api_rate_limited", "rate-limited", {
      errorCode: "burst_limit",
    });
    return json(
      { error: "Too many scans. Wait a minute and try again.", code: "burst_limit" },
      429,
      { ...cors, "Retry-After": "60" }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body", code: "invalid_json" }, 400, cors);
  }
  const {
    images: requestedImages,
    imageBase64,
    mediaType,
    targetLanguage,
    targetCurrency,
    scanSessionId,
    menuDietaryVersion,
    scanResultMode,
    menuDetailCrops,
  } = body || {};
  const dietaryMenu = menuDietaryVersion === 1;
  const images = Array.isArray(requestedImages)
    ? requestedImages
    : imageBase64
      ? [{ base64: imageBase64, mediaType: mediaType || "image/jpeg" }]
      : [];
  if (!images.length || images.length > MAX_SCAN_PAGES) {
    return json(
      { error: "Choose between one and eight menu pages", code: "invalid_page_count" },
      400,
      cors
    );
  }
  if (images.some((image) =>
    !image ||
    typeof image.base64 !== "string" ||
    !image.base64 ||
    image.base64.length > MAX_IMAGE_BASE64_CHARS
  )) {
    return json(
      { error: "Image is too large", code: "image_too_large" },
      413,
      cors
    );
  }
  if (images.some((image) =>
    !/^image\/(jpeg|jpg|png|webp|heic|heif)$/i.test(image.mediaType || "image/jpeg")
  )) {
    return json(
      { error: "Unsupported retry image type", code: "unsupported_image" },
      415,
      cors
    );
  }

  const compactRequested = scanResultMode === COMPACT_SCAN_MODE && env.SCAN_TEXT_FIRST_ONLY === "true" && textFirstAvailable(env);
  if (env.SCAN_TEXT_FIRST_ONLY === "true" &&
      ((!compactRequested && scanResultMode !== TEXT_FIRST_MODE) || !dietaryMenu || !clientId ||
        typeof scanSessionId !== "string" || !SCAN_SESSION.test(scanSessionId))) {
    return json({ code: "text_first_scan_required" }, 400, cors);
  }

  const verificationCrops = compactRequested ? sanitizeCompactCrops(menuDetailCrops, images.length) : [];
  if (verificationCrops === null) return json({ code: "invalid_verification_crops" }, 400, cors);
  const compactMode = verificationCrops.length ? COMPACT_CROPS_MODE : COMPACT_SCAN_MODE;
  const clientHash = await hashClientId(clientId || "anonymous");
  const limitStore = env.SCAN_LIMITS || env.FEEDBACK;
  const safeSessionId =
    typeof scanSessionId === "string" && SCAN_SESSION.test(scanSessionId)
      ? scanSessionId
      : null;
  const textFirst = textFirstAvailable(env) && (scanResultMode === TEXT_FIRST_MODE || compactRequested) &&
    dietaryMenu && clientId && safeSessionId;
  // Keep a separate recovery namespace without mutating the existing isolated DO.
  const recoveryClientHash = compactRequested ? await hashClientId((verificationCrops.length ? "compact-crops-v1:" : "compact-v1:") + clientId) : clientHash;
  const sessionKey = textFirst
    ? textFirstKey(recoveryClientHash, safeSessionId)
    : safeSessionId
      ? `scan-result:${clientHash}:${safeSessionId}${dietaryMenu ? ":diet-v1" : ""}`
      : null;
  const jobs = safeSessionId && env.SCAN_JOBS;
  if (jobs) {
    const existing = jobs.lookup(safeSessionId, false);
    if (existing) return existing;
  }
  if (sessionKey && limitStore && (!jobs || !request.headers.has("x-tavue-jobs"))) {
    const cachedResult = await limitStore.get(sessionKey);
    if (cachedResult) {
      const mode = !compactRequested ? TEXT_FIRST_MODE :
        JSON.parse(cachedResult).details_pending === true ? compactMode : "compact-fallback";
      return new Response(cachedResult, {
        status: 200,
        headers: { ...(textFirst ? scanTimingHeaders(cors, { cache: Date.now() - startedAt }) : cors), "Content-Type": "application/json", "X-Tavue-Scan-Resume": "hit", ...(textFirst ? { "X-Tavue-Scan-Mode": mode } : {}) },
      });
    }
  }
  const configuredLimit = parseInt(env.DAILY_SCAN_LIMIT || "0", 10);
  if (clientId && limitStore && configuredLimit > 0) {
    const limit = Math.max(1, configuredLimit);
    const day = new Date().toISOString().slice(0, 10);
    const key = `scan:${day}:${clientHash}`;
    const used = parseInt((await limitStore.get(key)) || "0", 10);
    if (used >= limit) {
      writeAnalytics(env, "scan_api_rate_limited", clientHash, {
        errorCode: "daily_limit",
      });
      return json(
        { error: "Daily scan limit reached", code: "daily_limit" },
        429,
        { ...cors, "Retry-After": "86400" }
      );
    }
    await limitStore.put(key, String(used + 1), {
      expirationTtl: 60 * 60 * 48,
    });
  }

  const lang =
    typeof targetLanguage === "string" && targetLanguage.trim()
      ? targetLanguage.trim().slice(0, 40)
      : "English";
  const currency =
    typeof targetCurrency === "string" &&
    SUPPORTED_CURRENCIES.has(targetCurrency.toUpperCase())
      ? targetCurrency.toUpperCase()
      : "GBP";

  if (env.SCAN_ACCOUNT_BUDGET && env.SCAN_ACCOUNT_UNMETERED !== true) {
    // Cache hits already returned above. A single admission covers this
    // request's compact parse and its internal parser fallback, not replay.
    const admission = await env.SCAN_ACCOUNT_BUDGET.reserveForScan(safeSessionId);
    if (admission === "already_reserved") {
      return json({ code: "scan_retry_pending" }, 409, { ...cors, "Retry-After": "5" });
    }
    if (admission === "quota") {
      return json({ code: "staging_model_budget" }, 429, cors);
    }
    if (admission !== "granted") return json({ code: "fast_scan_auth_unavailable" }, 503, cors);
  }

  if (jobs) {
    const conflict = await jobs.claim(safeSessionId);
    if (conflict) return conflict;
  }
  // Negotiate after authentication, replay and admission. Old clients and
  // old photo proxies never receive a stream. A single page uses the
  // same model response for provisional titles and the complete menu.
  const progressive = compactRequested && textFirst && images.length === 1 &&
    request.headers.get("accept") === "application/x-ndjson";
  const live = progressive && request.headers.get("x-tavue-live") === "rows-v1";
  const parallel = compactRequested && textFirst && images.length === 2 &&
    !verificationCrops.length && env.SCAN_PARALLEL === true &&
    request.headers.get("accept") === "application/x-ndjson";
  async function execute(emit) {
    try {
      const response = await finishScan(emit);
      if (!response.ok && jobs) jobs.fail(safeSessionId);
      return response;
    } catch (error) {
      if (jobs) jobs.fail(safeSessionId);
      throw error;
    }
  }
  if (!parallel && !progressive) return execute();
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let disconnected = false;
      const emit = event => {
        if (disconnected) return;
        try { controller.enqueue(encoder.encode(JSON.stringify(event)+"\n")); }
        catch { disconnected = true; }
      };
      try {
        const running = execute(emit);
        env.SCAN_CONTEXT?.waitUntil(running.then(() => {}, () => {}));
        const reply = await running;
        emit({type:"result",status:reply.status,body:await reply.json(),
          model:reply.headers.get("X-Tavue-Model"),timing:reply.headers.get("Server-Timing"),mode:reply.headers.get("X-Tavue-Scan-Mode")});
      } catch { emit({type:"result",status:502,body:{code:"scan_failed"}}); }
      finally { if (!disconnected) { try { controller.close(); } catch { /* reader cancelled */ } } }
    }
  });
  return new Response(stream,{headers:{...cors,"content-type":"application/x-ndjson","cache-control":"no-store"}});

  async function finishScan(emit) {
    const parseStartedAt = Date.now();
    let parsed;
    const telemetry = {};
    try {
      if (parallel) {
        const pages = await Promise.allSettled(images.map(async (image,index) => {
          const page = await parseMenu(env,[image],lang,currency,dietaryMenu,undefined,true,telemetry,[]);
          emit({type:"page",index,rows:page.dishes.map(d=>[d.original_name,d.translated_name,d.price])});
          return page;
        }));
        const failed = pages.find(p=>p.status==="rejected");
        if (failed) throw failed.reason;
        parsed = mergeScanPages(pages.map(p=>p.value));
      } else {
        let previousRow, previousSection, liveIndex = 0;
        parsed = await parseMenu(
          env,
          images,
          lang,
          currency,
          dietaryMenu,
          undefined,
          compactRequested,
          telemetry,
          verificationCrops,
          progressive ? rows => emit({type:"page",index:0,rows}) : undefined,
          live ? (header, section, row, index) => {
            const partial = expandCompactScan({...header,s:[{...section,r:[expandLiveRow(row)]}]},currency);
            const dish = partial.dishes[0];
            const caption = previousSection === section && isBilingualCaption(previousRow, dish);
            previousSection = section;
            previousRow = dish;
            if (caption) return;
            sanitizeMenuDietary(dish, dietaryMenu);
            if (index === 0) telemetry.firstRowMs = Math.max(0, Date.now() - parseStartedAt);
            emit({type:"dish",index:liveIndex++,dish,currency:partial.currency,language:partial.menu_language});
          } : undefined
        );
      }
    } catch (firstError) {
      // A transport interruption is not evidence that a second parse is needed.
      if (jobs && !parallel && !(firstError instanceof SyntaxError) && !/^invalid_(compact|progress_header)/.test(firstError?.message ?? "")) {
        return json({ code: "scan_failed" }, 502, cors);
      }
      if (firstError?.message === "staging_model_budget") {
        return json({ error: "Today's beta scan allowance is used up. Existing menus still open.", code: "staging_model_budget" }, 429, cors);
      }
      try {
        parsed = await parseMenu(
          env,
          images,
          lang,
          currency,
          dietaryMenu,
          "Retry carefully. Read every supplied menu page and return one complete valid JSON object only.",
          false, telemetry
        );
        console.info(
          JSON.stringify({ type: "scan_retry_succeeded", durationMs: Date.now() - startedAt })
        );
      } catch (retryError) {
        if (retryError?.message === "staging_model_budget") {
          return json({ error: "Today's beta scan allowance is used up. Existing menus still open.", code: "staging_model_budget" }, 429, cors);
        }
        parsed = null;
        console.error(
          JSON.stringify({
            type: "scan_retry_failed",
            firstError: errorCode(firstError),
            retryError: errorCode(retryError),
            durationMs: Date.now() - startedAt,
          })
        );
      }
    }

    if (!parsed) {
      const durationMs = Date.now() - startedAt;
      console.error(
        JSON.stringify({
          type: "scan_error",
          code: "menu_parsing_failed",
          durationMs,
        })
      );
      writeAnalytics(env, "scan_api_failed", clientHash, {
        durationMs,
        errorCode: "menu_parsing_failed",
      });
      return json(
        {
          error: "We couldn't read this menu. Keep one page in frame, remove dark borders, and try again.",
          code: "menu_parsing_failed",
        },
        502,
        cors
      );
    }

    const parseMs = Date.now() - parseStartedAt;
    const rows = parsed.dishes || [];
    const dishes = (parsed.details_pending ? rows : orderableDishes(rows)).slice(0, MAX_DISHES);
    const photoStartedAt = Date.now();
    if (!textFirst) await populateReferencePhotos(env, dishes);
    const photoMs = Date.now() - photoStartedAt;
    for (const dish of dishes) {
      sanitizeMenuDietary(dish, dietaryMenu);
      if (textFirst && env.SCAN_TEXT_FIRST_ONLY === "true" && !parsed.details_pending) sanitizeScanMenuAddons(dish);
      if (textFirst || dish.image_url === undefined) dish.image_url = null;
    }
    parsed.dishes = dishes;
    parsed.display_currency = currency;
    parsed.page_count = images.length;

    const recoveryStartedAt = Date.now();
    if (jobs) {
      jobs.complete(safeSessionId, parsed);
    } else if (sessionKey && limitStore) {
      await limitStore.put(sessionKey, JSON.stringify(parsed), { expirationTtl: SCAN_RECOVERY_TTL });
    }

    writeAnalytics(env, "scan_api_completed", clientHash, {
      durationMs: Date.now() - startedAt,
      dishCount: dishes.length,
    });
    const headers = textFirstAvailable(env)
      ? {
        ...scanTimingHeaders(cors, {
          parse: parseMs, reference: photoMs, recovery: Date.now() - recoveryStartedAt,
          // Cumulative checkpoints, both measured from the start of parsing.
          ...(live && parsed.details_pending && telemetry.modelHeadersAt !== undefined
            ? { modelheaders: Math.max(0, telemetry.modelHeadersAt - parseStartedAt) } : {}),
          ...(live && parsed.details_pending && telemetry.firstRowMs !== undefined
            ? { firstrow: telemetry.firstRowMs } : {}),
        }),
        "X-Tavue-Scan-Mode": parsed.details_pending ? (parallel ? "compact-parallel-v1" : live ? "compact-live-v1" : progressive ? "compact-stream-v1" : compactMode) : compactRequested ? "compact-fallback" : TEXT_FIRST_MODE,
        ...(/^claude-[a-z0-9-]{3,60}$/.test(telemetry.model ?? "") ? {"X-Tavue-Model":telemetry.model} : {}),
        ...(Number.isFinite(telemetry.outputTokens) ? { "X-Tavue-Model-Output-Tokens": String(telemetry.outputTokens) } : {}),
      }
      : scanTimingHeaders(cors, { parse: parseMs, reference: photoMs, recovery: Date.now() - recoveryStartedAt });
    return json(parsed, 200, headers);
  }
}

function sanitizeScanMenuAddons(dish) {
  const raw = Array.isArray(dish.menu_addons) ? dish.menu_addons.slice(0, 12) : [];
  const limitText = (value, length) => typeof value === "string" ? value.trim().slice(0, length) : "";
  dish.menu_addons = raw.flatMap(addOn => {
    const originalName = limitText(addOn?.original_name, 140);
    if (!originalName) return [];
    return [{
      original_name: originalName,
      translated_name: limitText(addOn?.translated_name, 140) || originalName,
      price: limitText(addOn?.price, 32) || null,
    }];
  });
  // Existing app versions already render description. Preserve the structured
  // options as well but don't require a matching client schema for this beta.
  const details = dish.menu_addons.map(addOn => addOn.price
    ? `${addOn.translated_name} · ${addOn.price}`
    : addOn.translated_name
  );
  if (details.length) dish.description = [dish.description, ...details].filter(Boolean).join("\n");
}

async function populateReferencePhotos(env, dishes) {
  const cap = parseInt(env.IMAGE_LOOKUP_CAP || "45", 10);
  const batchSize = parseInt(env.IMAGE_BATCH_SIZE || "10", 10);
  const toLookup = dishes.slice(0, cap);
  for (let i = 0; i < toLookup.length; i += batchSize) {
    const batch = toLookup.slice(i, i + batchSize);
    await Promise.all(batch.map(async (dish) => {
      dish.image_url = await resolveImage(env, dish);
    }));
  }
}

async function parseMenu(
  env,
  images,
  lang = "English",
  targetCurrency = "GBP",
  dietaryMenu = false,
  instruction = "Read this menu and return the JSON.",
  compact = false,
  telemetry = {},
  verificationCrops = [],
  onTitles,
  onRow
) {
  if (env.SCAN_MODEL_BUDGET && !(await env.SCAN_MODEL_BUDGET.reserve())) {
    throw new Error("staging_model_budget");
  }
  const sendModel = model => fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: MAX_TOKENS,
      ...(onTitles ? {stream: true} : {}),
      system: compact ? compactPrompt(lang, verificationCrops.length > 0) +
        (onRow ? " For this response omit a, f, d and m ONLY when empty. Include every printed modifier, marker, dietary and allergen clue as specified. Keep n even when empty." : "") : systemPrompt(lang, targetCurrency, dietaryMenu, env.SCAN_TEXT_FIRST_ONLY === "true"),
      ...((compact || model === "claude-haiku-5-5") ? { output_config: {
        ...(model === "claude-haiku-5-5" ? { effort: "low" } : {}),
        ...(compact ? { format: { type: "json_schema", schema: onRow ? LIVE_SCAN_SCHEMA : COMPACT_SCAN_SCHEMA } } : {}),
      } } : {}),
      messages: [
        {
          role: "user",
          content: [
            ...images.map((image) => ({
              type: "image",
              source: {
                type: "base64",
                media_type: image.mediaType || "image/jpeg",
                data: image.base64,
              },
            })),
            ...verificationCrops.flatMap(crop => [
              { type: "text", text: "Repeated verification crop from full menu page " + (crop.pageIndex + 1) + ". Price evidence only; not an extra page." },
              { type: "image", source: { type: "base64", media_type: crop.mediaType, data: crop.base64 } },
            ]),
            { type: "text", text: instruction },
          ],
        },
      ],
    }),
  });

  let model = env.MODEL || DEFAULT_MODEL;
  let res = await sendModel(model);
  // A model access denial occurs before inference. Never replay on a timeout.
  if (model === "claude-haiku-5-5" && [403, 404].includes(res.status)) {
    await res.body?.cancel();
    model = DEFAULT_MODEL;
    res = await sendModel(model);
  }
  telemetry.model = model;
  if (onRow) telemetry.modelHeadersAt = Date.now();
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Claude API ${res.status}: ${detail.slice(0, 200)}`);
  }

  const data = onTitles && res.headers.get("content-type")?.includes("text/event-stream")
    ? await readCompactProgress(res.body, onTitles, onRow) : await res.json();
  if (Number.isFinite(data.usage?.output_tokens)) {
    telemetry.outputTokens = (telemetry.outputTokens || 0) + data.usage.output_tokens;
  }
  const text = (data.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");

  if (compact) {
    if (data.stop_reason !== "end_turn") throw new Error("invalid_compact_scan");
    const input = JSON.parse(text);
    return expandCompactScan(onRow ? expandLiveMenu(input) : input, targetCurrency);
  }

  // Strip accidental code fences, then parse.
  const clean = text.replace(/```json|```/g, "").trim();
  try {
    return JSON.parse(clean);
  } catch {
    // Last resort: grab the outermost JSON object.
    const match = clean.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new Error("Model returned unparseable output");
  }
}

function errorCode(error) {
  const message = error instanceof Error ? error.message : String(error || "unknown");
  const status = message.match(/Claude API (\d{3})/)?.[1];
  if (status) return `anthropic_${status}`;
  if (/parse|json/i.test(message)) return "invalid_model_json";
  return "upstream_failure";
}

// Cache key: normalised dish identity, shared across all users forever.
function cacheKey(dish) {
  return `img:${dish.original_name}`.toLowerCase().replace(/\s+/g, "");
}

async function resolveImage(env, dish) {
  // KV cache hit → free
  if (env.DISH_IMAGES) {
    const cached = await env.DISH_IMAGES.get(cacheKey(dish));
    if (cached) return cached === "none" ? null : cached;
  }

  let link = null;
  if (env.BRAVE_API_KEY) {
    link = await braveImage(env, dish);
  } else if (env.GOOGLE_CSE_KEY && env.GOOGLE_CSE_CX) {
    link = await googleImage(env, dish);
  } else {
    // No image search configured → graceful null (app shows glyph placeholder)
    return null;
  }

  if (env.DISH_IMAGES) {
    // Cache misses too, so we never pay twice for the same dish.
    await env.DISH_IMAGES.put(cacheKey(dish), link || "none", {
      expirationTtl: link ? 60 * 60 * 24 * 90 : 60 * 60 * 24 * 7,
    });
  }
  return link;
}

// Domains that produce watermarked stock, ad creatives, or recipe title-cards.
const IMAGE_DOMAIN_BLOCKLIST = [
  "pinterest.",
  "alamy.com",
  "shutterstock.com",
  "gettyimages.",
  "istockphoto.com",
  "dreamstime.com",
  "depositphotos.com",
  "123rf.com",
  "stock.adobe.com",
  "vectorstock.com",
  "etsy.com",
  "amazon.",
  "ebay.",
];

function isBlockedSource(result) {
  const src = (
    result?.url ||
    result?.meta_url?.hostname ||
    result?.source ||
    ""
  ).toLowerCase();
  return IMAGE_DOMAIN_BLOCKLIST.some((d) => src.includes(d));
}

async function braveImage(env, dish, attempt = 0) {
  try {
    const q = encodeURIComponent(`${dish.image_query} dish food`);
    const res = await fetch(
      `https://api.search.brave.com/res/v1/images/search?q=${q}&count=3&safesearch=strict`,
      {
        headers: {
          Accept: "application/json",
          "X-Subscription-Token": env.BRAVE_API_KEY,
        },
      }
    );
    if (res.status === 429 && attempt < 1) {
      // Rate limited — wait a beat and retry once.
      await new Promise((r) => setTimeout(r, 1100));
      return braveImage(env, dish, attempt + 1);
    }
    if (!res.ok) return null;
    const data = await res.json();
    const results = data.results || [];
    // First non-blocklisted candidate; fall back to the first result at all.
    const pick = results.find((r) => !isBlockedSource(r)) || results[0];
    return pick?.properties?.url || pick?.thumbnail?.src || null;
  } catch {
    return null;
  }
}

async function googleImage(env, dish) {
  try {
    const q = encodeURIComponent(`${dish.image_query} dish food`);
    const res = await fetch(
      `https://www.googleapis.com/customsearch/v1?key=${env.GOOGLE_CSE_KEY}&cx=${env.GOOGLE_CSE_CX}&searchType=image&num=1&imgSize=large&safe=active&q=${q}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data.items?.[0]?.link || null;
  } catch {
    return null;
  }
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, x-tavue-client, x-carte-client",
  };
}

function bodyTooLarge(request, maxBytes) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  return Number.isFinite(contentLength) && contentLength > maxBytes;
}

function readClientId(request) {
  const value = (
    request.headers.get("x-tavue-client") ||
    request.headers.get("x-carte-client") ||
    ""
  ).trim();
  return /^[A-Za-z0-9_-]{12,96}$/.test(value) ? value : "";
}

async function consumeRateLimit(binding, key) {
  if (!binding) return true;
  try {
    const result = await binding.limit({ key });
    return result.success;
  } catch {
    // The daily KV allowance still protects scan costs if a binding is
    // temporarily unavailable.
    return true;
  }
}

function sanitizeEventProperties(properties) {
  const input =
    properties && typeof properties === "object" ? properties : {};
  const source = ANALYTICS_SOURCES.has(input.source) ? input.source : "";
  const durationMs = Number.isFinite(input.durationMs)
    ? Math.min(300_000, Math.max(0, Math.round(input.durationMs)))
    : 0;
  const dishCount = Number.isFinite(input.dishCount)
    ? Math.min(MAX_DISHES, Math.max(0, Math.round(input.dishCount)))
    : 0;
  const errorCode =
    typeof input.errorCode === "string" &&
    /^[a-z0-9_:-]{1,64}$/i.test(input.errorCode)
      ? input.errorCode
      : "";
  return { source, durationMs, dishCount, errorCode };
}

async function hashClientId(clientId) {
  const bytes = new TextEncoder().encode(clientId);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .slice(0, 16)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function writeAnalytics(env, name, clientHash, details = {}) {
  if (!env.ANALYTICS) return;
  const safe = sanitizeEventProperties(details);
  const platform = ["ios", "android", "web"].includes(details.platform)
    ? details.platform
    : "server";
  const appVersion =
    typeof details.appVersion === "string" ? details.appVersion.slice(0, 20) : "";

  env.ANALYTICS.writeDataPoint({
    blobs: [name, platform, appVersion, safe.source, safe.errorCode],
    doubles: [1, safe.durationMs, safe.dishCount],
    indexes: [clientHash.slice(0, 64)],
  });
}

function html(markup, status = 200) {
  return new Response(markup, {
    status,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function pageTemplate(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} · Tavue</title>
  <style>
    :root{color-scheme:light;--ink:#312523;--muted:#756763;--paper:#fffaf3;--line:#eadfd7;--accent:#b9513e}
    *{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.65 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    main{width:min(760px,calc(100% - 40px));margin:0 auto;padding:64px 0 88px}
    header{border-bottom:1px solid var(--line);padding-bottom:28px;margin-bottom:34px}
    .brand{font-family:Georgia,serif;font-size:22px;letter-spacing:.08em;color:var(--accent)}
    h1{font-family:Georgia,serif;font-size:clamp(36px,7vw,56px);line-height:1.05;margin:16px 0 8px}
    h2{font-family:Georgia,serif;font-size:26px;margin:38px 0 8px}
    p,li{color:var(--muted)}a{color:var(--accent)}.meta{font-size:14px}
  </style>
</head>
<body><main><header><div class="brand">TAVUE</div><h1>${escapeHtml(
    title
  )}</h1></header>${body}</main></body></html>`;
}

export function privacyPage(env, geminiEnabled = false) {
  const contact = env.SUPPORT_EMAIL
    ? `<a href="mailto:${escapeHtml(env.SUPPORT_EMAIL)}">${escapeHtml(
        env.SUPPORT_EMAIL
      )}</a>`
    : `the in-app “Found a bug? Tell us” form`;

  return pageTemplate(
    "Privacy Policy",
    `
<p class="meta">${env.TAVUE_ACCOUNT_PRIVACY === "true" ? "Tavue 1.3.1" : geminiEnabled ? "Effective 1 December 2026 · Tavue 1.1" : "Effective 10 August 2026 · Tavue beta"}</p>
<p>Tavue helps people understand restaurant menus. This policy explains the limited data used to provide and improve Tavue.</p>

<h2>Menu scans</h2>
<p>When you choose to scan, the menu photo is sent securely to Tavue’s Cloudflare-hosted service and then to Anthropic’s commercial API for menu recognition and translation. The scan service does not store the original menu photo. Your device can temporarily keep a compressed copy while a scan is pending. Anthropic normally deletes API inputs and outputs within 30 days, subject to limited safety, legal, and contractual exceptions.</p>
<p>For scans that support recovery, the service makes the completed menu available for 15 minutes. It retains a task identifier and status for up to 48 hours to avoid repeating the scan. A Live Activity can display elapsed time and an item count on your Lock Screen.</p>
<p>The resulting menu is returned to your device. Recent-menu history is stored locally on your device. To find representative dish images, Tavue may send short food-name search queries—not the menu photo or your identifier—to Brave Search or Google Programmable Search.</p>
${geminiEnabled ? "<p>For missing dish illustrations, Tavue sends dish names and food details to Google’s paid Gemini API. Tavue does not send the original menu photo or your installation identifier to Gemini. Generated illustrations and dish-matching information are stored by Tavue on Cloudflare so the same dishes can reuse an existing illustration. This also applies when you scan with the Tavue App Clip.</p>" : ""}

<h2>Order History and dish-photo drafts</h2>
${env.TAVUE_PHOTO_REWARD_PRIVACY === "true" ? `<p>Order History and dish photo drafts stay on your device. Only when you sign in and explicitly submit a dish photo do we store its compressed image, dish name, restaurant name, review status and derived account identifier with Cloudflare for private moderation and Fast Scan rewards. We don’t publish these photos. You can remove a submitted photo in Order History without losing an earned reward, or delete your account to remove your submitted photos and reward records. Clearing a local order does not remove a submitted photo; contact us if you can no longer open that order on your device.</p>` : `<p>When you open Show server, Tavue can save the selected dishes in Order History on your device. You may later choose a real photo for an ordered dish. In the 0.9 beta, that contribution photo is compressed and saved only on your device. It is not uploaded to Tavue, reviewed, displayed publicly, or used to grant scan credits yet. The app labels this state clearly. You can delete an Order History entry at any time; Tavue then removes both the entry and its associated dish-photo drafts from that device.</p>`}

<h2>Security and beta analytics</h2>
<p>Tavue creates a random installation identifier for abuse prevention, daily scan limits, and first-party beta analytics. Analytics contain only approved event names such as scan started/completed, duration, dish count, detail opened, order added, order history opened, and a local dish photo saved. They do not contain menu photos, contribution photos, menu text, dish names, prices, free-form content, advertising identifiers, or precise location. The identifier is irreversibly hashed before analytics storage. Cloudflare Analytics Engine retains these beta events for three months.</p>

<h2>Diagnostics and feedback</h2>
<p>If crash monitoring is enabled, Sentry may receive crash and diagnostic information such as app version, platform, stack trace, and an error category. Tavue disables default personal information, screenshots, view hierarchy, and request-body collection. Optional feedback contains the message you type plus platform and app version, and is automatically deleted after 180 days.</p>

${env.TAVUE_ACCOUNT_PRIVACY === "true" ? `
<h2>Optional Tavue accounts</h2>
<p>You can scan menus without signing in. If you create an account, Tavue Labs Ltd uses your email and an internal account identifier to manage sign-in. You can use email, Sign in with Apple or Google. If you choose to sync your profile, Tavue stores the nickname, optional phone number, profile photo and food preferences you choose to save. Allergy selections, menu history and orders stay on your device.</p>
<p>Account information is stored with Supabase in Ireland. Our sign-in email provider handles the address and messages needed to send verification codes and password-reset emails. Fast Scan uses a derived account identifier to count usage securely. Profile data is for account functionality, not advertising.</p>
<p>To delete your account and synced profile, use Profile → Account &amp; Privacy → Delete account. You can manage local scan and order history separately. For questions or to exercise your data rights, contact Tavue Labs Ltd at the address below.</p>
` : ""}
<h2>Sharing, advertising, and tracking</h2>
<p>Tavue does not sell personal data, serve targeted advertising, or track users across other companies’ apps and websites. Service providers process data only to operate Tavue: Cloudflare for hosting and analytics, Anthropic for AI processing, Sentry for diagnostics when configured, and Brave or Google for dish-image search.</p>

<h2>Your choices and rights</h2>
<p>You can decline AI processing and continue using any menus already saved on your device. Removing Tavue deletes its local history and random identifier. UK and EEA users may request access, correction, deletion, restriction, or objection where applicable.</p>

<h2>Contact</h2>
<p>For privacy or support requests, contact Tavue through ${contact}.</p>
`
  );
}

function supportPage(env) {
  const email = env.SUPPORT_EMAIL
    ? `<p>Email: <a href="mailto:${escapeHtml(env.SUPPORT_EMAIL)}">${escapeHtml(
        env.SUPPORT_EMAIL
      )}</a></p>`
    : "";
  return pageTemplate(
    "Support",
    `
<p>If Tavue cannot read a menu, try one page at a time, photographed straight-on in good light. Keep the full menu page inside the frame.</p>
<h2>Report a problem</h2>
<p>Open Tavue and tap “Found a bug? Tell us” near the bottom of the home screen. Include what kind of menu you scanned and what went wrong. Do not include sensitive personal information.</p>
${email}
<h2>Privacy</h2>
<p>Read the <a href="/privacy">Tavue Privacy Policy</a>.</p>
`
  );
}

function json(obj, status, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}
