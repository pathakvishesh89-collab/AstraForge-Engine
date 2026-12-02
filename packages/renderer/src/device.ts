import { Mat3, Mat4, Vec2, Vec3, Vec4, Color } from '@astra/math';
import { log } from '@astra/core';

export interface DeviceCaps {
  maxTextureSize: number;
  maxCubeMapSize: number;
  maxVertexAttribs: number;
  maxSamples: number;
  maxVertexUniformVectors: number;
  maxFragmentUniformVectors: number;
  renderer: string;
  vendor: string;
  floatRenderTargets: boolean;
  anisotropy: number;
  shaderVersion: string;
}

export class ShaderProgram {
  readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private attribs = new Map<string, number>();

  constructor(
    private readonly device: GLDevice,
    readonly program: WebGLProgram,
    readonly name: string,
  ) {}

  use(): this {
    this.device.useProgram(this.program);
    return this;
  }

  location(name: string): WebGLUniformLocation | null {
    if (this.uniforms.has(name)) return this.uniforms.get(name)!;
    const loc = this.device.gl.getUniformLocation(this.program, name);
    this.uniforms.set(name, loc);
    return loc;
  }

  attribLocation(name: string): number {
    if (this.attribs.has(name)) return this.attribs.get(name)!;
    const loc = this.device.gl.getAttribLocation(this.program, name);
    this.attribs.set(name, loc);
    return loc;
  }

  setInt(name: string, v: number): this {
    this.device.gl.uniform1i(this.location(name), v);
    return this;
  }
  setFloat(name: string, v: number): this {
    this.device.gl.uniform1f(this.location(name), v);
    return this;
  }
  setBool(name: string, v: boolean): this {
    this.device.gl.uniform1i(this.location(name), v ? 1 : 0);
    return this;
  }
  setVec2(name: string, v: Vec2 | [number, number]): this {
    const a = Array.isArray(v) ? v : [v.x, v.y];
    this.device.gl.uniform2f(this.location(name), a[0], a[1]);
    return this;
  }
  setVec3(name: string, v: Vec3 | [number, number, number]): this {
    const a = Array.isArray(v) ? v : [v.x, v.y, v.z];
    this.device.gl.uniform3f(this.location(name), a[0], a[1], a[2]);
    return this;
  }
  setVec4(name: string, v: Vec4 | Color | [number, number, number, number]): this {
    const a: number[] = Array.isArray(v)
      ? v
      : v instanceof Color
        ? [v.r, v.g, v.b, v.a]
        : [v.x, v.y, v.z, v.w];
    this.device.gl.uniform4f(this.location(name), a[0], a[1], a[2], a[3]);
    return this;
  }
  setColor(name: string, c: Color): this {
    this.device.gl.uniform3f(this.location(name), c.r, c.g, c.b);
    return this;
  }
  setMat3(name: string, m: Mat3): this {
    this.device.gl.uniformMatrix3fv(this.location(name), false, m.m);
    return this;
  }
  setMat4(name: string, m: Mat4): this {
    this.device.gl.uniformMatrix4fv(this.location(name), false, m.m);
    return this;
  }
  setFloatArray(name: string, values: Float32Array): this {
    this.device.gl.uniform1fv(this.location(name), values);
    return this;
  }
  setVec4Array(name: string, values: Float32Array): this {
    this.device.gl.uniform4fv(this.location(name), values);
    return this;
  }
  setTexture(name: string, texture: WebGLTexture | null, unit: number): this {
    const gl = this.device.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.location(name), unit);
    return this;
  }
}

export interface TextureOptions {
  wrap?: 'repeat' | 'clamp' | 'mirror';
  filter?: 'linear' | 'nearest';
  mipmaps?: boolean;
  srgb?: boolean;
  flipY?: boolean;
  anisotropy?: number;
}

export interface RenderTargetOptions {
  width: number;
  height: number;
  color?: boolean;
  format?: 'rgba8' | 'rgba16f';
  depth?: 'texture' | 'renderbuffer' | 'none';
  filter?: 'linear' | 'nearest';
  wrap?: 'clamp' | 'repeat';
  label?: string;
}

/** A framebuffer with an optional color texture and depth attachment. */
export class RenderTarget {
  fbo: WebGLFramebuffer | null = null;
  colorTexture: WebGLTexture | null = null;
  depthTexture: WebGLTexture | null = null;
  depthBuffer: WebGLRenderbuffer | null = null;
  width: number;
  height: number;

  constructor(
    private readonly device: GLDevice,
    public options: RenderTargetOptions,
  ) {
    this.width = Math.max(1, Math.floor(options.width));
    this.height = Math.max(1, Math.floor(options.height));
    this.create();
  }

  private create(): void {
    const gl = this.device.gl;
    const o = this.options;
    this.dispose();

    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);

