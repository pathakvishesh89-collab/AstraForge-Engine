import { clamp01, fbm2, cellular2, valueNoise2 } from '@astra/math';
import type { GLDevice } from './device';

export interface TextureEntry {
  id: string;
  label: string;
  create: () => HTMLCanvasElement;
  srgb?: boolean;
  normalMap?: boolean;
}

function makeCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return { canvas, ctx };
}

function heightToNormal(height: Float32Array, size: number, strength = 2.2): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      const i = (y * size + x) * 4;
      img.data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function pixelsToCanvas(size: number, fn: (x: number, y: number, out: [number, number, number, number]) => void): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const out: [number, number, number, number] = [0, 0, 0, 255];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      fn(x, y, out);
      const i = (y * size + x) * 4;
      img.data[i] = out[0];
      img.data[i + 1] = out[1];
      img.data[i + 2] = out[2];
      img.data[i + 3] = out[3];
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// ------------------------------------------------------------- generators

function createPanelAlbedo(size: number): HTMLCanvasElement {
  const height = new Float32Array(size * size);
  // base height with panel seams
  const cell = size / 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = x % cell;
      const gy = y % cell;
      const seam = Math.min(gx, gy, cell - gx, cell - gy);
      let h = 0.62 + valueNoise2(x / 9, y / 9, 3) * 0.06;
      if (seam < 2.5) h -= 0.22;
      const rivetX = Math.min(Math.abs(gx - 8), Math.abs(gx - (cell - 8)));
      const rivetY = Math.min(Math.abs(gy - 8), Math.abs(gy - (cell - 8)));
      if (Math.hypot(rivetX, rivetY) < 2.6) h += 0.18;
      h += fbm2(x / 26, y / 26, 3, 11) * 0.05;
      height[y * size + x] = h;
    }
  }
  const canvas = pixelsToCanvas(size, (x, y, out) => {
    const h = height[y * size + x];
    const grain = (valueNoise2(x * 0.9, y * 0.9, 7) - 0.5) * 14;
    const base = 68 + h * 52 + grain;
    out[0] = Math.round(base * 0.96);
    out[1] = Math.round(base * 1.0);
    out[2] = Math.round(base * 1.08);
    out[3] = 255;
  });
  (canvas as any).__height = height;
  return canvas;
}

function createPanelNormal(size: number): HTMLCanvasElement {
  const albedo = createPanelAlbedo(size);
  const height = ((albedo as any).__height as Float32Array) ?? new Float32Array(size * size);
  return heightToNormal(height, size, 3.0);
}

