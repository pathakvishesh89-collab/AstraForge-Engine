import { Color, Vec3, clamp } from '@astra/math';
import { h, icon, clear } from './dom';

const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

export function formatNumber(value: number, precision?: number): string {
  if (!Number.isFinite(value)) return '0';
  if (precision !== undefined) return value.toFixed(precision).replace(/\.0+$/, '');
  return formatter.format(value);
}

function decimalsForStep(step: number): number {
  if (step >= 1) return 2;
  if (step >= 0.1) return 2;
  if (step >= 0.01) return 3;
  return 4;
}

export interface NumberField {
  root: HTMLElement;
  input: HTMLInputElement;
  set(value: number): void;
}

export interface NumberFieldOptions {
  value: number;
  step?: number;
  min?: number;
  max?: number;
  label?: string;
  unit?: string;
  precision?: number;
  onChange: (value: number) => void;
  onCommit?: () => void;
  accent?: string;
  title?: string;
}

/** Numeric input with click-drag scrubbing on its label, like Unreal/Unity. */
export function numberField(options: NumberFieldOptions): NumberField {
  const step = options.step ?? 0.1;
  const min = options.min ?? -Infinity;
  const max = options.max ?? Infinity;
  const precision = options.precision ?? decimalsForStep(step);
  let value = options.value;

  const input = h('input', {
    class: 'num-input',
    type: 'text',
    inputmode: 'decimal',
    spellcheck: false,
    value: formatNumber(value, precision),
    title: options.title ?? '',
  }) as HTMLInputElement;

  const apply = (next: number, commit: boolean) => {
    const clamped = clamp(next, min, max);
    const rounded = Math.round(clamped / (step / 100)) * (step / 100);
    value = Number.isFinite(rounded) ? rounded : value;
    input.value = formatNumber(value, precision);
    options.onChange(value);
    if (commit) options.onCommit?.();
  };

  const commitInput = () => {
    const parsed = Number.parseFloat(input.value.replace(/,/g, ''));
    if (Number.isFinite(parsed)) apply(parsed, true);
    else input.value = formatNumber(value, precision);
  };
  input.addEventListener('blur', commitInput);
  input.addEventListener('keydown', (e) => {
    const ev = e as KeyboardEvent;
    if (ev.key === 'Enter') {
      commitInput();
      input.blur();
    } else if (ev.key === 'Escape') {
      input.value = formatNumber(value, precision);
      input.blur();
    } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      ev.preventDefault();
      const direction = ev.key === 'ArrowUp' ? 1 : -1;
      const multiplier = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
      apply(value + direction * step * multiplier, true);
    }
  });
  input.addEventListener('focus', () => input.select());

  const label = h('span', { class: 'num-label', text: options.label ?? '' }, options.unit ? h('em', null, options.unit) : null);
  if (options.accent) label.style.color = options.accent;

  label.addEventListener('pointerdown', (e) => {
    const ev = e as PointerEvent;
    ev.preventDefault();
    label.setPointerCapture(ev.pointerId);
    const startX = ev.clientX;
    const startValue = value;
    let moved = false;
    const move = (me: PointerEvent) => {
      const dx = me.clientX - startX;
      if (Math.abs(dx) > 2) moved = true;
      if (!moved) return;
      const multiplier = me.shiftKey ? 10 : me.altKey ? 0.1 : 1;
      apply(startValue + dx * step * multiplier, false);
    };
    const up = () => {
      label.removeEventListener('pointermove', move);
      label.removeEventListener('pointerup', up);
      if (moved) options.onCommit?.();
    };
    label.addEventListener('pointermove', move);
    label.addEventListener('pointerup', up);
  });

  const root = h('label', { class: `num-field ${options.label ? 'has-label' : ''}` }, label, input);

  return {
    root,
    input,
    set(next: number) {
      value = next;
      if (document.activeElement !== input) input.value = formatNumber(next, precision);
    },
  };
}

export interface Vec3Field {
  root: HTMLElement;
  set(value: Vec3): void;
}

export function vec3Field(options: {
  value: Vec3;
  step?: number;
  precision?: number;
  onChange?: (value: Vec3) => void;
  onCommit?: () => void;
}): Vec3Field {
  const labels = ['X', 'Y', 'Z'];
  const accents = ['#e8565b', '#7cc44e', '#4c8cf0'];
  const current = options.value.clone();
  const fields = labels.map((label, index) =>
    numberField({
      value: [current.x, current.y, current.z][index],
      step: options.step ?? 0.05,
      precision: options.precision,
      label,
      accent: accents[index],
      onChange: (v) => {
        if (index === 0) current.x = v;
        if (index === 1) current.y = v;
        if (index === 2) current.z = v;
        options.onChange?.(current.clone());
      },
      onCommit: options.onCommit,
    }),
  );
  const root = h('div', { class: 'vec3-field' }, ...fields.map((f) => f.root));
  return {
    root,
    set(value: Vec3) {
      current.copy(value);
      fields[0].set(value.x);
      fields[1].set(value.y);
      fields[2].set(value.z);
    },
  };
}

