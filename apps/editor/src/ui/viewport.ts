import { Quat, Vec3, clamp } from '@astra/math';
import { h, icon, iconButton } from './dom';
import type { Editor } from '../editor';
import type { GizmoMode } from '@astra/renderer';

type DragKind = 'none' | 'gizmo' | 'orbit' | 'pan' | 'look';

/**
 * The editor viewport: canvas hosting the engine render, mouse camera controls,
 * click selection and gizmo dragging.
 */
export class Viewport {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  private hudFps: HTMLElement;
  private hudFrame: HTMLElement;
  private hudDraws: HTMLElement;
  private hudTris: HTMLElement;
  private hudObjects: HTMLElement;
  private overlay: HTMLElement;
  private playBadge: HTMLElement;
  private cameraSpeed: HTMLElement;
  private gridBtn: HTMLButtonElement;

  private dragging: DragKind = 'none';
  private lastX = 0;
  private lastY = 0;
  private pointerInside = false;
  private keys = new Set<string>();
  private dragStart: { position: Vec3; rotation: Quat; scale: Vec3 } | null = null;
  private orbitPivot = new Vec3();
  private looking = false;
  private resizeObserver: ResizeObserver;
  private pendingResize = true;

  constructor(
    private readonly editor: Editor,
    canvas: HTMLCanvasElement,
  ) {
    this.canvas = canvas;
    this.canvas.className = 'viewport-canvas';
    this.canvas.tabIndex = 0;
    this.hudFps = h('span', { class: 'hud-value', text: '60' });
    this.hudFrame = h('span', { class: 'hud-value', text: '16.6ms' });
    this.hudDraws = h('span', { class: 'hud-value', text: '0' });
    this.hudTris = h('span', { class: 'hud-value', text: '0' });
    this.hudObjects = h('span', { class: 'hud-value', text: '0' });
    this.cameraSpeed = h('span', { class: 'hud-value', text: '9.0' });
    this.playBadge = h(
      'div',
      { class: 'play-badge hidden' },
      h('span', { class: 'play-dot' }),
      h('span', { text: 'PLAYING' }),
    );

    this.overlay = h(
      'div',
      { class: 'viewport-overlay' },
      h(
        'div',
        { class: 'viewport-toolbar' },
        this.toolButton('move', 'Translate (1)', () => this.editor.setGizmoMode('translate'), 'translate'),
        this.toolButton('rotate', 'Rotate (2)', () => this.editor.setGizmoMode('rotate'), 'rotate'),
        this.toolButton('scale', 'Scale (3)', () => this.editor.setGizmoMode('scale'), 'scale'),
        h('span', { class: 'toolbar-divider' }),
        (this.gridBtn = this.gridButton()),
        iconButton('search', 'Focus selection (F)', () => this.editor.focusSelection()),
        iconButton('settings', 'Scene environment', () => this.editor.showEnvironment()),
      ),
      h(
        'div',
        { class: 'viewport-hud' },
        h('span', { class: 'hud-chip' }, h('span', { class: 'hud-label', text: 'FPS' }), this.hudFps),
        h('span', { class: 'hud-chip' }, h('span', { class: 'hud-label', text: 'CPU' }), this.hudFrame),
        h('span', { class: 'hud-chip' }, h('span', { class: 'hud-label', text: 'DRAWS' }), this.hudDraws),
        h('span', { class: 'hud-chip' }, h('span', { class: 'hud-label', text: 'TRIS' }), this.hudTris),
        h('span', { class: 'hud-chip' }, h('span', { class: 'hud-label', text: 'OBJECTS' }), this.hudObjects),
        h('span', { class: 'hud-chip hud-hint' }, h('span', { class: 'hud-label', text: 'SPEED' }), this.cameraSpeed),
      ),
      this.playBadge,
      h(
        'div',
        { class: 'viewport-hint' },
        h('kbd', null, 'RMB'), ' look · ',
        h('kbd', null, 'MMB'), ' orbit · ',
        h('kbd', null, 'WASD'), ' fly · ',
        h('kbd', null, 'F'), ' focus',
      ),
    );

    this.root = h('div', { class: 'viewport' }, this.canvas, this.overlay);
    this.attach();
    this.resizeObserver = new ResizeObserver(() => {
      this.pendingResize = true;
    });
    this.resizeObserver.observe(this.root);
  }

  private toolButton(iconName: string, title: string, onClick: () => void, mode: GizmoMode): HTMLButtonElement {
    const btn = h(
      'button',
      {
        class: 'icon-btn tool-btn',
        title,
        dataset: { mode },
        on: { click: onClick },
      },
      icon(iconName, 15),
    );
    return btn;
  }

  private gridButton(): HTMLButtonElement {
    const btn = h(
      'button',
      { class: 'icon-btn tool-btn active', title: 'Toggle grid (G)', on: { click: () => this.editor.toggleGrid() } },
      icon('grid', 15),
    );
    return btn;
  }

