export type TranslationProgress = { completed: number; total: number };

// Keep the existing Worker batch size, but let a long menu use two requests at
// once. Each reply stays in its original slot; no partial menu is committed.
export async function runMenuTranslationBatches<T>(
  itemCount: number,
  batchSize: number,
  signal: AbortSignal,
  load: (start: number) => Promise<T[]>,
  onProgress?: (progress: TranslationProgress) => void,
): Promise<T[]> {
  const total = Math.ceil(itemCount / batchSize);
  const batches: T[][] = Array.from({ length: total });
  let cursor = 0;
  let completed = 0;
  let failed = false;
  function checkAbort() {
    if (signal.aborted) throw new Error("Translation cancelled");
  }
  async function next() {
    while (!failed && cursor < total) {
      checkAbort();
      const batch = cursor++;
      try {
        batches[batch] = await load(batch * batchSize);
        checkAbort();
        if (!failed) onProgress?.({ completed: ++completed, total });
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }
  checkAbort();
  onProgress?.({ completed: 0, total });
  await Promise.all([next(), next()]);
  return batches.flat();
}
