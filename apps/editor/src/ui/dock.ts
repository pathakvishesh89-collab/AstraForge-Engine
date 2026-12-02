import { Logger, type LogEntry } from '@astra/core';
import { h, icon, iconButton, clear } from './dom';
import { contextMenu, sparkline } from './widgets';
import type { Editor } from '../editor';

type DockTab = 'assets' | 'console' | 'profiler';

/** Bottom dock with the asset browser, console and profiler. */
export class DockPanel {
  readonly root: HTMLElement;
  private body: HTMLElement;
  private tabs = new Map<DockTab, HTMLElement>();
  private active: DockTab = 'assets';
  readonly assets: AssetsView;
  readonly console: ConsoleView;
  readonly profiler: ProfilerView;
  private collapsed = false;

  constructor(private readonly editor: Editor) {
    this.assets = new AssetsView(editor);
    this.console = new ConsoleView(editor);
    this.profiler = new ProfilerView(editor);
    this.body = h('div', { class: 'dock-body' });

    const tabBar = h('div', { class: 'dock-tabs' });
    const definitions: Array<[DockTab, string, string]> = [
      ['assets', 'folder', 'Assets'],
      ['console', 'script', 'Console'],
      ['profiler', 'settings', 'Profiler'],
    ];
    for (const [id, iconName, label] of definitions) {
      const tab = h(
        'button',
        {
          class: `dock-tab ${id === this.active ? 'active' : ''}`,
          on: { click: () => this.setTab(id) },
        },
        icon(iconName, 14),
        h('span', { text: label }),
        id === 'console' ? h('span', { class: 'tab-badge hidden', text: '0' }) : null,
      );
      this.tabs.set(id, tab);
      tabBar.appendChild(tab);
    }
    tabBar.appendChild(h('span', { class: 'dock-spacer' }));
    tabBar.appendChild(iconButton('chevronDown', 'Collapse dock', () => this.toggleCollapsed()));

    this.root = h('section', { class: 'dock' }, tabBar, this.body);
    this.setTab('assets');
    this.console.mountBadge(this.tabs.get('console')!);
  }

  private toggleCollapsed(): void {
    this.collapsed = !this.collapsed;
    this.root.classList.toggle('collapsed', this.collapsed);
    this.editor.forceRedraw();
  }

  setTab(tab: DockTab): void {
    this.active = tab;
    for (const [id, el] of this.tabs) el.classList.toggle('active', id === tab);
    clear(this.body);
    const view = tab === 'assets' ? this.assets : tab === 'console' ? this.console : this.profiler;
    view.root.classList.add('dock-view');
    this.body.appendChild(view.root);
    if (tab === 'assets') this.assets.refresh();
    if (tab === 'console') this.console.markRead();
    if (tab === 'profiler') this.profiler.refresh();
    this.editor.forceRedraw();
  }

  refresh(): void {
    if (this.active === 'assets') this.assets.refresh();
  }

  updateLive(): void {
    if (this.active === 'profiler' && !this.collapsed) this.profiler.update();
    if (this.active === 'console') this.console.pump();
  }
}

// ------------------------------------------------------------------- assets

type AssetCategory = 'meshes' | 'materials' | 'scripts' | 'textures';

export class AssetsView {
  readonly root: HTMLElement;
  private grid: HTMLElement;
  private category: AssetCategory = 'meshes';
  private categories = new Map<AssetCategory, HTMLElement>();
  private search = '';

  constructor(private readonly editor: Editor) {
    this.grid = h('div', { class: 'asset-grid' });
    const bar = h('div', { class: 'asset-bar' });
    for (const [id, label, iconName] of [
      ['meshes', 'Meshes', 'cube'],
      ['materials', 'Materials', 'material'],
      ['scripts', 'Scripts', 'script'],
      ['textures', 'Textures', 'texture'],
    ] as Array<[AssetCategory, string, string]>) {
      const chip = h(
        'button',
        {
          class: `chip ${id === this.category ? 'active' : ''}`,
          on: { click: () => this.setCategory(id as AssetCategory) },
        },
        icon(iconName, 13),
        h('span', { text: label }),
      );
      this.categories.set(id as AssetCategory, chip);
      bar.appendChild(chip);
    }
    bar.appendChild(h('span', { class: 'dock-spacer' }));
    const search = h('input', {
      class: 'search-input compact',
      type: 'search',
      placeholder: 'Filter…',
      on: {
        input: () => {
          this.search = search.value.trim().toLowerCase();
          this.refresh();
        },
      },
    }) as HTMLInputElement;
    bar.appendChild(search);
    bar.appendChild(
      h('button', {
        class: 'btn btn-ghost small',
        on: { click: (e) => this.openCreateMenu(e as MouseEvent) },
      }, icon('plus', 13), h('span', { text: 'Create' })),
    );

    this.root = h('div', { class: 'assets-view' }, bar, this.grid);
  }