export function colorField(options: {
  value: Color;
  onChange: (value: Color) => void;
  onCommit?: () => void;
  label?: string;
}): { root: HTMLElement; set(value: Color): void } {
  const swatch = h('input', {
    type: 'color',
    class: 'color-input',
    value: options.value.toHex(),
  }) as HTMLInputElement;
  const text = h('span', { class: 'color-hex', text: options.value.toHex().toUpperCase() });
  let before: Color | null = null;
  swatch.addEventListener('pointerdown', () => {
    before = options.value.clone();
  });
  swatch.addEventListener('input', () => {
    const color = Color.fromSrgbHex(swatch.value);
    text.textContent = swatch.value.toUpperCase();
    options.onChange(color);
  });
  swatch.addEventListener('change', () => {
    void before;
    options.onCommit?.();
  });
  const root = h('label', { class: 'color-field' }, options.label ? h('span', { class: 'field-label', text: options.label }) : null, swatch, text);
  return {
    root,
    set(value: Color) {
      swatch.value = value.toHex();
      text.textContent = value.toHex().toUpperCase();
    },
  };
}

export function textField(options: {
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onCommit?: () => void;
  multiline?: boolean;
  rows?: number;
  class?: string;
}): { root: HTMLElement; set(value: string): void } {
  if (options.multiline) {
    const textarea = h('textarea', {
      class: `text-area ${options.class ?? ''}`,
      placeholder: options.placeholder ?? '',
      rows: options.rows ?? 4,
      spellcheck: false,
    }) as HTMLTextAreaElement;
    textarea.value = options.value;
    textarea.addEventListener('input', () => options.onChange(textarea.value));
    textarea.addEventListener('blur', () => options.onCommit?.());
    return {
      root: textarea,
      set(value: string) {
        if (document.activeElement !== textarea) textarea.value = value;
      },
    };
  }
  const input = h('input', {
    class: `text-input ${options.class ?? ''}`,
    type: 'text',
    placeholder: options.placeholder ?? '',
    value: options.value,
    spellcheck: false,
  }) as HTMLInputElement;
  input.addEventListener('input', () => options.onChange(input.value));
  input.addEventListener('change', () => options.onCommit?.());
  input.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') input.blur();
  });
  return {
    root: input,
    set(value: string) {
      if (document.activeElement !== input) input.value = value;
    },
  };
}

export function toggleField(options: {
  value: boolean;
  onChange: (value: boolean) => void;
  label?: string;
}): { root: HTMLElement; set(value: boolean): void; input: HTMLButtonElement } {
  let value = options.value;
  const knob = h('span', { class: 'toggle-knob' });
  const root = h(
    'button',
    {
      class: 'toggle',
      type: 'button',
      on: {
        click: () => {
          value = !value;
          root.classList.toggle('on', value);
          root.setAttribute('aria-checked', String(value));
          options.onChange(value);
        },
      },
    },
    knob,
    options.label ? h('span', { class: 'toggle-label', text: options.label }) : null,
  );
  root.setAttribute('role', 'switch');
  root.setAttribute('aria-checked', String(value));
  root.classList.toggle('on', value);
  return {
    root,
    input: root,
    set(next: boolean) {
      value = next;
      root.classList.toggle('on', next);
      root.setAttribute('aria-checked', String(next));
    },
  };
}

export function selectField(options: {
  value: string | number;
  options: { value: string | number; label: string }[];
  onChange: (value: string) => void;
  label?: string;
}): { root: HTMLElement; set(value: string): void } {
  const select = h('select', { class: 'select-input' }) as HTMLSelectElement;
  for (const option of options.options) {
    const opt = h('option', { value: String(option.value), text: option.label }) as HTMLOptionElement;
    select.appendChild(opt);
  }
  select.value = String(options.value);
  select.addEventListener('change', () => options.onChange(select.value));
  const root = h(
    'label',
    { class: `select-field ${options.label ? 'has-label' : ''}` },
    options.label ? h('span', { class: 'field-label', text: options.label }) : null,
    select,
  );
  return {
    root,
    set(value: string) {
      select.value = value;
    },
  };
}