const registry: TextureEntry[] = [
  { id: 'tex:panel', label: 'Panel (Albedo)', create: () => createPanelAlbedo(512), srgb: true },
  { id: 'tex:panel-normal', label: 'Panel (Normal)', create: () => createPanelNormal(512), normalMap: true },
  {
    id: 'tex:concrete',
    label: 'Concrete',
    srgb: true,
    create: () =>
      pixelsToCanvas(512, (x, y, out) => {
        const n = fbm2(x / 70, y / 70, 5, 5) * 0.6 + fbm2(x / 9, y / 9, 3, 21) * 0.4;
        const v = 86 + n * 62;
        out[0] = Math.round(v * 1.02);
        out[1] = Math.round(v);
        out[2] = Math.round(v * 0.96);
        out[3] = 255;
      }),
  },
  {
    id: 'tex:concrete-normal',
    label: 'Concrete (Normal)',
    normalMap: true,
    create: () => {
      const size = 512;
      const height = new Float32Array(size * size);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) height[y * size + x] = fbm2(x / 40, y / 40, 4, 5) + fbm2(x / 6, y / 6, 2, 21) * 0.3;
      return heightToNormal(height, size, 2.0);
    },
  },
  {
    id: 'tex:brushed',
    label: 'Brushed Metal',
    srgb: true,
    create: () =>
      pixelsToCanvas(512, (x, y, out) => {
        const streak = valueNoise2(x / 1.6, y / 120, 9) * 0.4 + valueNoise2(x / 40, y / 6, 13) * 0.6;
        const v = 118 + streak * 60;
        out[0] = Math.round(v);
        out[1] = Math.round(v * 1.01);
        out[2] = Math.round(v * 1.04);
        out[3] = 255;
      }),
  },
  {
    id: 'tex:hazard',
    label: 'Hazard Stripes',
    srgb: true,
    create: () =>
      pixelsToCanvas(256, (x, y, out) => {
        const stripe = Math.floor((x + y) / 32) % 2 === 0;
        const grime = fbm2(x / 40, y / 40, 3, 33) * 0.25;
        if (stripe) {
          out[0] = Math.round(226 - grime * 120);
          out[1] = Math.round(176 - grime * 120);
          out[2] = Math.round(38 - grime * 30);
        } else {
          out[0] = Math.round(34 + grime * 30);
          out[1] = Math.round(34 + grime * 30);
          out[2] = Math.round(36 + grime * 34);
        }
        out[3] = 255;
      }),
  },
  {
    id: 'tex:checker',
    label: 'Checker',
    srgb: true,
    create: () =>
      pixelsToCanvas(256, (x, y, out) => {
        const c = (Math.floor(x / 32) + Math.floor(y / 32)) % 2 === 0 ? 210 : 46;
        out[0] = c;
        out[1] = c;
        out[2] = c;
        out[3] = 255;
      }),
  },
  {
    id: 'tex:noise',
    label: 'Noise',
    srgb: true,
    create: () =>
      pixelsToCanvas(256, (x, y, out) => {
        const v = Math.round(clamp01(fbm2(x / 22, y / 22, 4, 77)) * 255);
        out[0] = v;
        out[1] = v;
        out[2] = v;
        out[3] = 255;
      }),
  },
  {
    id: 'tex:grid-emissive',
    label: 'Emissive Grid',
    srgb: true,
    create: () =>
      pixelsToCanvas(256, (x, y, out) => {
        const line = x % 32 < 3 || y % 32 < 3;
        const dot = Math.hypot((x % 32) - 16, (y % 32) - 16) < 3;
        const v = line ? 255 : dot ? 180 : 0;
        out[0] = v;
        out[1] = Math.round(v * 0.72);
        out[2] = Math.round(v * 0.32);
        out[3] = 255;
      }),
  },
  {
    id: 'tex:cell',
    label: 'Cellular',
    srgb: true,
    create: () =>
      pixelsToCanvas(256, (x, y, out) => {
        const v = 1 - cellular2(x / 28, y / 28, 4);
        out[0] = Math.round(clamp01(v * 1.4) * 255);
        out[1] = Math.round(clamp01(v * 1.2) * 255);
        out[2] = Math.round(clamp01(v) * 255);
        out[3] = 255;
      }),
  },
];

export class TextureLibrary {
  private cache = new Map<string, WebGLTexture>();
  private entries = new Map<string, TextureEntry>();

  constructor(private readonly device: GLDevice) {
    for (const e of registry) this.entries.set(e.id, e);
  }

  list(): TextureEntry[] {
    return [...this.entries.values()];
  }

  has(id: string): boolean {
    return this.entries.has(id) || this.cache.has(id);
  }

  get(id: string | undefined | null): WebGLTexture | null {
    if (!id) return null;
    const cached = this.cache.get(id);
    if (cached) return cached;
    const entry = this.entries.get(id);
    if (!entry) return null;
    const tex = this.device.createTexture2D(entry.create(), {
      srgb: entry.srgb,
      mipmaps: true,
      wrap: 'repeat',
      anisotropy: 8,
    });
    this.cache.set(id, tex);
    return tex;
  }

  addCanvas(id: string, canvas: HTMLCanvasElement, srgb = true): WebGLTexture {
    const tex = this.device.createTexture2D(canvas, { srgb, mipmaps: true, wrap: 'repeat', anisotropy: 8 });
    this.cache.set(id, tex);
    return tex;
  }

  dispose(): void {
    for (const tex of this.cache.values()) this.device.gl.deleteTexture(tex);
    this.cache.clear();
  }
}