    if (o.color !== false) {
      this.colorTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.colorTexture);
      const internal = o.format === 'rgba16f' ? gl.RGBA16F : gl.RGBA8;
      const type = o.format === 'rgba16f' ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, this.width, this.height, 0, gl.RGBA, type, null);
      const filter = o.filter === 'nearest' ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, o.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, o.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.colorTexture, 0);
    }

    if (o.depth === 'texture') {
      this.depthTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.depthTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.width, this.height, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depthTexture, 0);
      if (o.color === false) {
        gl.drawBuffers([gl.NONE]);
        gl.readBuffer(gl.NONE);
      }
    } else if (o.depth === 'renderbuffer') {
      this.depthBuffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthBuffer);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, this.width, this.height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthBuffer);
    }

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      log.error(`Render target "${o.label ?? 'unnamed'}" incomplete (0x${status.toString(16)})`, 'renderer');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  resize(width: number, height: number): boolean {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height) return false;
    this.width = w;
    this.height = h;
    this.options.width = w;
    this.options.height = h;
    this.create();
    return true;
  }

  bind(clear = false): void {
    const gl = this.device.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.width, this.height);
    if (clear && this.options.color !== false) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  dispose(): void {
    const gl = this.device.gl;
    if (this.colorTexture) gl.deleteTexture(this.colorTexture);
    if (this.depthTexture) gl.deleteTexture(this.depthTexture);
    if (this.depthBuffer) gl.deleteRenderbuffer(this.depthBuffer);
    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    this.colorTexture = null;
    this.depthTexture = null;
    this.depthBuffer = null;
    this.fbo = null;
  }
}

/**
 * Thin, honest WebGL2 wrapper: context creation, capability probing, shader
 * compilation with readable errors, and the few shared helpers the renderer needs.
 */
export class GLDevice {
  readonly gl: WebGL2RenderingContext;
  readonly caps: DeviceCaps;
  readonly isWebGL2: boolean;
  private boundProgram: WebGLProgram | null = null;
  private activeTextureUnit = -1;

  constructor(readonly canvas: HTMLCanvasElement, opts: { alpha?: boolean; antialias?: boolean } = {}) {
    const gl = canvas.getContext('webgl2', {
      alpha: opts.alpha ?? false,
      antialias: opts.antialias ?? false,
      depth: true,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      desynchronized: true,
    });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.isWebGL2 = true;

    // Needed for half-float render targets (HDR pipeline).
    const floatExt = gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');

    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.caps = {
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      maxCubeMapSize: gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE),
      maxVertexAttribs: gl.getParameter(gl.MAX_VERTEX_ATTRIBS),
      maxSamples: gl.getParameter(gl.MAX_SAMPLES),
      maxVertexUniformVectors: gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS),
      maxFragmentUniformVectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      renderer: dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'WebGL2',
      vendor: dbg ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)) : 'unknown',
      floatRenderTargets: !!floatExt,
      anisotropy: aniso ? gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 0,
      shaderVersion: String(gl.getParameter(gl.SHADING_LANGUAGE_VERSION)),
    };
    if (!floatExt) log.warn('EXT_color_buffer_float missing — falling back to LDR render targets.', 'renderer');
    log.info(`Renderer: ${this.caps.renderer}`, 'renderer');
  }

  get drawingBufferWidth(): number {
    return this.gl.drawingBufferWidth;
  }
  get drawingBufferHeight(): number {
    return this.gl.drawingBufferHeight;
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  useProgram(program: WebGLProgram | null): void {
    if (this.boundProgram === program) return;
    this.gl.useProgram(program);
    this.boundProgram = program;
  }

  createProgram(vertexSource: string, fragmentSource: string, name: string): ShaderProgram {
    const gl = this.gl;
    const compile = (type: number, source: string): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(shader) ?? 'unknown error';
        log.error(`Shader "${name}" ${type === gl.VERTEX_SHADER ? 'vertex' : 'fragment'} compile failed: ${info}`, 'renderer', source);
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, vertexSource);
    const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    if (!program) throw new Error(`Could not allocate GL program "${name}"`);
    if (vs) gl.attachShader(program, vs);
    if (fs) gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      log.error(`Shader "${name}" link failed: ${gl.getProgramInfoLog(program)}`, 'renderer');
    }
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return new ShaderProgram(this, program, name);
  }

  createTexture2D(source: TexImageSource | null, opts: TextureOptions = {}): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const wrap = opts.wrap === 'clamp' ? gl.CLAMP_TO_EDGE : opts.wrap === 'mirror' ? gl.MIRRORED_REPEAT : gl.REPEAT;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    const nearest = opts.filter === 'nearest';
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : opts.mipmaps === false ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, opts.flipY ?? false);
    if (source) {
      if (opts.srgb) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      }
      if (opts.mipmaps !== false) gl.generateMipmap(gl.TEXTURE_2D);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (opts.anisotropy && this.caps.anisotropy > 0) {
      const ext = gl.getExtension('EXT_texture_filter_anisotropic');
      if (ext) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(opts.anisotropy, this.caps.anisotropy));
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
    }
    return tex;
  }

  createBuffer(target: number, data: ArrayBufferView | ArrayBuffer, usage = this.gl.STATIC_DRAW): WebGLBuffer {
    const gl = this.gl;
    const buffer = gl.createBuffer()!;
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data as BufferSource, usage);
    gl.bindBuffer(target, null);
    return buffer;
  }

  createVertexArray(): WebGLVertexArrayObject {
    const vao = this.gl.createVertexArray();
    if (!vao) throw new Error('Could not create vertex array object');
    return vao;
  }

  /** Fullscreen triangle in NDC. Requires a bound VAO (an empty one is fine). */
  drawFullscreen(): void {
    const gl = this.gl;
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  setViewport(x: number, y: number, w: number, h: number): void {
    this.gl.viewport(x, y, Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h)));
  }

  dispose(): void {
    // Contexts are released by the browser when the canvas goes away; explicitly
    // lose it so GPU memory is reclaimed on editor teardown.
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