export function sliderField(options: {
  value: number;
  min: number;
  max: number;
  step?: number;
  label?: string;
  onChange: (value: number) => void;
  onCommit?: () => void;
}): { root: HTMLElement; set(value: number): void } {
  const input = h('input', {
    class: 'slider-input',
    type: 'range',
    min: options.min,
    max: options.max,
    step: options.step ?? 0.01,
    value: options.value,
  }) as HTMLInputElement;
  const readout = h('span', { class: 'slider-readout', text: formatNumber(options.value, 2) });
  input.addEventListener('input', () => {
    readout.textContent = formatNumber(Number(input.value), 2);
    options.onChange(Number(input.value));
  });
  input.addEventListener('change', () => options.onCommit?.());
  const root = h(
    'div',
    { class: 'slider-field' },
    options.label ? h('span', { class: 'slider-label', text: options.label }) : null,
    input,
    readout,
  );
  return {
    root,
    set(v: number) {
      input.value = String(v);
      readout.textContent = formatNumber(v, 2);
    },
  };
}

export interface Section {
  root: HTMLElement;
  body: HTMLElement;
  setCollapsed(collapsed: boolean): void;
}

export function section(
  title: string,
  options: { icon?: string; actions?: HTMLElement[]; collapsed?: boolean; subtitle?: string; tone?: string } = {},
): Section {
  let collapsed = options.collapsed ?? false;
  const body = h('div', { class: 'section-body' });
  const chevron = icon('chevronDown', 14);
  const header = h(
    'header',
    { class: 'section-header' },
    h('span', { class: 'section-chevron' }, chevron),
    options.icon ? h('span', { class: 'section-icon' }, icon(options.icon, 14)) : null,
    h('span', { class: 'section-title', text: title }),
    options.subtitle ? h('span', { class: 'section-subtitle', text: options.subtitle }) : null,
    h('span', { class: 'section-actions' }, ...(options.actions ?? [])),
  );
  const root = h('section', { class: `section ${options.tone ? `tone-${options.tone}` : ''}` }, header, body);
  const setCollapsed = (next: boolean) => {
    collapsed = next;
    root.classList.toggle('collapsed', collapsed);
    (chevron.firstElementChild as SVGPathElement | null)?.setAttribute(
      'd',
      collapsed ? 'M9 6l6 6-6 6' : 'M6 9l6 6 6-6',
    );
  };
  header.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.section-actions')) return;
    setCollapsed(!collapsed);
  });
  setCollapsed(collapsed);
  return { root, body, setCollapsed };
}

// ------------------------------------------------------------------ overlays

let menuLayer: HTMLElement | null = null;

export interface MenuItem {
  label?: string;
  icon?: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  onClick?: () => void;
  submenu?: MenuItem[];
}

export function closeMenu(): void {
  menuLayer?.remove();
  menuLayer = null;
}

export function contextMenu(items: MenuItem[], x: number, y: number): HTMLElement {
  closeMenu();
  const menu = h('div', { class: 'context-menu' });
  for (const item of items) {
    if (item.separator) {
      menu.appendChild(h('div', { class: 'menu-separator' }));
      continue;
    }
    const row = h(
      'button',
      {
        class: `menu-item ${item.danger ? 'danger' : ''} ${item.disabled ? 'disabled' : ''}`,
        disabled: item.disabled ? true : undefined,
        on: {
          click: (e) => {
            e.stopPropagation();
            if (item.disabled) return;
            if (item.submenu) return;
            closeMenu();
            item.onClick?.();
          },
        },
      },
      h('span', { class: 'menu-icon' }, item.icon ? icon(item.icon, 14) : null),
      h('span', { class: 'menu-label', text: item.label ?? '' }),
      item.shortcut ? h('span', { class: 'menu-shortcut', text: item.shortcut }) : null,
    );
    if (item.submenu) {
      row.classList.add('has-submenu');
      row.appendChild(icon('chevronRight', 14));
      row.addEventListener('mouseenter', () => {
        row.querySelector('.submenu')?.remove();
        const sub = h('div', { class: 'context-menu submenu' });
        for (const subItem of item.submenu!) {
          if (subItem.separator) {
            sub.appendChild(h('div', { class: 'menu-separator' }));
            continue;
          }
          const subRow = h(
            'button',
            {
              class: `menu-item ${subItem.danger ? 'danger' : ''} ${subItem.disabled ? 'disabled' : ''}`,
              on: {
                click: (ev) => {
                  ev.stopPropagation();
                  if (subItem.disabled) return;
                  closeMenu();
                  subItem.onClick?.();
                },
              },
            },
            h('span', { class: 'menu-icon' }, subItem.icon ? icon(subItem.icon, 14) : null),
            h('span', { class: 'menu-label', text: subItem.label ?? '' }),
            subItem.shortcut ? h('span', { class: 'menu-shortcut', text: subItem.shortcut }) : null,
          );
          sub.appendChild(subRow);
        }
        row.appendChild(sub);
      });
    }
    menu.appendChild(row);
  }
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  if (rect.right > window.innerWidth - 8) menu.style.left = `${Math.max(8, x - rect.width)}px`;
  if (rect.bottom > window.innerHeight - 8) menu.style.top = `${Math.max(8, y - rect.height)}px`;
  menuLayer = menu;

  const dismiss = (e: Event) => {
    if (menu.contains(e.target as Node)) return;
    closeMenu();
    window.removeEventListener('pointerdown', dismiss, true);
  };
  window.addEventListener('pointerdown', dismiss, true);
  return menu;
}

