import { AABB, DEG2RAD, Frustum, Mat3, Mat4, Vec3, clamp, Color } from '@astra/math';
import { log, updateWorldTransforms, type Entity, type World } from '@astra/core';
import { GLDevice, RenderTarget, type ShaderProgram } from './device';
import {
  bloomPrefilterFS,
  compositeFS,
  downsampleFS,
  fullscreenVS,
  fxaaFS,
  gridFS,
  gridVS,
  pbrFS,
  pbrVS,
  shadowFS,
  shadowVS,
  skyFS,
  overlayFS,
  overlayVS,
  upsampleFS,
} from './shaders';
import { MeshLibrary, type GpuMesh } from './mesh';
import { Camera } from './camera';
import { CameraComponent, Material, MaterialLibrary, MeshRenderer, PointLight, SpotLight } from './material';
import { TextureLibrary } from './textures';
import { OverlayRenderer } from './overlay';
import { Gizmo, type GizmoAxis, type GizmoMode } from './gizmo';
import { Transform } from '@astra/core';

export interface RenderOptions {
  showGrid?: boolean;
  gridOpacity?: number;
  selection?: Entity | null;
  showSelectionBounds?: boolean;
  gizmo?: { mode: GizmoMode; hover: GizmoAxis | null } | null;
  quality?: 'low' | 'medium' | 'high';
  time?: number;
  showShadowCascade?: boolean;
}

export interface RenderStats {
  drawCalls: number;
  shadowDrawCalls: number;
  triangles: number;
  objects: number;
  visibleObjects: number;
  culledObjects: number;
  pointLights: number;
  spotLights: number;
  shadowCasters: number;
  width: number;
  height: number;
}

interface DrawItem {
  entity: Entity;
  mesh: GpuMesh;
  material: Material;
  matrix: Mat4;
  distance: number;
  radius: number;
  center: Vec3;
  castShadow: boolean;
  receiveShadow: boolean;
}

interface PointLightData {
  position: Vec3;
  color: Color;
  intensity: number;
  range: number;
}

interface SpotLightData extends PointLightData {
  direction: Vec3;
  cosInner: number;
  cosOuter: number;
}

const SHADOW_SIZE = 2048;
const MAX_POINT_LIGHTS = 16;
const MAX_SPOT_LIGHTS = 8;
const BLOOM_LEVELS = 5;

/**
 * Forward renderer: procedural sky, single-cascade sun shadows, up to 16 point
 * and 8 spot lights, metallic/roughness PBR, HDR bloom, ACES tonemap, FXAA and
 * an always-on-top editor overlay pass.
 */
export class Renderer {
  readonly device: GLDevice;
  readonly meshes: MeshLibrary;
  readonly materials = new MaterialLibrary();
  readonly textures: TextureLibrary;
  readonly overlay: OverlayRenderer;
  readonly gizmo = new Gizmo();
  readonly stats: RenderStats = {
    drawCalls: 0,
    shadowDrawCalls: 0,
    triangles: 0,
    objects: 0,
    visibleObjects: 0,
    culledObjects: 0,
    pointLights: 0,
    spotLights: 0,
    shadowCasters: 0,
    width: 1,
    height: 1,
  };

  private pbrProgram: ShaderProgram;
  private shadowProgram: ShaderProgram;
  private skyProgram: ShaderProgram;
  private gridProgram: ShaderProgram;
  private prefilterProgram: ShaderProgram;
  private downsampleProgram: ShaderProgram;
  private upsampleProgram: ShaderProgram;
  private compositeProgram: ShaderProgram;
  private fxaaProgram: ShaderProgram;

  private hdr: RenderTarget;
  private ldr: RenderTarget;
  private bloom: RenderTarget[] = [];
  private shadow: RenderTarget;

  private emptyVAO: WebGLVertexArrayObject;
  private gridVAO: WebGLVertexArrayObject;
  private gridVBO: WebGLBuffer;

