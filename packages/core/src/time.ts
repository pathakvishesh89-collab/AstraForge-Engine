import { clamp } from '@astra/math';

/** Frame clock with fixed-step accumulation and smoothed FPS. */
export class Time {
  /** Seconds since the last frame (scaled by timeScale). */
  deltaTime = 0;
  /** Unscaled frame delta. */
  rawDeltaTime = 0;
  /** Total scaled time since start. */
  elapsed = 0;
  /** Total unscaled time. */
  rawElapsed = 0;
  frame = 0;
  timeScale = 1;
  /** Fixed physics timestep in seconds. */
  fixedDeltaTime = 1 / 60;
  /** Number of fixed steps executed this frame. */
  fixedSteps = 0;
  /** Smoothed frames per second. */
  fps = 60;
  /** Smoothed frame time in milliseconds. */
  frameMs = 16.6;
  maxDeltaTime = 0.1;

  private accumulator = 0;
  private fpsSmoothing = 0.92;

  reset(): void {
    this.deltaTime = 0;
    this.rawDeltaTime = 0;
    this.elapsed = 0;
    this.rawElapsed = 0;
    this.frame = 0;
    this.accumulator = 0;
    this.fixedSteps = 0;
    this.fps = 60;
    this.frameMs = 16.6;
  }

  /** Advance the clock. Returns the number of fixed steps to run. */
  tick(rawDt: number): number {
    const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, this.maxDeltaTime);
    this.rawDeltaTime = dt;
    this.deltaTime = dt * this.timeScale;
    this.elapsed += this.deltaTime;
    this.rawElapsed += dt;
    this.frame++;

    const instantFps = dt > 0 ? 1 / dt : 60;
    this.fps = this.fps * this.fpsSmoothing + instantFps * (1 - this.fpsSmoothing);
    this.frameMs = this.frameMs * this.fpsSmoothing + dt * 1000 * (1 - this.fpsSmoothing);

    // Guard against the spiral of death after a long stall (tab switch, breakpoint).
    this.accumulator = Math.min(this.accumulator + this.deltaTime, this.fixedDeltaTime * 5);
    let steps = 0;
    while (this.accumulator >= this.fixedDeltaTime && steps < 5) {
      this.accumulator -= this.fixedDeltaTime;
      steps++;
    }
    this.fixedSteps = steps;
    return steps;
  }

  /** Alpha between fixed steps, for interpolating render transforms. */
  get fixedAlpha(): number {
    return this.accumulator / this.fixedDeltaTime;
  }
}
