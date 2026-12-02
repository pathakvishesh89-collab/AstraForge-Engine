import { Vec3 } from '@astra/math';
import { defineComponent, log } from '@astra/core';

export type SoundKind = 'beep' | 'thud' | 'hum' | 'click' | 'whoosh' | 'chime';
export type AudioBus = 'master' | 'sfx' | 'music' | 'ambient';

/**
 * WebAudio mixer with buses, HRTF spatialisation and a small set of
 * procedurally synthesised sounds (the engine ships without audio assets).
 */
export class AudioSystem {
  context: AudioContext | null = null;
  master: GainNode | null = null;
  compressor: DynamicsCompressorNode | null = null;
  buses = new Map<AudioBus, GainNode>();
  volumes: Record<AudioBus, number> = { master: 0.8, sfx: 0.9, music: 0.5, ambient: 0.6 };
  muted = false;
  private started = false;

  ensureContext(): AudioContext | null {
    if (this.context) return this.context;
    const Ctor = typeof window !== 'undefined' ? window.AudioContext ?? (window as any).webkitAudioContext : null;
    if (!Ctor) return null;
    try {
      const ctx: AudioContext = new Ctor();
      this.context = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.volumes.master;
      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 24;
      this.compressor.ratio.value = 4;
      this.master.connect(this.compressor);
      this.compressor.connect(ctx.destination);
      for (const bus of ['sfx', 'music', 'ambient'] as AudioBus[]) {
        const gain = ctx.createGain();
        gain.gain.value = this.volumes[bus];
        gain.connect(this.master);
        this.buses.set(bus, gain);
      }
      return ctx;
    } catch (err) {
      log.warn(`Audio unavailable: ${String(err)}`, 'audio');
      return null;
    }
  }

