// A lost response must never turn into a second upload. The original stream
// may keep working after foregrounding, so race it against read-only probes.
export function followScan(
  upload: (() => Promise<Response>) | undefined,
  read: (signal: AbortSignal) => Promise<Response>,
  onActive: (callback: () => void) => () => void,
  signal?: AbortSignal,
  delay = 3000,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    let closed = false;
    let disconnected = !upload;
    let probe: AbortController | undefined;
    const deadline = setTimeout(() => finish(), 6 * 60_000);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unknown = 0, errors = 0;
    let unsubscribe = () => {};
    function finish(response?: Response, error?: unknown) {
      if (closed) return;
      closed = true;
      clearTimeout(deadline);
      clearTimeout(timeout);
      clearTimeout(timer);
      unsubscribe();
      signal?.removeEventListener("abort", cancel);
      probe?.abort();
      if (response) resolve(response);
      else reject(error ?? new Error("Scan status unavailable"));
    }
    function cancel() {
      const error = new Error("Scan cancelled");
      error.name = "AbortError";
      finish(undefined, error);
    }
    function later(ms: number) {
      clearTimeout(timer);
      if (!closed) timer = setTimeout(check, ms);
    }
    async function check() {
      if (closed || probe) return;
      const controller = new AbortController();
      probe = controller;
      timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await read(controller.signal);
        if (closed) return;
        if (response.status === 200) {
          // Detach the response from the abortable status request.
          const data = await response.json();
          if (!Array.isArray(data?.dishes)) throw new Error("Invalid scan result");
          return finish(new Response(JSON.stringify(data), {status:200, headers:{
            "Content-Type":"application/json", "X-Tavue-Scan-Mode":"fast-recovered"
          }}));
        }
        if (response.status === 410 || response.status === 422) {
          probe = undefined;
          return finish(response);
        }
        if (response.status === 404) {
          // The POST may still be uploading. Never resubmit an ambiguous request.
          if (++unknown >= (disconnected ? 5 : 40)) {
            probe = undefined;
            return finish(response);
          }
        } else if (response.status === 202) {
          unknown = 0;
        } else {
          throw new Error("Scan status unavailable");
        }
        errors = 0;
      } catch {
        if (++errors >= (disconnected ? 3 : 20)) return finish();
      } finally {
        clearTimeout(timeout);
        probe = undefined;
      }
      later(delay);
    }
    if (signal?.aborted) return cancel();
    signal?.addEventListener("abort", cancel);
    unsubscribe = onActive(() => later(0));
    if (!upload) { void check(); return; }
    later(60000);
    void upload().then(response => {
      if (closed) return;
      if (response.status !== 409 && response.status !== 202) return finish(response);
      disconnected = true;
      later(0);
    }, () => {
      if (closed) return;
      if (signal?.aborted) return cancel();
      disconnected = true;
      later(0);
    });
  });
}
