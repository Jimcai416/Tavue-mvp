import { serverTimingLines } from "./scanTiming";
import type { PageListener } from "./scanStream";
import { productionAccountChannel, productionFastScanOrigin, productionFastPhotoOrigin, testAccountChannel } from "./accountChannel";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { ScanResult } from "../types";
import { CurrencyCode } from "./currency";
import { getClientId } from "./identity";
import { accountConfigured, currentAccountSession } from "./accountAuth";
import { saveScan } from "./history";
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

type QueuedScanJob = {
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
  return `scan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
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
  let token: string | undefined;
  let reason = !qualified ? "mode unavailable" : !accountConfigured ? "account unavailable" : "no session";
  if (FAST_SCAN_ACCOUNTS && qualified && accountConfigured) {
    for (let attempt = 0; attempt < 2; attempt++) {
      throwIfScanAborted(signal);
      try {
        token = (await currentAccountSession())?.access_token;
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
  const baseHeaders = { "Content-Type": "application/json", [API_CLIENT_HEADER]: clientId };
  const request: RequestInit = {
    method: "POST",
    headers: isTextFirst && token ? { ...baseHeaders, Authorization: "Bearer " + token } : baseHeaders,
    signal,
    body: JSON.stringify({ ...payload, ...(isTextFirst
      ? qualified ? { scanResultMode: "compact-first-v1", menuDetailCrops: verificationCrops.length ? verificationCrops : undefined }
        : { scanResultMode: "text-first-v1" }
      : {}) }),
  };

  throwIfScanAborted(signal);
  onProgress?.("request");
  const sentAt = Date.now();
  // Elapsed from the original request, including any failed transport attempt.
  const milestones: string[] = [];
  const elapsed = (ms: number) => (ms / 1000).toFixed(1) + " s";
  let attempt = 0;
  const send = async (): Promise<Response> => {
    attempt++;
    const stream: { lastDishAt?: number } = {};
    if (!onPage || !token || !isTextFirst || (pages.length !== 1 && pages.length !== 2) || Platform.OS !== "ios") return fetch(scanUrl,request);
    const native = require("expo/fetch") as typeof import("expo/fetch");
    const reply = await native.fetch(scanUrl,{method:"POST",signal,body:request.body as string,
      redirect:"error",headers:{...baseHeaders,Authorization:"Bearer "+token,Accept:"application/x-ndjson",...(pages.length === 1 ? {"X-Tavue-Live":"rows-v1"} : {})}});
    const response = reply as unknown as Response;
    if (!reply.ok || !reply.headers.get("content-type")?.startsWith("application/x-ndjson")) return response;
    const {readScanStream} = require("./scanStream") as typeof import("./scanStream");
    milestones.push("Stream " + attempt + " headers · " + elapsed(Date.now() - sentAt));
    const result = await readScanStream(response, (index, rows, live) => {
      if (live) stream.lastDishAt = Date.now();
      onPage(index, rows, live);
    }, signal);
    const { lastDishAt } = stream;
    if (lastDishAt !== undefined) {
      milestones.push("Last dish · " + elapsed(lastDishAt - sentAt) +
        " · To final · " + elapsed(Date.now() - lastDishAt));
    }
    return result;
  };
  let res: Response;
  try {
    res = await send();
  } catch (error: any) {
    if (error?.name === "AbortError" || signal?.aborted) throw error;
    milestones.push("Transport retry after · " + elapsed(Date.now() - sentAt));
    // A weak connection can drop after the Worker already accepted the scan.
    // Retrying the same idempotent session recovers the completed result without
    // consuming another scan.
    await new Promise((resolve) => setTimeout(resolve, 800));
    throwIfScanAborted(signal);
    res = await send();
  }

  const failureBody = async (response: Response) => response.ok ? null
    : await response.json().catch(() => null) as { error?: string; code?: string } | null;
  let route = isTextFirst ? "fast" : "standard · " + reason;
  let failure = await failureBody(res);
  if (isTextFirst && (res.status === 404 || res.status === 410 ||
      (res.status === 429 && failure?.code === "staging_model_budget") ||
      (FAST_SCAN_ACCOUNTS && (failure?.code === "fast_scan_sign_in" || failure?.code === "fast_scan_auth_unavailable")))) {
    // Switch once from the experiment to the ordinary scanner. Both routes
    // keep their own abuse controls; this never retries inference in the beta.
    throwIfScanAborted(signal);
    route = "standard · " + (res.status === 429 ? "fast quota" : res.status === 404 || res.status === 410 ? "endpoint unavailable" : failure?.code === "fast_scan_sign_in" ? "session rejected" : "auth unavailable");
    const legacy = photoConsent === "accepted" ? LEGACY_PHOTO_PREVIEW : API_URL;
    res = await fetch(legacy + "/scan", { ...request, headers: baseHeaders, body: JSON.stringify(payload) });
    failure = await failureBody(res);
  }

  if (!res.ok) {
    const code = failure?.code || ("http_" + res.status);
    const message =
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
    scanDiagnostics.set(data, [
      mode && /^[a-z0-9-]{1,36}$/.test(mode) ? mode : route,
      "Pages · " + pages.length + " · Request · " + ((Date.now() - sentAt)/1000).toFixed(1) + " s",
      ...milestones,
      ...serverTimingLines(res.headers?.get?.("Server-Timing")),
    ]);
  }
  return data;
}

// Kept in memory only. No account IDs or menu text.
export const scanDiagnostics = new WeakMap<ScanResult, string[]>();

async function processQueuedJob(
  job: QueuedScanJob,
  saveCompletedResult: boolean
): Promise<ScanResult> {
  activeJobs.add(job.id);
  try {
    const pages = await readQueuedPages(job);
    const result = await requestScan(
      pages,
      job.targetLanguage,
      job.targetCurrency,
      job.sessionId
    );
    if (saveCompletedResult) {
      await saveScan(result, job.targetLanguage);
    }
    await removeQueuedJob(job.id);
    return result;
  } catch (error) {
    if (isRetryable(error)) {
      await updateQueuedJob(job.id, (current) => {
        const attemptCount = current.attemptCount + 1;
        return {
          ...current,
          attemptCount,
          nextAttemptAt: Date.now() + retryDelay(attemptCount),
        };
      });
    } else {
      await removeQueuedJob(job.id);
    }
    throw error;
  } finally {
    activeJobs.delete(job.id);
  }
}

const recoveredListeners = new Set<(id: string) => void>();
export function onScanRecovered(listener: (id: string) => void) {
  recoveredListeners.add(listener);
  return () => { recoveredListeners.delete(listener); };
}

export async function drainQueuedScans(): Promise<void> {
  if (Platform.OS === "web" || drainInFlight) return;
  drainInFlight = true;
  try {
    const queue = await getQueue();
    const now = Date.now();
    for (const job of queue) {
      if (activeJobs.has(job.id) || job.nextAttemptAt > now) continue;
      await processQueuedJob(job, true).then(() => {
        recoveredListeners.forEach(listener => listener(job.id));
      }).catch(() => {});
    }
  } finally {
    drainInFlight = false;
  }
}

if (Platform.OS !== "web") {
  // Timers pause naturally when React Native is suspended. On foreground/resume
  // they continue, so queued scans recover without requiring a network library.
  setTimeout(() => void drainQueuedScans(), 1_500);
  setInterval(() => void drainQueuedScans(), RETRY_INTERVAL_MS);
}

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
    const [job, verificationCrops] = await Promise.all([
      persistQueuedScan(pages, targetLanguage, targetCurrency, scanSessionId),
      TEXT_FIRST_SCAN ? compactScanCrops(localPages, signal) : Promise.resolve([]),
    ]);

    if (!job) {
      return requestScan(pages, targetLanguage, targetCurrency, scanSessionId, signal, onProgress, verificationCrops, onPage);
    }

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
      await removeQueuedJob(job.id);
      return result;
    } catch (error: any) {
      if (error?.name === "AbortError" || signal?.aborted) {
        // Cancel means the user intentionally stopped this foreground scan. Do not
        // resurrect it later from the retry queue.
        await removeQueuedJob(job.id);
        throw error;
      }

      if (isRetryable(error)) {
        await updateQueuedJob(job.id, (current) => ({
          ...current,
          attemptCount: 1,
          nextAttemptAt: Date.now() + retryDelay(1),
        }));
        throw new ScanError(
          "Menu saved. The connection is weak, so Tavue will continue automatically when it can reach the server.",
          "scan_queued", undefined, job.id
        );
      }

      await removeQueuedJob(job.id);
      throw error;
    }
  } finally {
    activeJobs.delete(scanSessionId);
  }
}
