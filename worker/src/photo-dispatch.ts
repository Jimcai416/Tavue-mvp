// The fast photo proxy and the bound PhotoQueue ship independently. Only a
// co-deployed queue can promise that a provisional alias will resolve.
export async function attachPhotoJob<T extends {id:string}, U extends {id:string}>(
  bound: boolean,
  enqueue: () => Promise<T | null>,
  deferred: (() => Promise<U | null>) | undefined,
): Promise<T | U | null> {
  if (!bound && deferred) {
    try {
      const job = await deferred();
      if (job) return job;
    } catch {
      // A synchronous RPC failure must not silently strip the photo job.
    }
  }
  return enqueue();
}
