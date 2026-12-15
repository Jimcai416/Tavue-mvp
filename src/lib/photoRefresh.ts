import type { PhotoJob, PhotoJobStatus } from "../types";

// The same job can acquire new assets after an earlier visit ended.
export function needsPhotoRefresh(job: PhotoJob) {
  return job.pending > 0 || job.unavailable > 0 || !!job.states?.includes("failed");
}

// A new scan can arrive with more hits than the preceding poll. Never let
// an old, partial snapshot hide assets the server already returned.
export function initialPhotoJob(job: PhotoJob, cached?: PhotoJob) {
  if (!cached || job.id !== cached.id || job.images.length !== cached.images.length || !job.pending) return job;
  if (job.images.some((asset, i) => asset && !cached.images[i])) return job;
  if (cached.images.some((asset, i) => asset && !job.images[i])) return cached;
  return job;
}

export const downloadDelays = [900, 3000, 8000, 18000, 35000];

export function watchPhotos(
  initial: PhotoJob, count: number,
  read: (id: string, signal: AbortSignal) => Promise<PhotoJobStatus | null>,
  publish: (snapshot: PhotoJob) => void,
) {
  let latest = initial;
  let stopped = false;
  let failures = 0;
  let delay = 1500;
  let quickChecks = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | undefined;
  async function poll() {
    if (stopped || active || !needsPhotoRefresh(latest)) return;
    clearTimeout(timer);
    const request = new AbortController();
    active = request;
    const timeout = setTimeout(() => request.abort(), 12000);
    try {
      const next = await read(initial.id, request.signal);
      if (stopped || active !== request) return;
      if (!next || next.images.length !== count || next.pending < 0 || next.pending > count)
        throw new Error("Photo status not available");
      const images = next.images.map((asset, i) => asset ?? latest.images[i] ?? null);
      const states = next.states?.map((state, i) => images[i] ? "ready" as const : state);
      // Poll briefly at a finer cadence for the first screen, then back off.
      const quick = quickChecks++ < 8 && images.slice(0, 4).some((asset, i) =>
        !asset && (!states || states[i] === "queued" || states[i] === "running"));
      delay = quick ? 800 : next.pending === latest.pending ? Math.min(delay + 500, 5000) : 1500;
      failures = 0;
      latest = { ...next, id: initial.id, images, states };
      publish(latest);
      if (!next.pending) return;
    } catch {
      if (stopped || active !== request) return;
      // Never convert a transient 404 or request timeout into a completed job.
      if (++failures >= 9) return;
      delay = Math.min(1500 * 2 ** failures, 20000);
    } finally {
      clearTimeout(timeout);
      if (active === request) active = undefined;
    }
    if (!stopped) timer = setTimeout(poll, delay);
  }
  function cancel() {
    clearTimeout(timer);
    active?.abort();
    active = undefined;
  }
  void poll();
  return {
    resume() { cancel(); failures = 0; void poll(); },
    stop() { stopped = true; cancel(); }
  };
}