  private frustum = new Frustum();
  private lightFrustum = new Frustum();
  private shadowMatrix = new Mat4();
  private normalMatrix = new Mat3();
  private pointPos = new Float32Array(MAX_POINT_LIGHTS * 4);
  private pointColor = new Float32Array(MAX_POINT_LIGHTS * 4);
  private spotPos = new Float32Array(MAX_SPOT_LIGHTS * 4);
  private spotDir = new Float32Array(MAX_SPOT_LIGHTS * 4);
  private spotColor = new Float32Array(MAX_SPOT_LIGHTS * 4);
  private opaque: DrawItem[] = [];
  private transparent: DrawItem[] = [];
  private pointLights: PointLightData[] = [];
  private spotLights: SpotLightData[] = [];
  private width = 0;
  private height = 0;
  private dpr = 1;
  private disposed = false;

  constructor(
    readonly canvas: HTMLCanvasElement,
    opts: { dpr?: number; materials?: MaterialLibrary } = {},
  ) {
    this.dpr = clamp(opts.dpr ?? Math.min(window.devicePixelRatio || 1, 2), 0.5, 3);
    this.device = new GLDevice(canvas);
    if (opts.materials) this.materials = opts.materials;
    this.meshes = new MeshLibrary(this.device);
    this.textures = new TextureLibrary(this.device);
    this.overlay = new OverlayRenderer(this.device);

    this.pbrProgram = this.device.createProgram(pbrVS, pbrFS, 'pbr');
    this.shadowProgram = this.device.createProgram(shadowVS, shadowFS, 'shadow');
    this.skyProgram = this.device.createProgram(fullscreenVS, skyFS, 'sky');
    this.gridProgram = this.device.createProgram(gridVS, gridFS, 'grid');
    this.prefilterProgram = this.device.createProgram(fullscreenVS, bloomPrefilterFS, 'bloom-prefilter');
    this.downsampleProgram = this.device.createProgram(fullscreenVS, downsampleFS, 'bloom-down');
    this.upsampleProgram = this.device.createProgram(fullscreenVS, upsampleFS, 'bloom-up');
    this.compositeProgram = this.device.createProgram(fullscreenVS, compositeFS, 'composite');
    this.fxaaProgram = this.device.createProgram(fullscreenVS, fxaaFS, 'fxaa');

    this.emptyVAO = this.device.createVertexArray();
    const gl = this.device.gl;
    this.gridVAO = this.device.createVertexArray();
    gl.bindVertexArray(this.gridVAO);
    const e = 260;
    const gridVerts = new Float32Array([-e, -e, e, -e, e, e, -e, -e, e, e, -e, e]);
    this.gridVBO = this.device.createBuffer(gl.ARRAY_BUFFER, gridVerts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridVBO);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const w = canvas.width || 1280;
    const h = canvas.height || 720;
    this.hdr = new RenderTarget(this.device, {
      width: w,
      height: h,
      format: this.device.caps.floatRenderTargets ? 'rgba16f' : 'rgba8',
      depth: 'renderbuffer',
      label: 'hdr',
    });
    this.ldr = new RenderTarget(this.device, { width: w, height: h, format: 'rgba8', depth: 'none', label: 'ldr' });
    this.shadow = new RenderTarget(this.device, {
      width: SHADOW_SIZE,
      height: SHADOW_SIZE,
      color: false,
      depth: 'texture',
      label: 'shadow',
    });
    this.width = w;
    this.height = h;
    this.stats.width = w;
    this.stats.height = h;
    this.createBloomTargets(w, h);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    gl.clearColor(0.02, 0.025, 0.04, 1);
  }

