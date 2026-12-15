import { scanActivity } from "./scanActivity";
import { serverTimingLines } from "./scanTiming";
import type { PageListener } from "./scanStream";
import { productionAccountChannel, productionFastScanOrigin, productionFastPhotoOrigin, testAccountChannel } from "./accountChannel";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState, Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { ScanResult } from "../types";
import { CurrencyCode } from "./currency";
import { getClientId } from "./identity";
import { accountConfigured, currentAccountSession } from "./accountAuth";
import { createSavedScan, persistSavedScan, type SavedScan } from "./history";
import { randomUUID } from "expo-crypto";
import { followScan } from "./followScan";
import { API_CLIENT_HEADER } from "../config";
import { PHOTO_PROCESSING_CONSENT_KEY, photoPreviewOrigin } from "./photoPreview";
import { compactScanCrops, compactScanEnabled, type CompactScanCropAttachment, type CompactScanLocalPage } from "./compactScanCrops";

// Set this to your deployed Cloudflare Worker URL after `wrangler deploy`,
// e.g. "https://dishlens-api.<your-subdomain>.workers.dev"
export const API_URL = "https://dishlens-api.jimcai416.workers.dev";

const INTERNAL_SCAN_ORIGIN = process.env.EXPO_PUBLIC_TAVUE_INTERNAL_SCAN_ORIGIN;
const PRODUCTION_SCAN_READY = productionAccountChannel
  && INTERNAL_SCAN_ORIGIN === productionFastScanOrigin && photoPreviewOrigin === productionFastPhotoOrigin;
const TEXT_FIRST_SCAN = process.env.EXPO_PUBLIC_TAVUE_SCAN_TEXT_FIRST === "1"
  && ((testAccountChannel && /^https:\/\/(?:[a-f0-9]{8}-dishlens-api|dietary-beta-dishlens-api)\.jimcai416\.workers\.dev$/.test(INTERNAL_SCAN_ORIGIN ?? ""))
    || PRODUCTION_SCAN_READY);
const FAST_SCAN_ACCOUNTS = TEXT_FIRST_SCAN && process.env.EXPO_PUBLIC_TAVUE_FAST_SCAN_ACCOUNTS === "1";
const TEXT_FIRST_PHOTO_PREVIEW = PRODUCTION_SCAN_READY ? productionFastPhotoOrigin : FAST_SCAN_ACCOUNTS
  ? "https://tavue-scan-account-photo-beta.jimcai416.workers.dev"
  : "https://tavue-scan-copy-photo-beta.jimcai416.workers.dev";
const LEGACY_PHOTO_PREVIEW = "https://tavue-gemini-preview.jimcai416.workers.dev";

const QUEUE_KEY = "tavue.scanQueue.v1";
const QUEUE_DIRECTORY = "tavue-scan-queue";
const RETRY_INTERVAL_MS = 15_000;
const MAX_RETRY_DELAY_MS = 5 * 60_000;

export class ScanError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status?: number,
    public readonly queuedId?: string
  ) {
    super(message);
    this.name = "ScanError";
  }
}

export type ScanPage = {
  base64: string;
  mediaType: string;
};

export type ScanProgressPhase = "prepare" | "request" | "finish";
type OnScanProgress = (phase: ScanProgressPhase) => void;

function throwIfScanAborted(signal?: AbortSignal) {
  if (!signal?.aborted) return;
  const error = new Error("Scan cancelled");
  error.name = "AbortError";
  throw error;
}

type QueuedScanPage = {
  uri: string;
  mediaType: string;
};

type RemoteScan = { fast: boolean; photos: boolean; account?: string; submittedAt: number };
type QueuedScanJob = {
  remote?: RemoteScan;
  id: string;
  sessionId: string;
  createdAt: string;
  targetLanguage: string;
  targetCurrency: CurrencyCode;
  pages: QueuedScanPage[];
  attemptCount: number;
  nextAttemptAt: number;
};

const activeJobs = new Set<string>();
let drainInFlight = false;

function createSessionId(): string {
  return "scan-" + randomUUID();
}

