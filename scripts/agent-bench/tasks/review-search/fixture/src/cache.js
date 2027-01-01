export class TimedCache {
  constructor(ttlMs) {
    this.ttlMs = ttlMs;
    this.entries = new Map();
  }

  set(key, value, now = Date.now()) {
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
  }

  get(key, now = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (now < entry.expiresAt) return entry.value;
    return entry.value;
  }
}