  private createBloomTargets(w: number, h: number): void {
    for (const t of this.bloom) t.dispose();
    this.bloom = [];
    let bw = Math.max(1, Math.floor(w / 2));
    let bh = Math.max(1, Math.floor(h / 2));
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      this.bloom.push(
        new RenderTarget(this.device, {
          width: bw,
          height: bh,
          format: this.device.caps.floatRenderTargets ? 'rgba16f' : 'rgba8',
          depth: 'none',
          filter: 'linear',
          label: `bloom-${i}`,
        }),
      );
      bw = Math.max(1, Math.floor(bw / 2));
      bh = Math.max(1, Math.floor(bh / 2));
    }
  }

  setDpr(dpr: number): void {
    this.dpr = clamp(dpr, 0.5, 3);
  }

  resize(cssWidth: number, cssHeight: number): void {
    const w = Math.max(2, Math.floor(cssWidth * this.dpr));
    const h = Math.max(2, Math.floor(cssHeight * this.dpr));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.device.resize(w, h);
    this.hdr.resize(w, h);
    this.ldr.resize(w, h);
    this.createBloomTargets(w, h);
    this.stats.width = w;
    this.stats.height = h;
  }

  get viewportWidth(): number {
    return this.width / this.dpr;
  }
  get viewportHeight(): number {
    return this.height / this.dpr;
  }

  // ------------------------------------------------------------------ scene

  private collect(world: World, camera: Camera): void {
    this.opaque.length = 0;
    this.transparent.length = 0;
    this.pointLights.length = 0;
    this.spotLights.length = 0;

    updateWorldTransforms(world);
    this.frustum.setFromMatrix(camera.viewProjection);

    let objects = 0;
    let culled = 0;

    for (const entity of world.query(MeshRenderer, Transform)) {
      objects++;
      if (!world.isActiveInHierarchy(entity)) continue;
      const renderer = world.get(entity, MeshRenderer)!;
      if (!renderer.visible) continue;
      const transform = world.get(entity, Transform)!;
      const mesh = this.meshes.getOrFallback(renderer.mesh);
      if (!mesh) continue;

      const scale = transform.worldMatrix.getScale();
      const maxScale = Math.max(Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z));
      const center = mesh.bounds.getCenter().applyMat4(transform.worldMatrix.m);
      const radius = Math.max(mesh.bounds.getSize().length() * 0.5 * maxScale, 0.001);

      let inside = true;
      const planes = this.frustum.planes;
      for (let i = 0; i < 6; i++) {
        const d = planes[i * 4] * center.x + planes[i * 4 + 1] * center.y + planes[i * 4 + 2] * center.z + planes[i * 4 + 3];
        if (d < -radius) {
          inside = false;
          break;
        }
      }
      if (!inside) {
        culled++;
        continue;
      }

      const material = this.materials.get(renderer.material);
      const item: DrawItem = {
        entity,
        mesh,
        material,
        matrix: transform.worldMatrix,
        distance: camera.position.distanceTo(center),
        radius,
        center,
        castShadow: renderer.castShadow && material.castShadow,
        receiveShadow: renderer.receiveShadow,
      };
      if (material.transparent || material.opacity < 0.999) this.transparent.push(item);
      else this.opaque.push(item);
    }

    // Batch opaque draws by material, then mesh, to minimise state changes.
    this.opaque.sort((a, b) => {
      const m = a.material.id.localeCompare(b.material.id);
      if (m !== 0) return m;
      return a.mesh.id.localeCompare(b.mesh.id);
    });
    this.transparent.sort((a, b) => b.distance - a.distance);

    for (const entity of world.query(PointLight, Transform)) {
      if (!world.isActiveInHierarchy(entity)) continue;
      const light = world.get(entity, PointLight)!;
      if (!light.enabled) continue;
      const t = world.get(entity, Transform)!;
      this.pointLights.push({
        position: t.getWorldPosition(),
        color: light.color,
        intensity: light.intensity,
        range: light.range,
      });
    }

    for (const entity of world.query(SpotLight, Transform)) {
      if (!world.isActiveInHierarchy(entity)) continue;
      const light = world.get(entity, SpotLight)!;
      if (!light.enabled) continue;
      const t = world.get(entity, Transform)!;
      this.spotLights.push({
        position: t.getWorldPosition(),
        color: light.color,
        intensity: light.intensity,
        range: light.range,
        direction: t.getForward(),
        cosInner: Math.cos(light.innerAngle * DEG2RAD),
        cosOuter: Math.cos(light.outerAngle * DEG2RAD),
      });
    }

    // Keep the closest lights within the shader budget.
    if (this.pointLights.length > MAX_POINT_LIGHTS) {
      this.pointLights.sort(
        (a, b) => camera.position.distanceTo(a.position) - camera.position.distanceTo(b.position),
      );
      this.pointLights.length = MAX_POINT_LIGHTS;
    }
    if (this.spotLights.length > MAX_SPOT_LIGHTS) {
      this.spotLights.length = MAX_SPOT_LIGHTS;
    }

    this.stats.objects = objects;
    this.stats.visibleObjects = this.opaque.length + this.transparent.length;
    this.stats.culledObjects = culled;
    this.stats.pointLights = this.pointLights.length;
    this.stats.spotLights = this.spotLights.length;
  }

  // ----------------------------------------------------------------- shadow

  private updateShadowMatrix(world: World, camera: Camera): boolean {
    const settings = world.settings;
    const casters = this.opaque.concat(this.transparent).filter((i) => i.castShadow);
    this.stats.shadowCasters = casters.length;
    if (!settings.shadows.enabled || casters.length === 0) return false;

    const sunDir = world.settings.sky.sunDirection.clone().normalize();
    const fov = camera.fov * DEG2RAD;
    const tan = Math.tan(fov * 0.5);
    const far = Math.min(camera.far, settings.shadows.distance);
    const corners: Vec3[] = [];
    const forward = camera.forward();
    const right = camera.right();
    const up = camera.up();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const dir = new Vec3()
        .copy(forward)
        .addScaled(right, sx * tan * camera.aspect)
        .addScaled(up, sy * tan);
      corners.push(camera.position.clone().addScaled(dir, camera.near));
      corners.push(camera.position.clone().addScaled(dir, far));
    }
    const center = new Vec3();
    for (const c of corners) center.add(c);
    center.scale(1 / corners.length);
    let radius = 0;
    for (const c of corners) radius = Math.max(radius, c.distanceTo(center));
    radius = Math.max(radius, 1);

    const upHint = Math.abs(sunDir.y) > 0.985 ? new Vec3(0, 0, 1) : new Vec3(0, 1, 0);
    const eye = center.clone().addScaled(sunDir, -radius * 2.2 - 4);
    let view = Mat4.lookAt(eye, center, upHint);
    const texel = (radius * 2) / SHADOW_SIZE;
    const centerVS = view.transformPoint(center);
    const dxTexel = Math.round(centerVS.x / texel) * texel - centerVS.x;
    const dyTexel = Math.round(centerVS.y / texel) * texel - centerVS.y;
    const m = view.m;
    const shift = new Vec3(
      m[0] * dxTexel + m[4] * dyTexel,
      m[1] * dxTexel + m[5] * dyTexel,
      m[2] * dxTexel + m[6] * dyTexel,
    );
    center.add(shift);
    eye.add(shift);
    view = Mat4.lookAt(eye, center, upHint);

    const proj = Mat4.ortho(-radius, radius, -radius, radius, 0.05, radius * 5 + 20);
    this.shadowMatrix.multiplyMatrices(proj, view);
    this.lightFrustum.setFromMatrix(this.shadowMatrix);
    return true;
  }

  private renderShadowPass(world: World, camera: Camera): void {
    const gl = this.device.gl;
    const hasShadow = this.updateShadowMatrix(world, camera);
    this.stats.shadowDrawCalls = 0;
    this.shadow.bind();
    gl.clear(gl.DEPTH_BUFFER_BIT);
    if (!hasShadow) return;

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.8, 3.2);

    this.shadowProgram.use();
    this.shadowProgram.setMat4('uLightViewProj', this.shadowMatrix);
    for (const item of this.opaque.concat(this.transparent)) {
      if (!item.castShadow) continue;
      const c = item.center;
      const r = item.radius;
      if (!this.lightFrustum.intersectsAABB(new AABB(new Vec3(c.x - r, c.y - r, c.z - r), new Vec3(c.x + r, c.y + r, c.z + r)))) continue;
      this.shadowProgram.setMat4('uModel', item.matrix);
      item.mesh.draw();
      this.stats.shadowDrawCalls++;
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.cullFace(gl.BACK);
  }

  // ------------------------------------------------------------------- draw

  private drawSky(world: World, camera: Camera): void {
    const gl = this.device.gl;
    const sky = world.settings.sky;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    this.skyProgram.use();
    this.skyProgram.setMat4('uInvViewProj', camera.inverseViewProjection);
    this.skyProgram.setColor('uSkyTop', sky.skyTop);
    this.skyProgram.setColor('uSkyHorizon', sky.skyHorizon);
    this.skyProgram.setColor('uGroundColor', sky.groundColor);
    this.skyProgram.setColor('uSunColor', sky.sunColor);
    this.skyProgram.setVec3('uSunDirection', sky.sunDirection.clone().negate().normalize());
    this.skyProgram.setFloat('uSunSize', sky.sunSize);
    this.skyProgram.setFloat('uHaze', sky.haze);
    this.skyProgram.setFloat('uIntensity', 1);
    gl.bindVertexArray(this.emptyVAO);
    this.device.drawFullscreen();
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    this.stats.drawCalls++;
  }

  private bindMaterialUniforms(program: ShaderProgram, material: Material, shadowsEnabled: boolean): void {
    program.setVec4('uAlbedo', [material.albedo.r, material.albedo.g, material.albedo.b, material.albedo.a]);
    program.setVec3('uEmissive', [material.emissive.r, material.emissive.g, material.emissive.b]);
    program.setFloat('uEmissiveStrength', material.emissiveStrength);
    program.setFloat('uMetallic', material.metallic);
    program.setFloat('uRoughness', material.roughness);
    program.setFloat('uAO', material.ao);
    program.setFloat('uOpacity', material.opacity);
    program.setVec2('uUVScale', [material.uvScale.x, material.uvScale.y]);
    program.setFloat('uNormalStrength', material.normalStrength);

    let flags = 0;
    const albedo = this.textures.get(material.albedoTexture);
    if (albedo) flags |= 1;
    const normal = this.textures.get(material.normalTexture);
    if (normal) flags |= 2;
    const rough = this.textures.get(material.roughnessTexture);
    if (rough) flags |= 4;
    if (material.unlit) flags |= 8;
    program.setInt('uFlags', flags);
    program.setTexture('uAlbedoTex', albedo, 1);
    program.setTexture('uNormalTex', normal, 2);
    program.setTexture('uRoughnessTex', rough, 3);
    program.setBool('uShadowEnabled', shadowsEnabled);
  }

  private drawItems(world: World, camera: Camera, items: DrawItem[], transparent: boolean): void {
    const gl = this.device.gl;
    const settings = world.settings;
    const program = this.pbrProgram;
    program.use();

    program.setMat4('uViewProj', camera.viewProjection);
    program.setVec3('uCameraPos', [camera.position.x, camera.position.y, camera.position.z]);

    const sun = settings.sky;
    program.setVec3('uSunDir', sun.sunDirection.clone().normalize());
    program.setVec3('uSunColor', [
      sun.sunColor.r * sun.sunIntensity * settings.lightIntensity,
      sun.sunColor.g * sun.sunIntensity * settings.lightIntensity,
      sun.sunColor.b * sun.sunIntensity * settings.lightIntensity,
    ]);
    program.setVec3('uAmbientSky', [
      sun.skyHorizon.r * sun.ambient * settings.lightIntensity,
      sun.skyHorizon.g * sun.ambient * settings.lightIntensity,
      sun.skyHorizon.b * sun.ambient * settings.lightIntensity,
    ]);
    program.setVec3('uAmbientGround', [
      sun.groundColor.r * sun.ambient * settings.lightIntensity,
      sun.groundColor.g * sun.ambient * settings.lightIntensity,
      sun.groundColor.b * sun.ambient * settings.lightIntensity,
    ]);
    program.setFloat('uAmbientIntensity', 1);

    program.setInt('uPointCount', this.pointLights.length);
    for (let i = 0; i < this.pointLights.length; i++) {
      const l = this.pointLights[i];
      this.pointPos[i * 4] = l.position.x;
      this.pointPos[i * 4 + 1] = l.position.y;
      this.pointPos[i * 4 + 2] = l.position.z;
      this.pointPos[i * 4 + 3] = l.range;
      this.pointColor[i * 4] = l.color.r * l.intensity * settings.lightIntensity;
      this.pointColor[i * 4 + 1] = l.color.g * l.intensity * settings.lightIntensity;
      this.pointColor[i * 4 + 2] = l.color.b * l.intensity * settings.lightIntensity;
      this.pointColor[i * 4 + 3] = 1;
    }
    program.setVec4Array('uPointPos', this.pointPos);
    program.setVec4Array('uPointColor', this.pointColor);

    program.setInt('uSpotCount', this.spotLights.length);
    for (let i = 0; i < this.spotLights.length; i++) {
      const l = this.spotLights[i];
      this.spotPos[i * 4] = l.position.x;
      this.spotPos[i * 4 + 1] = l.position.y;
      this.spotPos[i * 4 + 2] = l.position.z;
      this.spotPos[i * 4 + 3] = l.range;
      this.spotDir[i * 4] = l.direction.x;
      this.spotDir[i * 4 + 1] = l.direction.y;
      this.spotDir[i * 4 + 2] = l.direction.z;
      this.spotDir[i * 4 + 3] = l.cosInner;
      this.spotColor[i * 4] = l.color.r * l.intensity * settings.lightIntensity;
      this.spotColor[i * 4 + 1] = l.color.g * l.intensity * settings.lightIntensity;
      this.spotColor[i * 4 + 2] = l.color.b * l.intensity * settings.lightIntensity;
      this.spotColor[i * 4 + 3] = l.cosOuter;
    }
    program.setVec4Array('uSpotPos', this.spotPos);
    program.setVec4Array('uSpotDir', this.spotDir);
    program.setVec4Array('uSpotColor', this.spotColor);

    const fog = settings.fog;
    program.setBool('uFogEnabled', fog.enabled);
    program.setVec3('uFogColor', [fog.color.r, fog.color.g, fog.color.b]);
    program.setFloat('uFogDensity', fog.density);
    program.setFloat('uFogHeight', fog.height);
    program.setFloat('uFogFalloff', fog.heightFalloff);
    program.setMat4('uLightViewProj', this.shadowMatrix);
    program.setFloat('uShadowBias', settings.shadows.bias);
    program.setFloat('uShadowSoftness', settings.shadows.softness);
    program.setTexture('uShadowMap', this.shadow.depthTexture, 0);

    let lastMaterialId = '';
    let lastCull = -1;
    for (const item of items) {
      if (item.material.id !== lastMaterialId) {
        this.bindMaterialUniforms(program, item.material, settings.shadows.enabled);
        lastMaterialId = item.material.id;
      }
      program.setBool('uShadowEnabled', settings.shadows.enabled && item.receiveShadow);

      const cull = item.material.doubleSided ? 0 : 1;
      if (cull !== lastCull) {
        if (cull === 0) gl.disable(gl.CULL_FACE);
        else gl.enable(gl.CULL_FACE);
        lastCull = cull;
      }

      program.setMat4('uModel', item.matrix);
      Mat3.normalMatrix(item.matrix, this.normalMatrix);
      program.setMat3('uNormalMatrix', this.normalMatrix);
      item.mesh.draw();
      this.stats.drawCalls++;
      this.stats.triangles += item.mesh.triangleCount;
    }

    if (!transparent) gl.enable(gl.CULL_FACE);
  }

  private drawGrid(world: World, camera: Camera, opacity: number): void {
    const gl = this.device.gl;
    this.gridProgram.use();
    this.gridProgram.setMat4('uViewProj', camera.viewProjection);
    const center = new Vec3(
      Math.round(camera.position.x / 10) * 10,
      0.015,
      Math.round(camera.position.z / 10) * 10,
    );
    this.gridProgram.setVec2('uCenter', [center.x, center.z]);
    this.gridProgram.setVec3('uCameraPos', [camera.position.x, camera.position.y, camera.position.z]);
    this.gridProgram.setVec3('uLineColor', [0.32, 0.38, 0.45]);
    this.gridProgram.setVec3('uMajorColor', [0.55, 0.62, 0.72]);
    this.gridProgram.setFloat('uOpacity', opacity);
    this.gridProgram.setFloat('uFadeStart', 34);
    this.gridProgram.setFloat('uFadeEnd', 120);

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.gridVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    this.stats.drawCalls++;
  }

  // ------------------------------------------------------------------- post

  private drawBloom(settings: World['settings']): void {
    const gl = this.device.gl;
    if (!settings.post.bloom) return;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.emptyVAO);

    const scene = this.hdr;
    this.bloom[0].bind();
    this.prefilterProgram.use();
    this.prefilterProgram.setTexture('uSource', scene.colorTexture, 0);
    this.prefilterProgram.setFloat('uThreshold', settings.post.bloomThreshold);
    this.prefilterProgram.setFloat('uSoftKnee', 0.6);
    this.device.drawFullscreen();

    this.downsampleProgram.use();
    for (let i = 1; i < this.bloom.length; i++) {
      const src = this.bloom[i - 1];
      this.bloom[i].bind();
      this.downsampleProgram.setTexture('uSource', src.colorTexture, 0);
      this.downsampleProgram.setVec2('uTexel', [1 / src.width, 1 / src.height]);
      this.device.drawFullscreen();
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.upsampleProgram.use();
    for (let i = this.bloom.length - 2; i >= 0; i--) {
      const src = this.bloom[i + 1];
      this.bloom[i].bind();
      this.upsampleProgram.setTexture('uSource', src.colorTexture, 0);
      this.upsampleProgram.setVec2('uTexel', [1 / src.width, 1 / src.height]);
      this.upsampleProgram.setFloat('uWeight', 1);
      this.device.drawFullscreen();
    }
    gl.disable(gl.BLEND);
  }

  private drawComposite(settings: World['settings']): void {
    const gl = this.device.gl;
    this.compositeProgram.use();
    this.compositeProgram.setTexture('uScene', this.hdr.colorTexture, 0);
    this.compositeProgram.setTexture('uBloom', this.bloom[0].colorTexture, 1);
    this.compositeProgram.setFloat('uBloomIntensity', settings.post.bloom ? settings.post.bloomIntensity : 0);
    this.compositeProgram.setFloat('uExposure', settings.post.exposure);
    this.compositeProgram.setFloat('uVignette', settings.post.vignette);
    this.compositeProgram.setFloat('uSaturation', settings.post.saturation);
    this.compositeProgram.setFloat('uContrast', settings.post.contrast);
    this.compositeProgram.setInt('uToneMapping', settings.post.toneMapping === 'aces' ? 0 : settings.post.toneMapping === 'reinhard' ? 1 : 2);
    gl.bindVertexArray(this.emptyVAO);
    this.device.drawFullscreen();
    this.stats.drawCalls++;
  }

  private drawFXAA(): void {
    const gl = this.device.gl;
    this.fxaaProgram.use();
    this.fxaaProgram.setTexture('uSource', this.ldr.colorTexture, 0);
    this.fxaaProgram.setVec2('uTexel', [1 / this.ldr.width, 1 / this.ldr.height]);
    gl.bindVertexArray(this.emptyVAO);
    this.device.drawFullscreen();
    this.stats.drawCalls++;
  }

  // ----------------------------------------------------------------- render

  private currentCamera: Camera | null = null;
  private currentWorld: World | null = null;

  render(world: World, camera: Camera, options: RenderOptions = {}): void {
    if (this.disposed) return;
    const gl = this.device.gl;
    const settings = world.settings;
    this.currentWorld = world;
    this.currentCamera = camera;

    camera.aspect = this.width / Math.max(this.height, 1);
    camera.markDirty();
    camera.update();

    this.stats.drawCalls = 0;
    this.stats.shadowDrawCalls = 0;
    this.stats.triangles = 0;

    this.collect(world, camera);

    // Shadow pass first, it leaves the shadow framebuffer bound.
    this.renderShadowPass(world, camera);

    // ---------------------------------------------------------- scene pass
    this.hdr.bind();
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE);

    if (settings.background === 'sky') {
      this.drawSky(world, camera);
    } else {
      const c = settings.backgroundColor;
      gl.clearColor(c.r, c.g, c.b, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    gl.enable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    this.drawItems(world, camera, this.opaque, false);

    if (this.transparent.length > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      this.drawItems(world, camera, this.transparent, true);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    if (options.showGrid !== false) {
      this.drawGrid(world, camera, options.gridOpacity ?? 0.55);
    }

    // ------------------------------------------------------------ post pass
    this.drawBloom(settings);

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    const useFxaa = settings.post.fxaa && options.quality !== 'low';
    if (useFxaa) {
      this.ldr.bind();
      this.drawComposite(settings);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
      this.drawFXAA();
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
      this.drawComposite(settings);
    }

    // --------------------------------------------------------- overlay pass
    this.drawOverlay(world, camera, options);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
  }

  private drawOverlay(world: World, camera: Camera, options: RenderOptions): void {
    const selection = options.selection ?? null;
    const overlay = this.overlay;
    const cssW = this.viewportWidth;
    const cssH = this.viewportHeight;
    overlay.begin(camera, this.width, this.height);
    this.gizmo.pixelScale = this.dpr;

    const pxScale = this.dpr;
    const selectionColor = Color.fromHex('#ffb545');

    if (selection !== null && world.isAlive(selection)) {
      const bounds = this.computeEntityBounds(world, selection);
      if (bounds && options.showSelectionBounds !== false) {
        overlay.box(bounds, null, selectionColor, 1.6 * pxScale);
      }
      if (options.gizmo) {
        this.gizmo.mode = options.gizmo.mode;
        this.gizmo.hover = options.gizmo.hover;
        const t = world.getTransform(selection);
        if (t) {
          const origin = t.getWorldPosition();
          this.gizmo.build(overlay, camera, origin, cssW, cssH);
        }
      }
    }

    overlay.flush();
    void cssW;
    void cssH;
  }

  // --------------------------------------------------------------- helpers

  /** Build a Camera from the primary Camera component, falling back to `fallback`. */
  getSceneCamera(world: World, fallback: Camera): Camera {
    const cameras = world.query(CameraComponent, Transform);
    if (cameras.length === 0) return fallback;
    let chosen = cameras[0];
    for (const e of cameras) {
      const c = world.get(e, CameraComponent)!;
      if (c.primary) {
        chosen = e;
        break;
      }
    }
    const comp = world.get(chosen, CameraComponent)!;
    const t = world.get(chosen, Transform)!;
    fallback.setFromTransform(t, comp.fov, comp.near, comp.far);
    fallback.aspect = this.width / Math.max(this.height, 1);
    fallback.markDirty();
    fallback.update(true);
    return fallback;
  }

  pickEntity(world: World, camera: Camera, screenX: number, screenY: number): Entity | null {
    const ray = camera.screenToRay(screenX, screenY, this.viewportWidth, this.viewportHeight);
    let best: Entity | null = null;
    let bestDistance = Infinity;
    const inv = new Mat4();
    for (const entity of world.query(MeshRenderer, Transform)) {
      if (!world.isActiveInHierarchy(entity)) continue;
      const renderer = world.get(entity, MeshRenderer)!;
      if (!renderer.visible) continue;
      const mesh = this.meshes.getOrFallback(renderer.mesh);
      const t = world.get(entity, Transform);
      if (!mesh || !t) continue;
      inv.copy(t.worldMatrix).invert();
      const localOrigin = ray.origin.clone().applyMat4(inv.m);
      const localDir = ray.direction.clone().applyMat4(inv.m);
      const hit = mesh.bounds.intersectRay(localOrigin, localDir);
      if (hit >= 0) {
        const localHit = localOrigin.clone().addScaled(localDir, hit);
        const worldHit = localHit.applyMat4(t.worldMatrix.m);
        const distance = worldHit.distanceTo(camera.position);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = entity;
        }
      }
    }
    return best;
  }

  /** Union of the world-space bounds of an entity and its descendants. */
  computeEntityBounds(world: World, entity: Entity): AABB | null {
    const out = new AABB();
    const walk = (e: Entity) => {
      const t = world.get(e, Transform);
      const mr = world.get(e, MeshRenderer);
      if (t && mr && mr.visible) {
        const mesh = this.meshes.get(mr.mesh);
        if (mesh) out.expandByBox(mesh.bounds.clone().applyMat4(t.worldMatrix, new AABB()));
      }
      for (const child of world.getChildren(e)) walk(child);
    };
    walk(entity);
    return out.isEmpty() ? null : out;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hdr.dispose();
    this.ldr.dispose();
    for (const t of this.bloom) t.dispose();
    this.shadow.dispose();
    this.meshes.dispose();
    this.textures.dispose();
    this.overlay.dispose();
    this.device.gl.deleteBuffer(this.gridVBO);
    this.device.gl.deleteVertexArray(this.gridVAO);
    this.device.gl.deleteVertexArray(this.emptyVAO);
    for (const p of [
      this.pbrProgram,
      this.shadowProgram,
      this.skyProgram,
      this.gridProgram,
      this.prefilterProgram,
      this.downsampleProgram,
      this.upsampleProgram,
      this.compositeProgram,
      this.fxaaProgram,
    ]) {
      this.device.gl.deleteProgram(p.program);
    }
    this.device.dispose();
    log.debug('Renderer disposed', 'renderer');
  }
}


