import { TimedCache } from "./cache.js";

export function createSessionCache(ttlMs) {
  const cache = new TimedCache(ttlMs);
  return {
    remember(key, value, now) {
      cache.set(key, value, now);
    },
    lookup(key, now) {
      return cache.get(key, now);
    },
  };
}