  private setCategory(category: AssetCategory): void {
    this.category = category;
    for (const [id, chip] of this.categories) chip.classList.toggle('active', id === category);
    this.refresh();
  }

  private openCreateMenu(e: MouseEvent): void {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    contextMenu(
      [
        { label: 'New Material', icon: 'material', onClick: () => this.editor.createMaterial() },
        { label: 'New Script', icon: 'script', onClick: () => this.editor.createScript() },
        { separator: true },
        { label: 'New Scene', icon: 'folder', onClick: () => this.editor.newScene() },
        { label: 'Load Demo Scene', icon: 'sparkle', onClick: () => this.editor.loadDemo() },
      ],
      rect.left,
      rect.top - 8,
    );
  }

  refresh(): void {
    clear(this.grid);
    if (this.category === 'meshes') this.renderMeshes();
    else if (this.category === 'materials') this.renderMaterials();
    else if (this.category === 'scripts') this.renderScripts();
    else this.renderTextures();
  }

  private card(iconName: string, label: string, meta: string, opts: { color?: string; preview?: HTMLElement; onClick?: () => void; onDblClick?: () => void; onContext?: (e: MouseEvent) => void }): HTMLElement {
    const card = h(
      'div',
      {
        class: 'asset-card',
        title: label,
        on: {
          click: () => opts.onClick?.(),
          dblclick: () => opts.onDblClick?.(),
          contextmenu: (e) => {
            e.preventDefault();
            opts.onContext?.(e as MouseEvent);
          },
        },
      },
      h(
        'div',
        { class: 'asset-thumb', style: opts.color ? { background: opts.color } : undefined },
        opts.preview ?? icon(iconName, 26),
      ),
      h('div', { class: 'asset-name', text: label }),
      h('div', { class: 'asset-meta', text: meta }),
    );
    return card;
  }

  private matches(label: string, id: string): boolean {
    if (!this.search) return true;
    return label.toLowerCase().includes(this.search) || id.toLowerCase().includes(this.search);
  }

  private renderMeshes(): void {
    const meshLibrary = this.editor.engine.renderer.meshes;
    const primitiveLabels: Record<string, string> = {
      'primitive:cube': 'Cube',
      'primitive:sphere': 'Sphere',
      'primitive:plane': 'Plane',
      'primitive:cylinder': 'Cylinder',
      'primitive:cone': 'Cone',
      'primitive:capsule': 'Capsule',
      'primitive:torus': 'Torus',
      'primitive:quad': 'Quad',
    };
    for (const id of meshLibrary.ids()) {
      const label = primitiveLabels[id] ?? id.replace('primitive:', '');
      if (!this.matches(label, id)) continue;
      const mesh = meshLibrary.get(id);
      const iconName = id.includes('sphere') ? 'sphere' : id.includes('torus') ? 'torus' : id.includes('plane') ? 'plane' : 'cube';
      this.grid.appendChild(
        this.card(iconName, label, `${mesh?.triangleCount ?? 0} tris`, {
          onClick: () => this.editor.selectPrimitive(id),
          onDblClick: () => this.editor.createPrimitive(id),
          onContext: (e) =>
            contextMenu(
              [
                { label: 'Add to Scene', icon: 'plus', onClick: () => this.editor.createPrimitive(id) },
                { label: 'Add as Child', icon: 'plus', onClick: () => this.editor.createPrimitive(id, this.editor.selection) },
              ],
              e.clientX,
              e.clientY,
            ),
        }),
      );
    }
  }

  private renderMaterials(): void {
    const library = this.editor.engine.renderer.materials;
    for (const material of library.list()) {
      if (!this.matches(material.name, material.id)) continue;
      this.grid.appendChild(
        this.card('material', material.name, material.id, {
          color: material.albedo.toHex(),
          onClick: () => this.editor.selectMaterial(material.id),
          onDblClick: () => this.editor.assignMaterial(material.id),
          onContext: (e) =>
            contextMenu(
              [
                { label: 'Assign to Selection', icon: 'material', onClick: () => this.editor.assignMaterial(material.id) },
                { label: 'Edit Material', icon: 'settings', onClick: () => this.editor.selectMaterial(material.id) },
                { label: 'Duplicate', icon: 'copy', onClick: () => this.editor.duplicateMaterial(material.id) },
                { separator: true },
                { label: 'Delete', icon: 'trash', danger: true, onClick: () => this.editor.deleteMaterial(material.id) },
              ],
              e.clientX,
              e.clientY,
            ),
        }),
      );
    }
  }