  syncToolbar(): void {
    for (const btn of this.overlay.querySelectorAll<HTMLButtonElement>('.tool-btn[data-mode]')) {
      btn.classList.toggle('active', btn.dataset.mode === this.editor.gizmoMode);
    }
    this.gridBtn?.classList.toggle('active', this.editor.showGrid);
  }

  private attach(): void {
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    canvas.addEventListener('pointercancel', () => this.endDrag());
    canvas.addEventListener('pointerenter', () => (this.pointerInside = true));
    canvas.addEventListener('pointerleave', () => (this.pointerInside = false));
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('keydown', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      if (this.isTyping(e.target)) return;
      this.keys.add(e.code);
      if (e.code === 'Escape') this.endDrag();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== canvas && this.dragging === 'look') {
        this.dragging = 'none';
        this.looking = false;
        this.editor.forceRedraw();
      }
    });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      this.editor.engine.editorCamera.look(e.movementX, e.movementY);
      this.editor.engine.editorCamera.sync(this.cameraAspect());
    });
  }

  private isTyping(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  private camera() {
    return this.editor.engine.editorCamera;
  }

  private cameraAspect(): number {
    return this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
  }

  private localPoint(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onPointerDown(e: PointerEvent): void {
    this.canvas.focus();
    if (this.editor.engine.mode !== 'edit') return;
    const { x, y } = this.localPoint(e);
    this.lastX = e.clientX;
    this.lastY = e.clientY;

    if (e.button === 2) {
      // right mouse: free look
      this.dragging = 'look';
      this.editor.engine.audio.unlock();
      const req = this.canvas.requestPointerLock?.bind(this.canvas);
      try {
        const result = req?.() as unknown as Promise<void> | undefined;
        if (result && typeof (result as any).catch === 'function') (result as any).catch(() => (this.looking = true));
      } catch {
        this.looking = true;
      }
      e.preventDefault();
      return;
    }

    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      this.dragging = e.altKey ? 'orbit' : 'pan';
      const selection = this.editor.selection;
      const bounds = selection !== null ? this.editor.engine.renderer.computeEntityBounds(this.editor.engine.world, selection) : null;
      this.orbitPivot.copy(bounds ? bounds.getCenter() : this.camera().focusPoint());
      e.preventDefault();
      return;
    }

    if (e.button !== 0) return;

    const world = this.editor.engine.world;
    const camera = this.camera().sync(this.cameraAspect());
    const selection = this.editor.selection;
    if (selection !== null && world.isAlive(selection)) {
      const transform = world.getTransform(selection);
      if (transform) {
        const origin = transform.getWorldPosition();
        const axis = this.editor.engine.renderer.gizmo.hitTest(camera, x, y, this.canvas.clientWidth, this.canvas.clientHeight, origin);
        if (axis) {
          const ray = camera.screenToRay(x, y, this.canvas.clientWidth, this.canvas.clientHeight);
          this.editor.engine.renderer.gizmo.beginDrag(camera, origin, axis, ray);
          this.dragStart = {
            position: transform.position.clone(),
            rotation: transform.rotation.clone(),
            scale: transform.scale.clone(),
          };
          this.dragging = 'gizmo';
          this.canvas.setPointerCapture(e.pointerId);
          e.preventDefault();
          return;
        }
      }
    }

    const picked = this.editor.engine.renderer.pickEntity(world, camera, x, y);
    this.editor.select(picked);
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.editor.engine.mode !== 'edit') return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;

    if (this.dragging === 'gizmo') {
      this.dragGizmo(e);
      return;
    }
    if (this.dragging === 'orbit') {
      this.camera().orbitAround(this.orbitPivot, dx, dy);
      this.editor.forceRedraw();
      return;
    }
    if (this.dragging === 'pan') {
      this.camera().pan(dx, dy, this.canvas.clientHeight);
      this.editor.forceRedraw();
      return;
    }
    if (this.dragging === 'look' && this.looking) {
      this.camera().look(dx, dy);
      this.editor.forceRedraw();
      return;
    }
    if (this.dragging === 'none' && this.pointerInside && this.editor.selection !== null) {
      // hover highlight for gizmo axes
      const world = this.editor.engine.world;
      const transform = world.getTransform(this.editor.selection);
      if (transform) {
        const { x, y } = this.localPoint(e);
        const camera = this.camera().sync(this.cameraAspect());
        const hover = this.editor.engine.renderer.gizmo.hitTest(
          camera,
          x,
          y,
          this.canvas.clientWidth,
          this.canvas.clientHeight,
          transform.getWorldPosition(),
        );
        if (hover !== this.editor.engine.renderer.gizmo.hover) {
          this.editor.engine.renderer.gizmo.hover = hover;
          this.editor.forceRedraw();
        }
      }
    }
  }

  private dragGizmo(e: PointerEvent): void {
    const world = this.editor.engine.world;
    const entity = this.editor.selection;
    if (entity === null || !world.isAlive(entity) || !this.dragStart) return;
    const transform = world.getTransform(entity);
    if (!transform) return;
    const { x, y } = this.localPoint(e);
    const camera = this.camera().sync(this.cameraAspect());
    const ray = camera.screenToRay(x, y, this.canvas.clientWidth, this.canvas.clientHeight);
    const snapMode = e.ctrlKey || e.metaKey;
    const gizmo = this.editor.engine.renderer.gizmo;
    const snap = snapMode ? (gizmo.mode === 'rotate' ? Math.PI / 12 : gizmo.mode === 'scale' ? 0.1 : 0.25) : 0;
    const delta = gizmo.dragTo(camera, ray, snap);
    if (!delta) return;

    if (delta.position) {
      transform.position.copy(this.dragStart.position).add(delta.position);
    }
    if (delta.rotation) {
      transform.rotation.copy(this.dragStart.rotation);
      transform.rotation.premultiply(delta.rotation);
    }
    if (delta.scale) {
      transform.scale.set(
        this.dragStart.scale.x * delta.scale.x,
        this.dragStart.scale.y * delta.scale.y,
        this.dragStart.scale.z * delta.scale.z,
      );
    }
    transform.markDirty();
    this.editor.forceRedraw();
    this.editor.refreshInspectorValues();
  }

  private endDrag(): void {
    const wasGizmo = this.dragging === 'gizmo';
    if (wasGizmo) {
      this.editor.engine.renderer.gizmo.endDrag();
      const entity = this.editor.selection;
      if (entity !== null && this.dragStart) {
        this.editor.commitTransformDrag(entity, this.dragStart);
      }
      this.dragStart = null;
    }
    if (this.dragging === 'look' && document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
    this.looking = false;
    this.dragging = 'none';
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    this.endDrag();
  }

  private onWheel(e: WheelEvent): void {
    if (this.editor.engine.mode !== 'edit') return;
    e.preventDefault();
    const amount = -Math.sign(e.deltaY) * 0.9;
    this.camera().dolly(amount);
    this.editor.forceRedraw();
  }

  /** Called once per engine frame. */
  update(dt: number): void {
    if (this.pendingResize) {
      this.pendingResize = false;
      const w = this.root.clientWidth;
      const height = this.root.clientHeight;
      if (w > 0 && height > 0) {
        this.editor.engine.renderer.setDpr(Math.min(window.devicePixelRatio || 1, 2));
        this.editor.engine.resize(w, height);
        this.editor.forceRedraw();
      }
    }

    if (this.editor.engine.mode === 'edit' && (this.dragging === 'look' || this.keys.has('KeyW') || this.keys.has('KeyA') || this.keys.has('KeyS') || this.keys.has('KeyD'))) {
      const cam = this.camera();
      if (this.keys.has('KeyW') || this.keys.has('KeyA') || this.keys.has('KeyS') || this.keys.has('KeyD') || this.keys.has('KeyQ') || this.keys.has('KeyE')) {
        const speedBoost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2.4 : 1;
        const forward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
        const right = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
        const up = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);
        if (forward || right || up) {
          cam.moveLocal(forward, right, up, dt, speedBoost);
          this.editor.forceRedraw();
        }
      }
    }
  }

  updateHud(): void {
    const engine = this.editor.engine;
    const stats = engine.renderer.stats;
    this.hudFps.textContent = engine.time.fps.toFixed(0);
    this.hudFrame.textContent = `${engine.time.frameMs.toFixed(1)}ms`;
    this.hudDraws.textContent = String(stats.drawCalls + stats.shadowDrawCalls);
    this.hudTris.textContent = stats.triangles > 1000 ? `${(stats.triangles / 1000).toFixed(1)}k` : String(stats.triangles);
    this.hudObjects.textContent = String(stats.visibleObjects);
    this.cameraSpeed.textContent = this.camera().speed.toFixed(1);
    this.hudFps.style.color = engine.time.fps < 30 ? 'var(--danger)' : engine.time.fps < 50 ? 'var(--warn)' : 'var(--ok)';
    this.playBadge.classList.toggle('hidden', engine.mode === 'edit');
    this.playBadge.classList.toggle('paused', engine.mode === 'paused');
    this.playBadge.querySelector('span:last-child')!.textContent = engine.mode === 'paused' ? 'PAUSED' : 'PLAYING';
  }

  /** Screen-space centre of the viewport, used for "focus" when nothing is selected. */
  center(): { x: number; y: number } {
    return { x: this.canvas.clientWidth / 2, y: this.canvas.clientHeight / 2 };
  }

  get isPointerInside(): boolean {
    return this.pointerInside;
  }

  focusSelection(): void {
    const selection = this.editor.selection;
    const bounds = selection !== null ? this.editor.engine.renderer.computeEntityBounds(this.editor.engine.world, selection) : null;
    if (bounds) {
      this.editor.engine.editorCamera.frameBounds(bounds);
      this.editor.forceRedraw();
    }
  }

  setCameraSpeed(speed: number): void {
    this.camera().speed = clamp(speed, 0.2, 60);
    this.cameraSpeed.textContent = this.camera().speed.toFixed(1);
  }

  dispose(): void {
    this.resizeObserver.disconnect();
  }
}
