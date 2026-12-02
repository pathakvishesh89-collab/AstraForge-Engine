export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  time: number;
  level: LogLevel;
  channel: string;
  message: string;
  detail?: string;
}

type Sink = (entry: LogEntry) => void;

/**
 * Central logger. Everything the engine or user scripts emit flows through here so the
 * editor console and a headless runtime can show identical diagnostics.
 */
export class Logger {
  private static _instance: Logger | null = null;
  static get instance(): Logger {
    if (!this._instance) this._instance = new Logger();
    return this._instance;
  }

  level: LogLevel = 'debug';
  maxEntries = 1000;
  entries: LogEntry[] = [];
  private nextId = 1;
  private sinks = new Set<Sink>();
  private mirrorToConsole = true;

  static get log(): Logger {
    return Logger.instance;
  }

  subscribe(sink: Sink): () => void {
    this.sinks.add(sink);
    return () => this.sinks.delete(sink);
  }

  setMirrorToConsole(v: boolean): void {
    this.mirrorToConsole = v;
  }

  private push(level: LogLevel, channel: string, message: string, detail?: string): LogEntry {
    const entry: LogEntry = { id: this.nextId++, time: Date.now(), level, channel, message, detail };
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) this.entries.splice(0, this.entries.length - this.maxEntries);
    for (const sink of this.sinks) {
      try {
        sink(entry);
      } catch {
        /* a broken sink must never break logging */
      }
    }
    if (this.mirrorToConsole && typeof console !== 'undefined') {
      const tag = `%c[${channel}]`;
      const color =
        level === 'error' ? 'color:#ff5c5c' : level === 'warn' ? 'color:#ffb74d' : 'color:#7dd3fc';
      const fn = level === 'debug' ? console.debug : console[level];
      fn.call(console, tag, color, message, ...(detail ? [detail] : []));
    }
    return entry;
  }

  debug(message: string, channel = 'core', detail?: string): void {
    if (this.level === 'debug') this.push('debug', channel, message, detail);
  }
  info(message: string, channel = 'core', detail?: string): void {
    if (this.level !== 'warn' && this.level !== 'error') this.push('info', channel, message, detail);
  }
  warn(message: string, channel = 'core', detail?: string): void {
    if (this.level !== 'error') this.push('warn', channel, message, detail);
  }
  error(message: string, channel = 'core', detail?: string): void {
    this.push('error', channel, message, detail);
  }
  clear(): void {
    this.entries.length = 0;
  }
}

export const log = Logger.instance;