  private renderScripts(): void {
    for (const script of this.editor.engine.scriptLibrary.list()) {
      if (!this.matches(script.name, script.id)) continue;
      this.grid.appendChild(
        this.card('script', script.name, script.id.replace('script:', ''), {
          onClick: () => this.editor.openScriptEditor(script.id),
          onDblClick: () => this.editor.attachScript(script.id),
          onContext: (e) =>
            contextMenu(
              [
                { label: 'Open in Editor', icon: 'script', onClick: () => this.editor.openScriptEditor(script.id) },
                { label: 'Attach to Selection', icon: 'plus', onClick: () => this.editor.attachScript(script.id) },
                { separator: true },
                { label: 'Delete Script', icon: 'trash', danger: true, onClick: () => this.editor.deleteScript(script.id) },
              ],
              e.clientX,
              e.clientY,
            ),
        }),
      );
    }
    if (this.grid.childElementCount === 0) {
      this.grid.appendChild(h('div', { class: 'empty-list' }, h('span', { text: 'No scripts yet — create one.' })));
    }
  }

  private renderTextures(): void {
    for (const entry of this.editor.engine.renderer.textures.list()) {
      if (!this.matches(entry.label, entry.id)) continue;
      this.grid.appendChild(
        this.card('texture', entry.label, entry.id, {
          onClick: () => this.editor.selectTexture(entry.id),
        }),
      );
    }
  }
}

// ------------------------------------------------------------------ console

export class ConsoleView {
  readonly root: HTMLElement;
  private list: HTMLElement;
  private entries: LogEntry[] = [];
  private filter: 'all' | 'info' | 'warn' | 'error' = 'all';
  private unsubscribe: (() => void) | null = null;
  private pending: LogEntry[] = [];
  private badge: HTMLElement | null = null;
  private unread = 0;
  private autoScroll = true;
  private search = '';

  constructor(private readonly editor: Editor) {
    this.list = h('div', { class: 'console-list' });
    const bar = h('div', { class: 'console-bar' });
    for (const [id, label] of [['all', 'All'], ['info', 'Info'], ['warn', 'Warnings'], ['error', 'Errors']] as Array<['all' | 'info' | 'warn' | 'error', string]>) {
      bar.appendChild(
        h('button', {
          class: `chip ${id === this.filter ? 'active' : ''}`,
          dataset: { filter: id },
          text: label,
          on: {
            click: () => {
              this.filter = id;
              for (const chip of Array.from(bar.querySelectorAll('.chip'))) chip.classList.toggle('active', (chip as HTMLElement).dataset.filter === id);
              this.renderAll();
            },
          },
        }),
      );
    }
    const search = h('input', {
      class: 'search-input compact',
      type: 'search',
      placeholder: 'Filter logs…',
      on: {
        input: () => {
          this.search = search.value.toLowerCase();
          this.renderAll();
        },
      },
    }) as HTMLInputElement;
    bar.appendChild(h('span', { class: 'dock-spacer' }));
    bar.appendChild(search);
    bar.appendChild(iconButton('trash', 'Clear console', () => {
      Logger.instance.clear();
      this.entries = [];
      this.renderAll();
    }));

    this.root = h('div', { class: 'console-view' }, bar, this.list);

    this.list.addEventListener('scroll', () => {
      this.autoScroll = this.list.scrollTop + this.list.clientHeight >= this.list.scrollHeight - 24;
    });

    this.unsubscribe = Logger.instance.subscribe((entry) => {
      this.pending.push(entry);
      if (entry.level === 'error' || entry.level === 'warn') {
        this.unread++;
        this.updateBadge();
      }
    });
    // replay the buffer so the panel starts populated
    this.entries = [...Logger.instance.entries];
    this.renderAll();
  }

  mountBadge(tab: HTMLElement): void {
    this.badge = tab.querySelector('.tab-badge');
    this.updateBadge();
  }

  private updateBadge(): void {
    if (!this.badge) return;
    this.badge.textContent = String(this.unread);
    this.badge.classList.toggle('hidden', this.unread === 0);
  }

  markRead(): void {
    this.unread = 0;
    this.updateBadge();
  }

  pump(): void {
    if (this.pending.length === 0) return;
    this.entries.push(...this.pending);
    this.pending = [];
    if (this.entries.length > 1000) this.entries.splice(0, this.entries.length - 1000);
    if (this.filter === 'all' && !this.search) {
      for (const entry of this.entries.slice(-20)) this.appendEntry(entry);
    } else {
      this.renderAll();
    }
    if (this.autoScroll) this.list.scrollTop = this.list.scrollHeight;
  }

  private visible(entry: LogEntry): boolean {
    if (this.filter === 'warn' && entry.level !== 'warn' && entry.level !== 'error') return false;
    if (this.filter === 'error' && entry.level !== 'error') return false;
    if (this.filter === 'info' && entry.level === 'debug') return false;
    if (this.search) {
      const haystack = `${entry.channel} ${entry.message}`.toLowerCase();
      if (!haystack.includes(this.search)) return false;
    }
    return true;
  }

