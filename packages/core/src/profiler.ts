/**
 * Lightweight scoped CPU profiler plus a rolling history used by the editor's
 * performance panel. Designed to cost almost nothing when a section is not sampled.
 */
export interface SectionStats {
  name: string;
  last: number;
  avg: number;
  max: number;
  samples: number;
}

interface SectionState {
  stats: SectionStats;
  start: number;
  accumulated: number;
  depth: number;
}

const HISTORY = 180;

export class Profiler {
  enabled = true;
  sections = new Map<string, SectionState>();
  /** Total frame time history in ms. */
  frameHistory = new Float32Array(HISTORY);
  fpsHistory = new Float32Array(HISTORY);
  private cursor = 0;
  private frameStart = 0;
  counters = new Map<string, number>();

  beginFrame(): void {
    this.frameStart = performance.now();
    for (const s of this.sections.values()) s.accumulated = 0;
    for (const k of this.counters.keys()) this.counters.set(k, 0);
  }

  endFrame(fps: number): void {
    const total = performance.now() - this.frameStart;
    this.frameHistory[this.cursor] = total;
    this.fpsHistory[this.cursor] = fps;
    this.cursor = (this.cursor + 1) % HISTORY;
  }

  begin(name: string): void {
    if (!this.enabled) return;
    let s = this.sections.get(name);
    if (!s) {
      s = { stats: { name, last: 0, avg: 0, max: 0, samples: 0 }, start: 0, accumulated: 0, depth: 0 };
      this.sections.set(name, s);
    }
    if (s.depth === 0) s.start = performance.now();
    s.depth++;
  }

  end(name: string): void {
    if (!this.enabled) return;
    const s = this.sections.get(name);
    if (!s) return;
    s.depth = Math.max(0, s.depth - 1);
    if (s.depth > 0) return;
    const dt = performance.now() - s.start;
    s.accumulated += dt;
    s.stats.last = dt;
    s.stats.samples++;
    s.stats.avg = s.stats.avg * 0.9 + dt * 0.1;
    s.stats.max = Math.max(s.stats.max * 0.995, dt);
  }

  measure<T>(name: string, fn: () => T): T {
    this.begin(name);
    try {
      return fn();
    } finally {
      this.end(name);
    }
  }

  count(name: string, amount = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + amount);
  }

  setCounter(name: string, value: number): void {
    this.counters.set(name, value);
  }

  getCounter(name: string): number {
    return this.counters.get(name) ?? 0;
  }

  getSection(name: string): SectionStats | undefined {
    return this.sections.get(name)?.stats;
  }

  sortedSections(): SectionStats[] {
    return Array.from(this.sections.values())
      .map((s) => s.stats)
      .sort((a, b) => b.avg - a.avg);
  }

  frameCursor(): number {
    return this.cursor;
  }

  static readonly historySize = HISTORY;

  reset(): void {
    this.sections.clear();
    this.frameHistory.fill(0);
    this.fpsHistory.fill(0);
    this.counters.clear();
    this.cursor = 0;
  }
}
