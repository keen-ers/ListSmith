// A one-at-a-time request queue with spacing and 429 handling.
// Spotify and ReccoBeats both get their own queue so they pace independently.
export class RateLimitError extends Error {
  constructor(public retryAfterSec: number, source: string) {
    super(`${source} is limiting how fast we can ask for data, so we need to wait about ${retryAfterSec < 120 ? `${retryAfterSec} seconds` : `${Math.ceil(retryAfterSec / 60)} minutes`}.`);
  }
}

export class Queue {
  private chain: Promise<unknown> = Promise.resolve();
  private last = 0;
  private gap: number;
  private waiting = 0; // foreground jobs queued or running
  private idleWaiters: (() => void)[] = [];

  /** Resolves when no foreground jobs are waiting. Background work calls this before each request so it never holds up the screen. */
  idle(): Promise<void> {
    return this.waiting === 0 ? Promise.resolve() : new Promise((r) => this.idleWaiters.push(r));
  }
  constructor(private name: string, private minGapMs: number, private maxWaitSec = 60) { this.gap = minGapMs; }

  run<T>(fn: () => Promise<Response>, parse: (r: Response) => Promise<T>, background = false): Promise<T> {
    if (!background) this.waiting++;
    const job = this.chain.then(async () => {
      let limited = 0;
      for (let attempt = 0; attempt < 8; attempt++) {
        const wait = this.last + this.gap - Date.now();
        if (wait > 0) await sleep(wait);
        this.last = Date.now();
        const res = await fn();
        if (res.status === 429) {
          limited++;
          const sec = Number(res.headers.get('Retry-After') || '0');
          // Spotify's per-account allowance (not a short burst limit): retrying only uses more of it.
          const body = await res.clone().json().catch(() => null);
          if (body?.error?.reason === 'QUOTA_EXCEEDED') throw new RateLimitError(sec || 3600, this.name);
          // A long cooldown means stop, not retry in a loop.
          if (sec > this.maxWaitSec) throw new RateLimitError(sec, this.name);
          // Slow down for a while: newer Spotify apps get a much smaller allowance than older ones.
          this.gap = Math.min(this.gap * 2, 4000);
          await sleep(Math.max(sec * 1000, 2000 * 2 ** Math.min(limited - 1, 3)) + 500);
          continue;
        }
        if (res.status >= 500 && attempt < 5) { await sleep(2000 * (attempt + 1)); continue; }
        this.gap = Math.max(this.minGapMs, this.gap * 0.95); // speed back up gradually
        return parse(res);
      }
      if (limited) throw new RateLimitError(60, this.name);
      throw new Error(`${this.name} isn't responding right now. Try again in a minute.`);
    });
    this.chain = job.catch(() => undefined);
    if (!background) {
      const done = () => {
        if (--this.waiting === 0) { const w = this.idleWaiters; this.idleWaiters = []; w.forEach((r) => r()); }
      };
      job.then(done, done);
    }
    return job;
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
