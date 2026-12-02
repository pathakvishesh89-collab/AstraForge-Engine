export type Child = Node | string | number | null | undefined | false;

export interface ElementProps {
  class?: string;
  id?: string;
  title?: string;
  text?: string;
  html?: string;
  style?: Partial<CSSStyleDeclaration> | string;
  dataset?: Record<string, string>;
  on?: Record<string, EventListener>;
  [key: string]: unknown;
}

export function append(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(parent, child as Child[]);
    else if (child instanceof Node) parent.appendChild(child);
    else parent.appendChild(document.createTextNode(String(child)));
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: ElementProps | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class' || key === 'className') el.className = String(value);
      else if (key === 'text') el.textContent = String(value);
      else if (key === 'html') el.innerHTML = String(value);
      else if (key === 'style') {
        if (typeof value === 'string') el.style.cssText = value;
        else Object.assign(el.style, value as object);
      } else if (key === 'dataset') Object.assign(el.dataset, value as object);
      else if (key === 'on') {
        for (const [event, handler] of Object.entries(value as Record<string, EventListener>)) {
          el.addEventListener(event, handler);
        }
      } else if (key in el) {
        try {
          (el as any)[key] = value;
        } catch {
          el.setAttribute(key, String(value));
        }
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  append(el, children);
  return el;
}

const ICONS: Record<string, string[]> = {
  cube: ['M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z', 'M3.3 7L12 12l8.7-5', 'M12 22V12'],
  sphere: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3.6 9h16.8', 'M3.6 15h16.8', 'M12 3c2.5 2.4 4 5.6 4 9s-1.5 6.6-4 9c-2.5-2.4-4-5.6-4-9s1.5-6.6 4-9z'],
  torus: ['M12 5c5.5 0 10 2.2 10 5s-4.5 5-10 5S2 12.8 2 10s4.5-5 10-5z', 'M12 9.2c3.6 0 6.5.9 6.5 2s-2.9 2-6.5 2-6.5-.9-6.5-2 2.9-2 6.5-2z'],
  plane: ['M2 18l10-4 10 4-10 4-10-4z', 'M2 18V8l10-4 10 4v10'],
  light: ['M9 18h6', 'M10 22h4', 'M12 2v1', 'M4.2 5.2l.7.7', 'M19.8 5.2l-.7.7', 'M12 7a5 5 0 0 1 5 5c0 2-1 3-1.5 4h-7C8 15 7 14 7 12a5 5 0 0 1 5-5z'],
  camera: ['M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z', 'M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'],
  script: ['M8 6l-5 6 5 6', 'M16 6l5 6-5 6', 'M13 4l-2 16'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  eye: ['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  eyeOff: ['M3 3l18 18', 'M10.6 5.2A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.8', 'M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 4.1-.9'],
  chevronRight: ['M9 6l6 6-6 6'],
  chevronDown: ['M6 9l6 6 6-6'],
  play: ['M7 4l14 8-14 8V4z'],
  pause: ['M8 4v16', 'M16 4v16'],
  stop: ['M6 6h12v12H6z'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 14h10l1-14', 'M10 11v6', 'M14 11v6'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.3-4.3'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  move: ['M12 2v20', 'M2 12h20', 'M9 5l3-3 3 3', 'M9 19l3 3 3-3', 'M5 9l-3 3 3 3', 'M19 9l3 3-3 3'],
  rotate: ['M20 12a8 8 0 1 1-2.3-5.6', 'M20 4v4h-4'],
  scale: ['M4 20l6-6', 'M4 14v6h6', 'M20 4h-6v6', 'M14 10l6-6'],
  grid: ['M3 9h18', 'M3 15h18', 'M9 3v18', 'M15 3v18'],
  folder: ['M3 7a1 1 0 0 1 1-1h6l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7z'],
  material: ['M12 3s6 5.5 6 10a6 6 0 0 1-12 0c0-4.5 6-10 6-10z'],
  texture: ['M3 5h18v14H3z', 'M3 15l5-5 4 4 3-3 6 6'],
  physics: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 3c3 4 3 14 0 18', 'M3.5 9h17', 'M3.5 15h17'],
  undo: ['M9 14L4 9l5-5', 'M4 9h9a7 7 0 0 1 0 14H8'],
  redo: ['M15 14l5-5-5-5', 'M20 9h-9a7 7 0 0 0 0 14h5'],
  save: ['M5 3h11l3 3v15H5z', 'M8 3v6h8V3', 'M8 14h8v7H8z'],
  download: ['M12 3v12', 'M7 11l5 5 5-5', 'M4 21h16'],
  upload: ['M12 16V4', 'M7 9l5-5 5 5', 'M4 21h16'],
  warning: ['M12 3l9 17H3L12 3z', 'M12 9v5', 'M12 17h.01'],
  info: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 11v5', 'M12 8h.01'],
  error: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M9 9l6 6', 'M15 9l-6 6'],
  settings: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 4.6 15H4.5a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 11 4.6V4.5a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7h.1a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.2.6z'],
  copy: ['M9 9h11v11H9z', 'M15 5H4v11'],
  sun: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 2v2', 'M12 20v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M2 12h2', 'M20 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4'],
  sparkle: ['M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z'],
  film: ['M3 5h18v14H3z', 'M7 5v14', 'M17 5v14', 'M3 10h4', 'M3 15h4', 'M17 10h4', 'M17 15h4'],
  dot: ['M12 12h.01'],
};

export function icon(name: string, size = 16, className?: string): SVGSVGElement {
  const paths = ICONS[name] ?? ICONS.dot;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', `icon ${className ?? ''}`);
  for (const d of paths) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

export function button(
  label: string,
  opts: { icon?: string; class?: string; title?: string; onClick?: (e: MouseEvent) => void; variant?: 'primary' | 'ghost' | 'danger' } = {},
): HTMLButtonElement {
  const el = h(
    'button',
    {
      class: `btn ${opts.variant ? `btn-${opts.variant}` : ''} ${opts.class ?? ''}`,
      title: opts.title ?? label,
      on: opts.onClick ? { click: opts.onClick as EventListener } : undefined,
    },
    opts.icon ? icon(opts.icon, 14) : null,
    h('span', null, label),
  );
  return el;
}

export function iconButton(nameIcon: string, title: string, onClick?: (e: MouseEvent) => void, active = false): HTMLButtonElement {
  return h('button', {
    class: `icon-btn ${active ? 'active' : ''}`,
    title,
    on: onClick ? { click: onClick as EventListener } : undefined,
  }, icon(nameIcon, 15));
}

export function clear(el: HTMLElement): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function clampText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