  private renderAll(): void {
    clear(this.list);
    for (const entry of this.entries) if (this.visible(entry)) this.appendEntry(entry);
    this.list.scrollTop = this.list.scrollHeight;
  }

  private appendEntry(entry: LogEntry): void {
    if (!this.visible(entry)) return;
    const time = new Date(entry.time).toLocaleTimeString(undefined, { hour12: false });
    const row = h(
      'div',
      { class: `console-row level-${entry.level}` },
      h('span', { class: 'console-time', text: time }),
      h('span', { class: 'console-channel', text: entry.channel }),
      h('span', { class: 'console-message', text: entry.message }),
    );
    if (entry.detail) {
      row.classList.add('has-detail');
      const detail = h('pre', { class: 'console-detail', text: entry.detail });
      detail.style.display = 'none';
      row.appendChild(detail);
      row.addEventListener('click', () => {
        detail.style.display = detail.style.display === 'none' ? 'block' : 'none';
      });
    }
    this.list.appendChild(row);
    if (this.list.childElementCount > 600) this.list.firstElementChild?.remove();
  }

  dispose(): void {
    this.unsubscribe?.();
  }
}

// ----------------------------------------------------------------- profiler

export class ProfilerView {
  readonly root: HTMLElement;
  private fpsEl: HTMLElement;
  private frameEl: HTMLElement;
  private canvas: HTMLCanvasElement;
  private sectionList: HTMLElement;
  private counters: HTMLElement;

  constructor(private readonly editor: Editor) {
    this.fpsEl = h('div', { class: 'stat-big-value', text: '60' });
    this.frameEl = h('div', { class: 'stat-big-sub', text: '16.6 ms' });
    this.canvas = h('canvas', { class: 'sparkline', width: 520, height: 64 }) as HTMLCanvasElement;
    this.sectionList = h('div', { class: 'section-timings' });
    this.counters = h('div', { class: 'counter-grid' });

    this.root = h(
      'div',
      { class: 'profiler-view' },
      h(
        'div',
        { class: 'profiler-left' },
        h(
          'div',
          { class: 'stat-big' },
          h('span', { class: 'stat-big-label', text: 'FPS' }),
          this.fpsEl,
          this.frameEl,
        ),
        h('div', { class: 'sparkline-wrap' }, this.canvas),
        h('div', { class: 'sparkline-caption', text: 'Frame time — last 180 frames' }),
      ),
      h('div', { class: 'profiler-right' }, this.sectionList),
      this.counters,
    );
  }

  refresh(): void {
    this.update();
  }

  update(): void {
    const engine = this.editor.engine;
    const profiler = engine.profiler;
    this.fpsEl.textContent = engine.time.fps.toFixed(0);
    this.frameEl.textContent = `${engine.time.frameMs.toFixed(2)} ms`;
    this.fpsEl.classList.toggle('bad', engine.time.fps < 30);
    sparkline(this.canvas, profiler.frameHistory, profiler.frameCursor(), '#46c8ff', 33.4);

    clear(this.sectionList);
    const sections = profiler.sortedSections().filter((s) => s.avg > 0.001);
    const total = Math.max(0.01, sections.reduce((sum, s) => sum + s.avg, 0));
    for (const s of sections.slice(0, 8)) {
      this.sectionList.appendChild(
        h(
          'div',
          { class: 'timing-row' },
          h('span', { class: 'timing-label', text: s.name }),
          h('div', { class: 'timing-bar' }, h('div', { class: 'timing-fill', style: { width: `${(s.avg / total) * 100}%` } })),
          h('span', { class: 'timing-value', text: `${s.avg.toFixed(2)}ms` }),
        ),
      );
    }

    clear(this.counters);
    const stats = engine.renderer.stats;
    const counters: Array<[string, string]> = [
      ['Draw calls', String(stats.drawCalls + stats.shadowDrawCalls)],
      ['Triangles', stats.triangles.toLocaleString()],
      ['Visible', String(stats.visibleObjects)],
      ['Culled', String(stats.culledObjects)],
      ['Point lights', String(stats.pointLights)],
      ['Spot lights', String(stats.spotLights)],
      ['Rigid bodies', String(engine.physics.bodyCount)],
      ['Contacts', String(engine.physics.contactCount)],
      ['Entities', String(engine.world.entityCount)],
      ['Resolution', `${stats.width}×${stats.height}`],
    ];
    for (const [label, value] of counters) {
      this.counters.appendChild(
        h('div', { class: 'counter' }, h('span', { class: 'counter-label', text: label }), h('span', { class: 'counter-value', text: value })),
      );
    }
  }
}