  /** Must be called from a user gesture on most browsers. */
  async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        /* ignore */
      }
    }
    this.started = true;
  }

  setVolume(bus: AudioBus, value: number): void {
    this.volumes[bus] = Math.max(0, Math.min(1, value));
    const node = bus === 'master' ? this.master : this.buses.get(bus);
    if (node && this.context) node.gain.setTargetAtTime(this.muted ? 0 : this.volumes[bus], this.context.currentTime, 0.03);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.setVolume('master', this.volumes.master);
  }

  updateListener(position: Vec3, forward: Vec3, up: Vec3): void {
    const ctx = this.context;
    if (!ctx || !this.started) return;
    const l = ctx.listener;
    const t = ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(position.x, t, 0.02);
      l.positionY.setTargetAtTime(position.y, t, 0.02);
      l.positionZ.setTargetAtTime(position.z, t, 0.02);
      l.forwardX.setTargetAtTime(forward.x, t, 0.02);
      l.forwardY.setTargetAtTime(forward.y, t, 0.02);
      l.forwardZ.setTargetAtTime(forward.z, t, 0.02);
      l.upX.setTargetAtTime(up.x, t, 0.02);
      l.upY.setTargetAtTime(up.y, t, 0.02);
      l.upZ.setTargetAtTime(up.z, t, 0.02);
    } else {
      (l as any).setPosition(position.x, position.y, position.z);
      (l as any).setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  private output(bus: AudioBus): GainNode | null {
    return bus === 'master' ? this.master : this.buses.get(bus) ?? null;
  }

  private spatialChain(position: Vec3 | null, volume: number, bus: AudioBus): { input: AudioNode; cleanup: AudioNode[] } | null {
    const ctx = this.context;
    if (!ctx) return null;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    const cleanup: AudioNode[] = [gain];
    const out = this.output(bus);
    if (!out) return null;
    if (position) {
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 2;
      panner.maxDistance = 40;
      panner.rolloffFactor = 1.4;
      if (panner.positionX) {
        panner.positionX.value = position.x;
        panner.positionY.value = position.y;
        panner.positionZ.value = position.z;
      } else {
        (panner as any).setPosition(position.x, position.y, position.z);
      }
      gain.connect(panner);
      panner.connect(out);
      cleanup.push(panner);
      return { input: gain, cleanup };
    }
    gain.connect(out);
    return { input: gain, cleanup };
  }

  private makeNoiseBuffer(seconds: number): AudioBuffer | null {
    const ctx = this.context;
    if (!ctx) return null;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  play(kind: SoundKind, opts: { position?: Vec3; volume?: number; bus?: AudioBus; rate?: number } = {}): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.started) return;
    const volume = opts.volume ?? 0.5;
    const bus = opts.bus ?? 'sfx';
    const chain = this.spatialChain(opts.position ?? null, volume, bus);
    if (!chain) return;
    const now = ctx.currentTime;
    const rate = opts.rate ?? 1;

    if (kind === 'hum') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = 62 * rate;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.22, now + 0.4);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 380;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(chain.input);
      osc.start(now);
      osc.stop(now + 2.4);
      chain.cleanup.push(osc, gain, filter);
      return;
    }

    if (kind === 'thud') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140 * rate, now);
      osc.frequency.exponentialRampToValueAtTime(38 * rate, now + 0.16);
      gain.gain.setValueAtTime(0.8, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(gain);
      gain.connect(chain.input);
      osc.start(now);
      osc.stop(now + 0.3);
      const noise = ctx.createBufferSource();
      noise.buffer = this.makeNoiseBuffer(0.12);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.35, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      noise.connect(nGain);
      nGain.connect(chain.input);
      noise.start(now);
      chain.cleanup.push(osc, gain, noise, nGain);
      return;
    }

    if (kind === 'whoosh') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.makeNoiseBuffer(0.5);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.2;
      filter.frequency.setValueAtTime(320, now);
      filter.frequency.exponentialRampToValueAtTime(1800, now + 0.35);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.5, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(chain.input);
      noise.start(now);
      chain.cleanup.push(noise, filter, gain);
      return;
    }

    const frequencies: Record<'beep' | 'click' | 'chime', number> = { beep: 880, click: 1400, chime: 1320 };
    const durations: Record<'beep' | 'click' | 'chime', number> = { beep: 0.12, click: 0.04, chime: 0.5 };
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === 'click' ? 'square' : 'triangle';
    osc.frequency.value = frequencies[kind] * rate;
    gain.gain.setValueAtTime(kind === 'click' ? 0.18 : 0.26, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durations[kind]);
    osc.connect(gain);
    gain.connect(chain.input);
    osc.start(now);
    osc.stop(now + durations[kind] + 0.05);
    if (kind === 'chime') {
      const second = ctx.createOscillator();
      const secondGain = ctx.createGain();
      second.type = 'sine';
      second.frequency.value = frequencies.chime * 1.5 * rate;
      secondGain.gain.setValueAtTime(0.0001, now + 0.06);
      secondGain.gain.linearRampToValueAtTime(0.14, now + 0.1);
      secondGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
      second.connect(secondGain);
      secondGain.connect(chain.input);
      second.start(now + 0.06);
      second.stop(now + 0.8);
      chain.cleanup.push(second, secondGain);
    }
    chain.cleanup.push(osc, gain);
  }

  async dispose(): Promise<void> {
    await this.context?.close().catch(() => undefined);
    this.context = null;
  }
}

// ---------------------------------------------------------------- component

export interface AudioSourceComponent {
  sound: string;
  volume: number;
  loop: boolean;
  spatial: boolean;
  playOnStart: boolean;
}

export const AudioSource = defineComponent<AudioSourceComponent>(
  'AudioSource',
  {
    sound: {
      type: 'enum',
      default: 'hum',
      label: 'Sound',
      options: [
        { value: 'hum', label: 'Hum' },
        { value: 'beep', label: 'Beep' },
        { value: 'chime', label: 'Chime' },
        { value: 'thud', label: 'Thud' },
        { value: 'whoosh', label: 'Whoosh' },
        { value: 'click', label: 'Click' },
      ],
    },
    volume: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Volume' },
    loop: { type: 'boolean', default: true, label: 'Loop' },
    spatial: { type: 'boolean', default: true, label: 'Spatial 3D' },
    playOnStart: { type: 'boolean', default: false, label: 'Play On Start' },
  },
  { label: 'Audio Source' },
);