async function getQueue(): Promise<QueuedScanJob[]> {
  if (Platform.OS === "web") return [];
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    const parsed = raw ? (JSON.parse(raw) as QueuedScanJob[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function setQueue(queue: QueuedScanJob[]): Promise<void> {
  if (Platform.OS === "web") return;
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

// Queue writes can overlap when a previous scan finishes during a new upload.
let queueWrite = Promise.resolve();
function editQueue(change: (queue: QueuedScanJob[]) => QueuedScanJob[]) {
  const next = queueWrite.then(async () => setQueue(change(await getQueue())));
  queueWrite = next.catch(() => {});
  return next;
}

async function updateQueuedJob(
  jobId: string,
  update: (job: QueuedScanJob) => QueuedScanJob
): Promise<void> {
  await editQueue(queue => queue.map(job => job.id === jobId ? update(job) : job));
}

async function removeQueuedJob(jobId: string): Promise<void> {
  if (Platform.OS === "web") return;
  let job: QueuedScanJob | undefined;
  await editQueue(queue => {
    job = queue.find(item => item.id === jobId);
    return queue.filter(item => item.id !== jobId);
  });
  if (!job) return;
  await Promise.all(
    job.pages.map((page) => FileSystem.deleteAsync(page.uri, { idempotent: true }).catch(() => {}))
  );
}

async function persistQueuedScan(
  pages: ScanPage[],
  targetLanguage: string,
  targetCurrency: CurrencyCode,
  sessionId: string
): Promise<QueuedScanJob | null> {
  if (Platform.OS === "web" || !FileSystem.documentDirectory) return null;

  const directory = `${FileSystem.documentDirectory}${QUEUE_DIRECTORY}/`;
  try { await FileSystem.makeDirectoryAsync(directory, { intermediates: true }); } catch { return null; }
  const jobId = sessionId;
  const persistedPages: QueuedScanPage[] = [];

  try {
    for (let index = 0; index < pages.length; index += 1) {
      const page = pages[index];
      const uri = `${directory}${jobId}-${index}.jpg`;
      await FileSystem.writeAsStringAsync(uri, page.base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      persistedPages.push({ uri, mediaType: page.mediaType });
    }

    const job: QueuedScanJob = {
      id: jobId,
      sessionId,
      createdAt: new Date().toISOString(),
      targetLanguage,
      targetCurrency,
      pages: persistedPages,
      attemptCount: 0,
      nextAttemptAt: Date.now(),
    };
    await editQueue(queue => [...queue.filter(item => item.id !== jobId), job]);
    return job;
  } catch (error) {
    await Promise.all(
      persistedPages.map((page) =>
        FileSystem.deleteAsync(page.uri, { idempotent: true }).catch(() => {})
      )
    );
    throw error;
  }
}

async function readQueuedPages(job: QueuedScanJob): Promise<ScanPage[]> {
  return Promise.all(
    job.pages.map(async (page) => ({
      base64: await FileSystem.readAsStringAsync(page.uri, {
        encoding: FileSystem.EncodingType.Base64,
      }),
      mediaType: page.mediaType,
    }))
  );
}

function retryDelay(attemptCount: number): number {
  const exponential = 5_000 * Math.pow(2, Math.min(attemptCount, 6));
  return Math.min(exponential, MAX_RETRY_DELAY_MS);
}

function isRetryable(error: unknown): boolean {
  if (!(error instanceof ScanError)) return true;
  if (error.code === "burst_limit" || error.code === "scan_retry_pending") return true;
  return typeof error.status === "number" && error.status >= 500;
}

function subscribeActive(wake: () => void) {
  const sub = AppState.addEventListener("change", state => { if (state === "active") wake(); });
  return () => sub.remove();
}

// Persist route flags only. Never trust a stored URL with a bearer token.
async function statusRequest(id: string, remote: RemoteScan, signal: AbortSignal) {
  const headers: Record<string,string> = { [API_CLIENT_HEADER]: await getClientId(), "X-Tavue-Session": id };
  if (remote.fast) {
    if (!PRODUCTION_SCAN_READY || !accountConfigured) throw new Error("Account unavailable");
    const session = await currentAccountSession();
    if (!session || session.user.id !== remote.account) throw new Error("Account changed");
    headers.Authorization = "Bearer " + session.access_token;
  }
  const photos = remote.photos && await AsyncStorage.getItem(PHOTO_PROCESSING_CONSENT_KEY) === "accepted";
  const origin = remote.fast ? (photos ? productionFastPhotoOrigin : productionFastScanOrigin)
    : (photos ? LEGACY_PHOTO_PREVIEW : API_URL);
  if (photos) headers["X-Tavue-Photos"] = "async-v1";
  return fetch(origin + "/scan/status", { method: "GET", headers, signal, redirect:"error" });
}

async function requestScan(
  pages: ScanPage[],
  targetLanguage: string,
  targetCurrency: CurrencyCode,
  scanSessionId: string,
  signal?: AbortSignal,
  onProgress?: OnScanProgress,
  verificationCrops: CompactScanCropAttachment[] = [],
  onPage?: PageListener,
): Promise<ScanResult> {
  const [clientId, photoConsent] = await Promise.all([
    getClientId(), photoPreviewOrigin && AsyncStorage.getItem(PHOTO_PROCESSING_CONSENT_KEY),
  ]);
  // Detail crops are optional. Plain price columns often need none.
  // The authenticated worker accepts the same 1–8 full pages as standard.
  // Only the optional crop planner is limited to a single image.
  const wholePage = FAST_SCAN_ACCOUNTS && Platform.OS === "ios" && pages.length >= 1 && pages.length <= 8;
  const qualified = TEXT_FIRST_SCAN && compactScanEnabled && (verificationCrops.length > 0 || wholePage);
  let account: string | undefined;
  let token: string | undefined;
  let reason = !qualified ? "mode unavailable" : !accountConfigured ? "account unavailable" : "no session";
  if (FAST_SCAN_ACCOUNTS && qualified && accountConfigured) {
    for (let attempt = 0; attempt < 2; attempt++) {
      throwIfScanAborted(signal);
      try {
        const session = await currentAccountSession();
        account = session?.user.id;
        token = session?.access_token;
        if (token) break;
        reason = "no session";
      } catch { reason = "session read failed"; }
      if (!attempt) await new Promise(resolve => setTimeout(resolve, 180));
    }
  }
  // A bad release flag must fall back to ordinary scanning, never send an
  // account token to an unrecognized production photo origin.
  const useLegacy = (compactScanEnabled && !qualified) || (FAST_SCAN_ACCOUNTS && !token)
    || (productionAccountChannel && (!PRODUCTION_SCAN_READY || !FAST_SCAN_ACCOUNTS));
  const scanOrigin = photoConsent === "accepted"
    ? (useLegacy ? LEGACY_PHOTO_PREVIEW : photoPreviewOrigin)
    : (useLegacy ? API_URL : INTERNAL_SCAN_ORIGIN || API_URL);
  const scanUrl = `${scanOrigin}/scan`;
  const isTextFirst = TEXT_FIRST_SCAN && !useLegacy
    && (scanOrigin === INTERNAL_SCAN_ORIGIN || scanOrigin === TEXT_FIRST_PHOTO_PREVIEW);
  const payload = { images: pages, targetLanguage, targetCurrency, scanSessionId, menuDietaryVersion: 1 };
  const useJobs = Platform.OS !== "web" && !testAccountChannel && (!isTextFirst || (PRODUCTION_SCAN_READY && !!account));
  const remote: RemoteScan = { fast: isTextFirst && !!token, account,
    photos: photoConsent === "accepted", submittedAt: Date.now() };
  const baseHeaders = { "Content-Type": "application/json", [API_CLIENT_HEADER]: clientId,
    ...(useJobs ? {"X-Tavue-Jobs":"v1", "X-Tavue-Photos":"async-v1"} : {}) };
  if (useJobs) {
    // Persist the lookup capability before dispatch even on a device where
    // the compressed image could not be written. Never persist an access token.
    await editQueue(queue => {
      const current = queue.find(job => job.id === scanSessionId);
      const ticket: QueuedScanJob = current ?? {
        id: scanSessionId, sessionId: scanSessionId, createdAt: new Date().toISOString(),
        targetLanguage, targetCurrency, pages: [], attemptCount: 0, nextAttemptAt: Date.now()
      };
      return [...queue.filter(job => job.id !== scanSessionId), {...ticket, remote}];
    });
  }
  const transfer = new AbortController();
  const stopTransfer = () => transfer.abort();
  const request: RequestInit = {
    method: "POST",
    headers: isTextFirst && token ? { ...baseHeaders, Authorization: "Bearer " + token } : baseHeaders,
    signal: transfer.signal, redirect: "error",
    body: JSON.stringify({ ...payload, ...(isTextFirst
      ? qualified ? { scanResultMode: "compact-first-v1", menuDetailCrops: verificationCrops.length ? verificationCrops : undefined }
        : { scanResultMode: "text-first-v1" }
      : {}) }),
  };

  throwIfScanAborted(signal);
  onProgress?.("request");
  if (onPage) scanActivity(scanSessionId, "start", 0, targetLanguage.startsWith("Chinese"));
  const sentAt = Date.now();
  // Timings include the original upload and any read-only status checks.
  const milestones: string[] = [];
  const elapsed = (ms: number) => (ms / 1000).toFixed(1) + " s";
  const send = async (): Promise<Response> => {
    const stream: { lastDishAt?: number } = {};
    if (!onPage || !token || !isTextFirst || (pages.length !== 1 && pages.length !== 2) || Platform.OS !== "ios") return fetch(scanUrl,request);
    const native = require("expo/fetch") as typeof import("expo/fetch");
    const reply = await native.fetch(scanUrl,{method:"POST",signal:transfer.signal,body:request.body as string,
      redirect:"error",headers:{...baseHeaders,Authorization:"Bearer "+token,Accept:"application/x-ndjson",...(pages.length === 1 ? {"X-Tavue-Live":"rows-v1"} : {})}});
    const response = reply as unknown as Response;
    if (!reply.ok || !reply.headers.get("content-type")?.startsWith("application/x-ndjson")) return response;
    const {readScanStream} = require("./scanStream") as typeof import("./scanStream");
    milestones.push("Stream headers · " + elapsed(Date.now() - sentAt));
    const result = await readScanStream(response, (index, rows, live) => {
      if (transfer.signal.aborted) return;
      if (live) {
        stream.lastDishAt = Date.now();
        scanActivity(scanSessionId, "progress", live.dishes.length);
      }
      onPage(index, rows, live);
    }, transfer.signal);
    const { lastDishAt } = stream;
    if (lastDishAt !== undefined) {
      milestones.push("Last dish · " + elapsed(lastDishAt - sentAt) +
        " · To final · " + elapsed(Date.now() - lastDishAt));
    }
    return result;
  };
  async function trackRequest(upload: () => Promise<Response>) {
    if (!useJobs) return upload();
    let checks = 0;
    const response = await followScan(upload, probe => {
      checks++;
      return statusRequest(scanSessionId, remote, probe);
    }, subscribeActive, signal);
    if (checks) milestones.push("Status checks · " + checks);
    return response;
  }
  signal?.addEventListener("abort", stopTransfer);
  let res: Response;
  try {
    res = await trackRequest(send);
    if (res.headers.get("X-Tavue-Scan-Mode") === "fast-recovered") stopTransfer();
  } catch (error) {
    stopTransfer();
    throw error;
  } finally {
    signal?.removeEventListener("abort", stopTransfer);
  }

  const failureBody = async (response: Response) => response.ok ? null
    : await response.json().catch(() => null) as { error?: string; code?: string } | null;
  let route = isTextFirst ? "fast" : "standard · " + reason;
  let failure = await failureBody(res);
  if (isTextFirst && ((!useJobs && (res.status === 404 || res.status === 410)) ||
      (res.status === 429 && failure?.code === "staging_model_budget") ||
      (FAST_SCAN_ACCOUNTS && (failure?.code === "fast_scan_sign_in" || failure?.code === "fast_scan_auth_unavailable")))) {
    // Switch once from the experiment to the ordinary scanner. Both routes
    // keep their own abuse controls; this never retries inference in the beta.
    throwIfScanAborted(signal);
    route = "standard · " + (res.status === 429 ? "fast quota" : res.status === 404 || res.status === 410 ? "endpoint unavailable" : failure?.code === "fast_scan_sign_in" ? "session rejected" : "auth unavailable");
    const legacy = photoConsent === "accepted" ? LEGACY_PHOTO_PREVIEW : API_URL;
    remote.fast = false;
    if (useJobs) await updateQueuedJob(scanSessionId, job => ({...job, remote}));
    res = await trackRequest(() => fetch(legacy + "/scan", { ...request, signal, headers: baseHeaders, body: JSON.stringify(payload) }));
    failure = await failureBody(res);
  }

  if (!res.ok) {
    stopTransfer();
    const code = failure?.code || ("http_" + res.status);
    const message =
      code === "scan_expired" || code === "scan_unknown" ? "The scan could not be recovered. Please start a new scan." :
      res.status === 429
        ? code === "burst_limit"
          ? "Too many scans at once. Wait a minute and try again."
          : code === "daily_limit"
            ? "You've reached today's scan limit. Please try again tomorrow."
            : "The scanner is busy right now. Please try again shortly."
        : code === "scan_retry_pending" ? "This scan is still being processed. Give it a moment."
        : failure?.error ||
          "We couldn't read this menu. Keep one page in frame, remove dark borders, and try again.";
    throw new ScanError(message, code, res.status);
  }

  throwIfScanAborted(signal);
  if (remote.account && (await currentAccountSession())?.user.id !== remote.account) {
    throw new ScanError("Sign back in to resume your scan", "scan_retry_pending", 409);
  }
  onProgress?.("finish");
  const data = (await res.json()) as ScanResult;
  throwIfScanAborted(signal);
  if (!data || !Array.isArray(data.dishes)) {
    throw new ScanError(
      "We couldn't read this menu. Keep one page in frame, remove dark borders, and try again.",
      "invalid_scan_response"
    );
  }
  if (FAST_SCAN_ACCOUNTS) {
    const mode = res.headers?.get?.("X-Tavue-Scan-Mode");
    const model = res.headers?.get?.("X-Tavue-Model");
    scanDiagnostics.set(data, [
      mode && /^[a-z0-9-]{1,36}$/.test(mode) ? mode : route,
      "Pages · " + pages.length + " · Request · " + ((Date.now() - sentAt)/1000).toFixed(1) + " s",
      ...(model && /^claude-[a-z0-9-]{3,60}$/.test(model) ? ["Model · " + model] : []),
      ...milestones,
      ...serverTimingLines(res.headers?.get?.("Server-Timing")),
    ]);
  }
  return data;
}

// Kept in memory only. No account IDs or menu text.
export const scanDiagnostics = new WeakMap<ScanResult, string[]>();

export type Recovery = {id: string; phase: "waiting" | "ready" | "failed"; saved?: SavedScan};
const recoveredListeners = new Set<(event: Recovery) => void>();
let lastRecovery: Recovery | undefined;
function publishRecovery(event: Recovery) {
  lastRecovery = event;
  recoveredListeners.forEach(listener => listener(event));
}
export function onScanRecovered(listener: (event: Recovery) => void) {
  recoveredListeners.add(listener);
  if (lastRecovery) listener(lastRecovery);
  return () => { recoveredListeners.delete(listener); };
}
const recovering = new Map<string, AbortController>();
export async function dismissRecovery(id: string, cancel = false) {
  if (lastRecovery?.id === id) lastRecovery = undefined;
  if (cancel) {
    scanActivity(id, "stop");
    recovering.get(id)?.abort();
    await removeQueuedJob(id);
  }
}

async function processQueuedJob(job: QueuedScanJob) {
  if (activeJobs.has(job.id)) return;
  activeJobs.add(job.id);
  const controller = new AbortController();
  recovering.set(job.id, controller);
  try {
    if (Date.now() - Date.parse(job.createdAt) > 20 * 60_000 && job.remote) {
      throw new ScanError("Scan expired", "scan_expired", 410);
    }
    if (job.remote?.account) {
      const session = accountConfigured ? await currentAccountSession() : null;
      if (!session || session.user.id !== job.remote.account) {
        return;
      }
    }
    if (controller.signal.aborted) return;
    publishRecovery({id:job.id, phase:"waiting"});
    let result: ScanResult;
    if (job.remote) {
      const remote = job.remote;
      const response = await followScan(undefined, probe => statusRequest(job.sessionId, remote, probe),
        subscribeActive, controller.signal);
      if (!response.ok) throw new ScanError("Unable to restore menu", "scan_failed", response.status);
      result = await response.json() as ScanResult;
    } else {
      // Legacy entries and scans interrupted before dispatch have no server ticket.
      result = await requestScan(await readQueuedPages(job), job.targetLanguage, job.targetCurrency, job.sessionId, controller.signal);
    }
    if (controller.signal.aborted) return;
    if (job.remote?.account && (await currentAccountSession())?.user.id !== job.remote.account) return;
    const saved = createSavedScan(result, job.targetLanguage, job.id);
    await persistSavedScan(saved, true);
    await removeQueuedJob(job.id);
    scanActivity(job.id, "ready", result.dishes.length);
    if (!controller.signal.aborted) publishRecovery({id:job.id, phase:"ready", saved});
  } catch (error) {
    if (controller.signal.aborted) return;
    if (isRetryable(error) && Date.now() - Date.parse(job.createdAt) < 20 * 60_000) {
      await updateQueuedJob(job.id, current => ({...current, attemptCount:current.attemptCount+1,
        nextAttemptAt:Date.now()+Math.min(30000,retryDelay(current.attemptCount))}));
    } else {
      await removeQueuedJob(job.id);
      scanActivity(job.id, "stop");
      publishRecovery({id:job.id, phase:"failed"});
    }
  } finally {
    recovering.delete(job.id);
    activeJobs.delete(job.id);
  }
}

export async function drainQueuedScans(force = false): Promise<void> {
  if (Platform.OS === "web" || drainInFlight || AppState.currentState === "background") return;
  drainInFlight = true;
  try {
    await queueWrite;
    const queue = await getQueue();
    for (const job of queue) {
      if (activeJobs.has(job.id) || (!force && job.nextAttemptAt > Date.now())) continue;
      void processQueuedJob(job).catch(() => {});
    }
  } finally { drainInFlight = false; }
}

if (Platform.OS !== "web") {
  scanActivity("", "cleanup");
  setTimeout(() => void drainQueuedScans(true), 500);
  setInterval(() => void drainQueuedScans(), RETRY_INTERVAL_MS);
}

export const completedScans = new WeakMap<ScanResult, SavedScan>();

export async function scanMenuPages(
  pages: ScanPage[],
  targetLanguage: string = "English",
  targetCurrency: CurrencyCode = "GBP",
  signal?: AbortSignal,
  onProgress?: OnScanProgress,
  localPages?: CompactScanLocalPage[],
  onPage?: PageListener,
): Promise<ScanResult> {
  throwIfScanAborted(signal);
  if (!pages.length || pages.length > 8) {
    throw new ScanError("Choose between one and eight menu pages.", "invalid_page_count");
  }

  const scanSessionId = createSessionId();

  // Web keeps its fast, ephemeral flow. Native first writes the compressed menu
  // pages to durable app storage, then uploads them. A dropped connection can
  // therefore never force the diner to take the same menu photos again.
  if (Platform.OS === "web") {
    return requestScan(pages, targetLanguage, targetCurrency, scanSessionId, signal, onProgress);
  }

  // A resume timer can run between writing the queue entry and finishing OCR.
  activeJobs.add(scanSessionId);
  try {
    const [, verificationCrops] = await Promise.all([
      persistQueuedScan(pages, targetLanguage, targetCurrency, scanSessionId),
      TEXT_FIRST_SCAN ? compactScanCrops(localPages, signal) : Promise.resolve([]),
    ]);

    try {
      const result = await requestScan(
        pages,
        targetLanguage,
        targetCurrency,
        scanSessionId,
        signal,
        onProgress,
        verificationCrops, onPage
      );
      const saved = createSavedScan(result, targetLanguage, scanSessionId);
      await persistSavedScan(saved, true);
      completedScans.set(result, saved);
      scanActivity(scanSessionId, "ready", result.dishes.length);
      await removeQueuedJob(scanSessionId);
      return result;
    } catch (error: any) {
      if (signal?.aborted || (error?.name === "AbortError" && !signal)) {
        // Cancel means the user intentionally stopped this foreground scan. Do not
        // resurrect it later from the retry queue.
        await removeQueuedJob(scanSessionId);
        throw error;
      }

      if (isRetryable(error) && (await getQueue()).some(item => item.id === scanSessionId)) {
        await updateQueuedJob(scanSessionId, (current) => ({
          ...current,
          attemptCount: 1,
          nextAttemptAt: Date.now() + 1000,
        }));
        throw new ScanError(
          "Menu saved. The connection is weak, so Tavue will continue automatically when it can reach the server.",
          "scan_queued", undefined, scanSessionId
        );
      }

      await removeQueuedJob(scanSessionId);
      throw error;
    }
  } catch (error) {
    if (!(error instanceof ScanError && error.queuedId)) scanActivity(scanSessionId, "stop");
    throw error;
  } finally {
    activeJobs.delete(scanSessionId);
  }
}
