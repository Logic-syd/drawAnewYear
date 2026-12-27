// Concurrent requests for artwork from a single package share one download.
// An error or timeout releases the slot. A late callback must never resolve
// the retry or a different picture.
export type PackageJob = {
  name: string;
  success: () => void;
  fail: () => void;
  progress: (n: number) => void;
};
type Request = {
  ready: () => void;
  failed: () => void;
  progress?: (p: number) => void;
};
export function artPackages(
  groups: Record<string, string>,
  fetch: (job: PackageJob) => void,
  timeout = 30000,
) {
  const done = new Set<string>();
  const pending = new Map<string, Request[]>();
  function get(
    id: string,
    ready: (path: string) => void,
    failed: () => void,
    progress?: (p: number) => void,
  ) {
    if (!Object.prototype.hasOwnProperty.call(groups, id)) return failed();
    const name = groups[id];
    if (!name) return failed();
    const image = () => ready(name + "/" + id + ".jpg");
    if (done.has(name)) return image();
    const item = { ready: image, failed, progress };
    const current = pending.get(name);
    if (current) {
      current.push(item);
      return;
    }
    const requests = [item];
    pending.set(name, requests);
    function finish(ok: boolean) {
      if (pending.get(name) !== requests) return;
      clearTimeout(timer);
      pending.delete(name);
      if (ok) done.add(name);
      for (const row of requests) (ok ? row.ready : row.failed)();
    }
    const timer = setTimeout(() => finish(false), timeout);
    try {
      fetch({
        name,
        success: () => finish(true),
        fail: () => finish(false),
        progress(n) {
          if (pending.get(name) !== requests || !Number.isFinite(n)) return;
          for (const row of requests)
            row.progress?.(Math.round(Math.max(0, Math.min(100, n))));
        },
      });
    } catch {
      finish(false);
    }
  }
  return get;
}
