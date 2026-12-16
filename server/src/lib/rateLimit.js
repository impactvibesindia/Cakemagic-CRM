// Small in-memory limiter (one server process). Counts attempts per key inside a time window.
export function createLimiter({ max, windowMs }) {
  const hits = new Map();

  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
  }, windowMs).unref();

  return {
    // Returns seconds to wait when the key is over the limit, otherwise 0.
    blockedFor(key) {
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= Date.now()) return 0;
      return entry.count >= max ? Math.ceil((entry.resetAt - Date.now()) / 1000) : 0;
    },
    hit(key) {
      const now = Date.now();
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) hits.set(key, { count: 1, resetAt: now + windowMs });
      else entry.count += 1;
    },
    reset(key) {
      hits.delete(key);
    },
  };
}