export function modal(options: {
  title: string;
  subtitle?: string;
  content: HTMLElement;
  actions?: HTMLElement[];
  width?: number;
  onClose?: () => void;
  footer?: HTMLElement;
}): { root: HTMLElement; close: () => void } {
  const close = () => {
    root.remove();
    document.removeEventListener('keydown', onKey);
    options.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  const root = h(
    'div',
    { class: 'modal-backdrop', on: { pointerdown: (e) => { if (e.target === root) close(); } } },
    h(
      'div',
      { class: 'modal', style: { width: `${options.width ?? 660}px` } },
      h(
        'header',
        { class: 'modal-header' },
        h('div', null, h('h2', { text: options.title }), options.subtitle ? h('p', { text: options.subtitle }) : null),
        h('button', { class: 'icon-btn', title: 'Close', on: { click: close } }, icon('close', 16)),
      ),
      h('div', { class: 'modal-content' }, options.content),
      options.footer || options.actions
        ? h('footer', { class: 'modal-footer' }, ...(options.footer ? [options.footer] : options.actions ?? []))
        : null,
    ),
  );
  document.body.appendChild(root);
  document.addEventListener('keydown', onKey);
  return { root, close };
}

export function confirmDialog(title: string, message: string, confirmLabel = 'Confirm'): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      dlg.close();
      resolve(value);
    };
    const dlg = modal({
      title,
      width: 420,
      content: h('p', { class: 'dialog-message', text: message }),
      actions: [
        h('button', { class: 'btn btn-ghost', text: 'Cancel', on: { click: () => finish(false) } }),
        h('button', { class: 'btn btn-primary', text: confirmLabel, on: { click: () => finish(true) } }),
      ],
      onClose: () => finish(false),
    });
  });
}

let toastLayer: HTMLElement | null = null;

export function toast(message: string, kind: 'info' | 'success' | 'warn' | 'error' = 'info', duration = 3200): void {
  if (!toastLayer) {
    toastLayer = h('div', { class: 'toast-layer', id: 'toast-layer' });
    document.body.appendChild(toastLayer);
  }
  const el = h(
    'div',
    { class: `toast toast-${kind}` },
    icon(kind === 'error' ? 'error' : kind === 'warn' ? 'warning' : kind === 'success' ? 'sparkle' : 'info', 15),
    h('span', { text: message }),
  );
  toastLayer.appendChild(el);
  requestAnimationFrame(() => el.classList.add('visible'));
  setTimeout(() => {
    el.classList.remove('visible');
    setTimeout(() => el.remove(), 220);
  }, duration);
}

export function sparkline(canvas: HTMLCanvasElement, data: Float32Array, cursor: number, color: string, maxValue?: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const max = maxValue ?? Math.max(1, ...Array.from(data));
  const count = data.length;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const index = (cursor + i) % count;
    const x = (i / (count - 1)) * w;
    const y = h - (data[index] / max) * (h - 2) - 1;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  const gradient = ctx.createLinearGradient(0, 0, 0, h);
  gradient.addColorStop(0, `${color}44`);
  gradient.addColorStop(1, `${color}00`);
  ctx.fillStyle = gradient;
  ctx.fill();
}

export function progressBar(value: number, color = 'var(--accent)'): HTMLElement {
  return h('div', { class: 'progress' }, h('div', { class: 'progress-fill', style: { width: `${clamp(value, 0, 1) * 100}%`, background: color } }));
}

export function emptyState(iconName: string, title: string, subtitle?: string): HTMLElement {
  return h(
    'div',
    { class: 'empty-state' },
    icon(iconName, 30),
    h('p', { text: title }),
    subtitle ? h('span', { text: subtitle }) : null,
  );
}

export { clear };
