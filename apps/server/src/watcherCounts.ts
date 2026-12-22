const ANNOUNCE_MS = 2_000;

/** Tells a room how many visitors it has, at most once every few seconds however many come and go. */
export class WatcherCounts {
  readonly #announce: (code: string) => void;
  readonly #due = new Map<string, NodeJS.Timeout>();

  constructor(announce: (code: string) => void) {
    this.#announce = announce;
  }

  changed(code: string): void {
    if (this.#due.has(code)) return;
    const timer = setTimeout(() => {
      this.#due.delete(code);
      this.#announce(code);
    }, ANNOUNCE_MS);
    this.#due.set(code, timer);
  }

  close(): void {
    this.#due.forEach((timer) => clearTimeout(timer));
    this.#due.clear();
  }
}
