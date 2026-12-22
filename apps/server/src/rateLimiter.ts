interface Bucket {
  readonly tokens: number;
  readonly updatedAt: number;
}

/** Token bucket per key: a short burst is fine, a steady flood is not. */
export class RateLimiter {
  readonly #limits: { readonly burst: number; readonly perSecond: number };
  readonly #now: () => number;
  readonly #buckets = new Map<string, Bucket>();

  constructor(limits: { burst: number; perSecond: number }, now: () => number = Date.now) {
    this.#limits = limits;
    this.#now = now;
  }

  get size(): number {
    return this.#buckets.size;
  }

  take(key: string): boolean {
    const tokens = this.#available(key);
    const allowed = tokens >= 1;
    this.#buckets.set(key, { tokens: allowed ? tokens - 1 : tokens, updatedAt: this.#now() });
    return allowed;
  }

  isExhausted(key: string): boolean {
    return this.#available(key) < 1;
  }

  /** Forgets keys whose bucket is full again. */
  sweep(): void {
    for (const key of this.#buckets.keys()) {
      if (this.#available(key) >= this.#limits.burst) this.#buckets.delete(key);
    }
  }

  #available(key: string): number {
    const bucket = this.#buckets.get(key);
    if (!bucket) return this.#limits.burst;
    const refill = ((this.#now() - bucket.updatedAt) / 1000) * this.#limits.perSecond;
    return Math.min(this.#limits.burst, bucket.tokens + refill);
  }
}
