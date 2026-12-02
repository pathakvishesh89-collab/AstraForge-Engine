import { Vec2 } from '@astra/math';

export interface ActionBinding {
  name: string;
  keys: string[];
  mouseButtons?: number[];
}

export interface PointerState {
  x: number;
  y: number;
  deltaX: number;
  deltaY: number;
  wheel: number;
  buttons: number;
  inside: boolean;
}

/**
 * Keyboard / mouse / gamepad state with edge detection and named actions.
 * The editor viewport calls `beginFrame`/`endFrame` around its render loop.
 */
export class InputSystem {
  readonly keysDown = new Set<string>();
  readonly keysPressed = new Set<string>();
  readonly keysReleased = new Set<string>();
  readonly mouse: PointerState = { x: 0, y: 0, deltaX: 0, deltaY: 0, wheel: 0, buttons: 0, inside: false };
  readonly pointer = new Vec2();
  actions = new Map<string, ActionBinding>();
  private buttonsDown = new Set<number>();
  private buttonsPressed = new Set<number>();
  private buttonsReleased = new Set<number>();
  private target: HTMLElement | Window = window;
  private attached = false;
  private listeners: Array<[EventTarget, string, EventListener]> = [];

  constructor(target?: HTMLElement) {
    if (target) this.target = target;
    this.defineAction('forward', ['KeyW', 'ArrowUp']);
    this.defineAction('back', ['KeyS', 'ArrowDown']);
    this.defineAction('left', ['KeyA', 'ArrowLeft']);
    this.defineAction('right', ['KeyD', 'ArrowRight']);
    this.defineAction('up', ['KeyE']);
    this.defineAction('down', ['KeyQ']);
    this.defineAction('jump', ['Space']);
    this.defineAction('sprint', ['ShiftLeft', 'ShiftRight']);
    this.defineAction('interact', ['KeyF']);
    this.defineAction('fire', ['Space'], [0]);
  }

  defineAction(name: string, keys: string[], mouseButtons?: number[]): void {
    this.actions.set(name, { name, keys, mouseButtons });
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    const add = (t: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn, opts);
      this.listeners.push([t, type, fn]);
    };
    add(window, 'keydown', ((e: KeyboardEvent) => {
      if (e.code === 'Tab') e.preventDefault();
      if (!this.keysDown.has(e.code)) this.keysPressed.add(e.code);
      this.keysDown.add(e.code);
    }) as EventListener);
    add(window, 'keyup', ((e: KeyboardEvent) => {
      this.keysDown.delete(e.code);
      this.keysReleased.add(e.code);
    }) as EventListener);
    add(window, 'blur', (() => this.clear()) as EventListener);

    const element = this.target as HTMLElement;
    add(element, 'mousemove', ((e: MouseEvent) => {
      const rect = (element as HTMLElement).getBoundingClientRect?.();
      if (rect) {
        this.mouse.deltaX += e.clientX - this.mouse.x;
        this.mouse.deltaY += e.clientY - this.mouse.y;
        this.mouse.x = e.clientX - rect.left;
        this.mouse.y = e.clientY - rect.top;
        this.pointer.set(this.mouse.x, this.mouse.y);
        this.mouse.inside = this.mouse.x >= 0 && this.mouse.y >= 0 && this.mouse.x <= rect.width && this.mouse.y <= rect.height;
      }
    }) as EventListener);
    add(element, 'mousedown', ((e: MouseEvent) => {
      if (!this.buttonsDown.has(e.button)) this.buttonsPressed.add(e.button);
      this.buttonsDown.add(e.button);
      this.mouse.buttons |= 1 << e.button;
    }) as EventListener);
    add(window, 'mouseup', ((e: MouseEvent) => {
      this.buttonsDown.delete(e.button);
      this.buttonsReleased.add(e.button);
      this.mouse.buttons &= ~(1 << e.button);
    }) as EventListener);
    add(element, 'wheel', ((e: WheelEvent) => {
      e.preventDefault();
      this.mouse.wheel += e.deltaY;
    }) as EventListener, { passive: false } as AddEventListenerOptions);
    add(element, 'contextmenu', ((e: Event) => e.preventDefault()) as EventListener);
  }

  detach(): void {
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn);
    this.listeners = [];
    this.attached = false;
  }

  clear(): void {
    this.keysDown.clear();
    this.keysPressed.clear();
    this.keysReleased.clear();
    this.buttonsDown.clear();
    this.buttonsPressed.clear();
    this.buttonsReleased.clear();
    this.mouse.buttons = 0;
  }

  /** Call at the start of a frame. */
  beginFrame(): void {
    this.mouse.deltaX = 0;
    this.mouse.deltaY = 0;
    this.mouse.wheel = 0;
  }

  /** Call at the end of a frame to reset edge state. */
  endFrame(): void {
    this.keysPressed.clear();
    this.keysReleased.clear();
    this.buttonsPressed.clear();
    this.buttonsReleased.clear();
  }

  isKeyDown(code: string): boolean {
    return this.keysDown.has(code);
  }
  isKeyPressed(code: string): boolean {
    return this.keysPressed.has(code);
  }
  isKeyReleased(code: string): boolean {
    return this.keysReleased.has(code);
  }
  isMouseDown(button = 0): boolean {
    return this.buttonsDown.has(button);
  }
  isMousePressed(button = 0): boolean {
    return this.buttonsPressed.has(button);
  }
  isMouseReleased(button = 0): boolean {
    return this.buttonsReleased.has(button);
  }

  action(name: string): boolean {
    const binding = this.actions.get(name);
    if (!binding) return false;
    if (binding.keys.some((k) => this.keysDown.has(k))) return true;
    if (binding.mouseButtons?.some((b) => this.buttonsDown.has(b))) return true;
    return false;
  }

  actionPressed(name: string): boolean {
    const binding = this.actions.get(name);
    if (!binding) return false;
    if (binding.keys.some((k) => this.keysPressed.has(k))) return true;
    if (binding.mouseButtons?.some((b) => this.buttonsPressed.has(b))) return true;
    return false;
  }

  /** -1..1 axis from two actions, e.g. getAxis('left', 'right'). */
  axis(negative: string, positive: string): number {
    return (this.action(positive) ? 1 : 0) - (this.action(negative) ? 1 : 0);
  }

  /** Gamepad stick with dead zone. */
  gamepadAxis(stick: 'left' | 'right' = 'left'): Vec2 {
    const pads = typeof navigator !== 'undefined' ? navigator.getGamepads?.() : null;
    const pad = pads ? Array.from(pads).find((p) => p) : null;
    if (!pad) return new Vec2();
    const offset = stick === 'left' ? 0 : 2;
    const x = pad.axes[offset] ?? 0;
    const y = pad.axes[offset + 1] ?? 0;
    const dead = 0.16;
    const len = Math.hypot(x, y);
    if (len < dead) return new Vec2();
    const scale = (len - dead) / (1 - dead) / len;
    return new Vec2(x * scale, y * scale);
  }
}
