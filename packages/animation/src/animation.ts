import { Easing, Quat, Vec3, ease } from '@astra/math';
import { defineComponent, type World } from '@astra/core';

export type TrackChannel = 'position' | 'rotation' | 'scale';

export interface KeyframeJson {
  t: number;
  v: number[];
  easing?: Easing;
}

export interface AnimationTrackJson {
  channel: TrackChannel;
  keys: KeyframeJson[];
}

export interface AnimationClipJson {
  id: string;
  name: string;
  duration: number;
  loop: boolean;
  tracks: AnimationTrackJson[];
}

class Track {
  constructor(
    readonly channel: TrackChannel,
    readonly keys: KeyframeJson[],
  ) {}

  sample(time: number, out: number[]): boolean {
    const n = this.keys.length;
    if (n === 0) return false;
    if (n === 1) {
      copyKey(this.keys[0].v, out);
      return true;
    }
    if (time <= this.keys[0].t) {
      copyKey(this.keys[0].v, out);
      return true;
    }
    if (time >= this.keys[n - 1].t) {
      copyKey(this.keys[n - 1].v, out);
      return true;
    }
    for (let i = 0; i < n - 1; i++) {
      const a = this.keys[i];
      const b = this.keys[i + 1];
      if (time >= a.t && time <= b.t) {
        const span = b.t - a.t;
        const t = span > 1e-6 ? ease((time - a.t) / span, a.easing ?? 'linear') : 0;
        if (this.channel === 'rotation') {
          const qa = new Quat(a.v[0], a.v[1], a.v[2], a.v[3]);
          const qb = new Quat(b.v[0], b.v[1], b.v[2], b.v[3]);
          const q = Quat.slerp(qa, qb, t);
          out[0] = q.x;
          out[1] = q.y;
          out[2] = q.z;
          out[3] = q.w;
        } else {
          out[0] = a.v[0] + (b.v[0] - a.v[0]) * t;
          out[1] = a.v[1] + (b.v[1] - a.v[1]) * t;
          out[2] = a.v[2] + (b.v[2] - a.v[2]) * t;
        }
        return true;
      }
    }
    return false;
  }
}

function copyKey(v: number[], out: number[]): void {
  for (let i = 0; i < v.length; i++) out[i] = v[i];
}

export class AnimationClip {
  readonly id: string;
  name: string;
  duration: number;
  loop: boolean;
  readonly tracks: Track[];

  constructor(json: AnimationClipJson) {
    this.id = json.id;
    this.name = json.name;
    this.loop = json.loop;
    this.tracks = (json.tracks ?? []).map((t) => new Track(t.channel, t.keys));
    const maxLength = Math.max(0, ...(json.tracks ?? []).map((t) => t.keys[t.keys.length - 1]?.t ?? 0));
    this.duration = json.duration && json.duration > 0 ? json.duration : maxLength;
  }

  sample(time: number, out: { position?: Vec3; rotation?: Quat; scale?: Vec3 }): void {
    let t = time;
    if (this.duration > 0) {
      if (this.loop) t = ((t % this.duration) + this.duration) % this.duration;
      else t = Math.max(0, Math.min(this.duration, t));
    }
    const buf = [0, 0, 0, 0];
    for (const track of this.tracks) {
      if (!track.sample(t, buf)) continue;
      if (track.channel === 'position' && out.position) out.position.set(buf[0], buf[1], buf[2]);
      else if (track.channel === 'scale' && out.scale) out.scale.set(buf[0], buf[1], buf[2]);
      else if (track.channel === 'rotation' && out.rotation) out.rotation.set(buf[0], buf[1], buf[2], buf[3]).normalize();
    }
  }

  toJson(): AnimationClipJson {
    return {
      id: this.id,
      name: this.name,
      duration: this.duration,
      loop: this.loop,
      tracks: this.tracks.map((t) => ({ channel: t.channel, keys: t.keys })),
    };
  }

  static build(id: string, name: string, duration: number, loop: boolean, tracks: AnimationTrackJson[]): AnimationClipJson {
    return { id, name, duration, loop, tracks };
  }
}

export interface AnimationPlayerComponent {
  clip: string;
  speed: number;
  playing: boolean;
  loop: boolean;
  time: number;
}

export const AnimationPlayer = defineComponent<AnimationPlayerComponent>(
  'AnimationPlayer',
  {
    clip: { type: 'asset', assetType: 'any', default: '', label: 'Clip' },
    speed: { type: 'number', default: 1, min: -10, max: 10, step: 0.05, label: 'Speed' },
    playing: { type: 'boolean', default: true, label: 'Playing' },
    loop: { type: 'boolean', default: true, label: 'Loop' },
    time: { type: 'number', default: 0, min: 0, max: 10000, step: 0.01, label: 'Time' },
  },
  { label: 'Animation Player' },
);

interface RuntimeState {
  time: number;
  wasPlaying: boolean;
}

/** Drives transform animation from clips stored in a library. */
export class AnimationSystem {
  clips = new Map<string, AnimationClip>();
  private states = new Map<number, RuntimeState>();

  addClip(json: AnimationClipJson): AnimationClip {
    const clip = new AnimationClip(json);
    this.clips.set(clip.id, clip);
    return clip;
  }

  getClip(id: string): AnimationClip | undefined {
    return this.clips.get(id);
  }

  loadJson(list: AnimationClipJson[] | undefined): void {
    if (!Array.isArray(list)) return;
    for (const json of list) {
      if (!json || typeof json.id !== 'string') continue;
      this.addClip(json);
    }
  }

  toJson(): AnimationClipJson[] {
    return [...this.clips.values()].map((c) => c.toJson());
  }

  update(world: World, dt: number): void {
    const players = world.query(AnimationPlayer);
    for (const entity of players) {
      const player = world.get(entity, AnimationPlayer)!;
      const clip = this.clips.get(player.clip);
      const transform = world.getTransform(entity);
      if (!clip || !transform) continue;
      let state = this.states.get(entity);
      if (!state) {
        state = { time: player.time ?? 0, wasPlaying: player.playing };
        this.states.set(entity, state);
      }
      if (!player.playing) {
        state.wasPlaying = false;
        continue;
      }
      if (!state.wasPlaying) {
        state.time = player.time ?? 0;
        state.wasPlaying = true;
      }
      state.time += dt * player.speed;
      player.time = clip.duration > 0 ? ((state.time % clip.duration) + clip.duration) % clip.duration : 0;
      clip.sample(state.time, transform);
      transform.markDirty();
    }

    for (const entity of [...this.states.keys()]) {
      if (!world.isAlive(entity) || !world.has(entity, AnimationPlayer)) this.states.delete(entity);
    }
  }

  play(entity: number, clipId?: string): void {
    void entity;
    void clipId;
  }

  reset(): void {
    this.states.clear();
  }
}
